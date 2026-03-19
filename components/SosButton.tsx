import {
  TouchableOpacity, Text, StyleSheet, Animated,
  View, Modal, ActivityIndicator, Easing,
} from "react-native";
import { useRef, useState, useEffect, useCallback } from "react";
import * as Location from "expo-location";
import { supabase } from "@/lib/supabase";
import { getUserBranchChannelId } from "@/hooks/use-channels";
import { useAuth } from "@/hooks/use-auth";
import { COLORS, FONT, RADIUS, SPACING } from "@/constants/theme";

const TAP_WINDOW_MS = 2000; // 3 taps must happen within 2 seconds
const REQUIRED_TAPS = 3;

export default function SosButton() {
  const { profile, session } = useAuth();
  const [tapCount, setTapCount] = useState(0);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [showConfirm, setShowConfirm] = useState(false);

  const tapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const glowAnim  = useRef(new Animated.Value(0)).current;

  // Pulse animation when idle
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.08, duration: 1000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1.0,  duration: 1000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, []);

  // Countdown to reset tap count
  useEffect(() => {
    if (tapCount === 0) return;
    setCountdown(tapCount);
    if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
    tapTimerRef.current = setTimeout(() => {
      setTapCount(0);
      setCountdown(0);
    }, TAP_WINDOW_MS);
    return () => { if (tapTimerRef.current) clearTimeout(tapTimerRef.current); };
  }, [tapCount]);

  const flashPress = () => {
    Animated.sequence([
      Animated.timing(scaleAnim, { toValue: 0.88, duration: 80, useNativeDriver: true }),
      Animated.timing(scaleAnim, { toValue: 1.12, duration: 100, useNativeDriver: true }),
      Animated.timing(scaleAnim, { toValue: 1.0,  duration: 80,  useNativeDriver: true }),
    ]).start();
    Animated.sequence([
      Animated.timing(glowAnim, { toValue: 1, duration: 150, useNativeDriver: false }),
      Animated.timing(glowAnim, { toValue: 0, duration: 400, useNativeDriver: false }),
    ]).start();
  };

  const triggerSOS = useCallback(async () => {
    if (sending || !session?.user || !profile) return;
    setSending(true);
    setShowConfirm(true);

    try {
      // 1. Get location
      let latitude: number | null = null;
      let longitude: number | null = null;
      let address: string | null = null;

      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status === "granted") {
        const loc = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
        });
        latitude  = loc.coords.latitude;
        longitude = loc.coords.longitude;

        // Reverse geocode
        try {
          const [geo] = await Location.reverseGeocodeAsync({ latitude, longitude });
          if (geo) {
            const parts = [geo.name, geo.street, geo.city, geo.region, geo.country].filter(Boolean);
            address = parts.join(", ");
          }
        } catch {}
      }

      // 2. Insert SOS alert
      const { data: alertData, error } = await supabase
        .from("sos_alerts")
        .insert({
          user_id:   session.user.id,
          branch_id: profile.branch_id ?? null,
          latitude,
          longitude,
          address,
          message:   "EMERGENCY - SOS ACTIVATED",
        })
        .select()
        .single();

      if (error) throw error;

      // 3. Notify all admins via Supabase realtime + push notification record
      const { data: admins } = await supabase
        .from("profiles")
        .select("id")
        .eq("role", "admin")
        .eq("status", "approved");

      // 4. Also notify branch members if branch_id is set
      let branchMemberIds: string[] = [];
      if (profile.branch_id) {
        const { data: members } = await supabase
          .from("kanban_branch_members")
          .select("user_id")
          .eq("branch_id", profile.branch_id);
        branchMemberIds = (members || []).map((m: any) => m.user_id);
      }

      // 5. Insert notification records for admins + branch members
      const recipientIds = [
        ...new Set([
          ...(admins || []).map((a: any) => a.id),
          ...branchMemberIds,
        ]),
      ].filter((id) => id !== session.user.id);

      if (recipientIds.length > 0) {
        const notifications = recipientIds.map((userId) => ({
          user_id:    userId,
          type:       "sos",
          title:      "🚨 EMERGENCY SOS",
          message:    `${profile.full_name ?? profile.email} triggered SOS${address ? ` at ${address}` : ""}`,
          data:       JSON.stringify({ sos_alert_id: alertData.id, latitude, longitude }),
          read:       false,
          created_at: new Date().toISOString(),
        }));

        // Try to insert notifications — graceful fallback if table doesn't exist
        try {
          await supabase.from("notifications").insert(notifications);
        } catch (_notifErr) {
          // notifications table may not exist yet — safe to ignore
        }
      }

      // 6. Post the SOS as a message in the branch group channel
      // Uses getUserBranchChannelId which checks BOTH profiles.branch_id
      // and kanban_branch_members — works even if profiles.branch_id is null
      try {
        const channelId = await getUserBranchChannelId(session.user.id);
        if (channelId) {
          const mapLink = latitude && longitude
            ? `https://www.google.com/maps?q=${latitude},${longitude}`
            : null;
          const msgParts = [
            "🚨 EMERGENCY SOS ACTIVATED",
            `👤 ${profile.full_name ?? profile.email}`,
            address ? `📍 ${address}` : null,
            latitude && longitude ? `🗺 ${latitude.toFixed(5)}, ${longitude.toFixed(5)}` : null,
            mapLink ? `🔗 ${mapLink}` : null,
          ].filter(Boolean) as string[];

          const { error: msgErr } = await supabase.from("channel_messages").insert({
            channel_id:   channelId,
            user_id:      session.user.id,
            content:      msgParts.join("\n"),
            message_type: "text",
          });
          if (msgErr) console.error("[SOS] channel message insert error:", msgErr.message);
          else console.log("[SOS] Emergency message sent to branch channel:", channelId);
        } else {
          console.warn("[SOS] No branch channel found for user — SOS alert still saved.");
        }
      } catch (chErr: any) {
        console.error("[SOS] branch channel error:", chErr?.message);
      }

      setSent(true);
    } catch (err) {
      console.error("[SOS] Error:", err);
    } finally {
      setSending(false);
    }
  }, [sending, session, profile]);

  const handlePress = () => {
    flashPress();
    const next = tapCount + 1;
    setTapCount(next);
    if (next >= REQUIRED_TAPS) {
      setTapCount(0);
      if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
      triggerSOS();
    }
  };

  const closeModal = () => {
    setShowConfirm(false);
    setSent(false);
  };

  const glowColor = glowAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ["rgba(239,68,68,0)", "rgba(239,68,68,0.5)"],
  });

  const isActive = tapCount > 0;

  return (
    <>
      {/* Tap progress dots */}
      {isActive && (
        <View style={styles.dotsRow}>
          {[1, 2, 3].map((i) => (
            <View
              key={i}
              style={[styles.dot, i <= tapCount && styles.dotActive]}
            />
          ))}
        </View>
      )}

      {/* SOS Button */}
      <Animated.View style={{ transform: [{ scale: isActive ? scaleAnim : pulseAnim }] }}>
        <Animated.View style={[styles.glow, { backgroundColor: glowColor, borderRadius: RADIUS.full }]}>
          <TouchableOpacity
            onPress={handlePress}
            activeOpacity={0.85}
            style={[styles.btn, isActive && styles.btnActive]}
          >
            <Text style={styles.label}>SOS</Text>
            {isActive && (
              <Text style={styles.tapHint}>{REQUIRED_TAPS - tapCount}×</Text>
            )}
          </TouchableOpacity>
        </Animated.View>
      </Animated.View>

      {/* Confirmation Modal */}
      <Modal visible={showConfirm} transparent animationType="fade">
        <View style={styles.overlay}>
          <View style={styles.modal}>
            {sending ? (
              <>
                <View style={styles.alertIconBox}>
                  <ActivityIndicator color={COLORS.error} size="large" />
                </View>
                <Text style={styles.modalTitle}>Sending SOS…</Text>
                <Text style={styles.modalSub}>Getting your location and alerting administrators.</Text>
              </>
            ) : sent ? (
              <>
                <View style={[styles.alertIconBox, styles.alertIconSent]}>
                  <Text style={styles.alertIconText}>✓</Text>
                </View>
                <Text style={styles.modalTitle}>SOS Sent</Text>
                <Text style={styles.modalSub}>
                  Administrators and your branch group have been alerted with your location.
                  {"\n\n"}Stay calm. Help is on the way.
                </Text>
                <TouchableOpacity style={styles.closeBtn} onPress={closeModal}>
                  <Text style={styles.closeBtnText}>OK</Text>
                </TouchableOpacity>
              </>
            ) : null}
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  dotsRow: {
    flexDirection: "row",
    gap: 4,
    marginBottom: 4,
    justifyContent: "center",
  },
  dot: {
    width: 6, height: 6, borderRadius: 3,
    backgroundColor: COLORS.border,
  },
  dotActive: { backgroundColor: COLORS.error },
  glow: {
    padding: 3,
  },
  btn: {
    width: 48, height: 48,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.error,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: COLORS.error,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.5,
    shadowRadius: 8,
    elevation: 8,
  },
  btnActive: {
    backgroundColor: "#b91c1c",
    shadowOpacity: 0.8,
    shadowRadius: 14,
  },
  label: {
    fontSize: 10,
    fontWeight: FONT.weights.black,
    color: "#fff",
    letterSpacing: 1,
  },
  tapHint: {
    fontSize: 8,
    color: "rgba(255,255,255,0.8)",
    fontWeight: FONT.weights.bold,
    marginTop: 1,
  },
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.7)",
    alignItems: "center",
    justifyContent: "center",
    padding: SPACING.lg,
  },
  modal: {
    backgroundColor: COLORS.bgCard,
    borderRadius: RADIUS.xl,
    padding: SPACING.xl,
    width: "100%",
    maxWidth: 340,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "rgba(239,68,68,0.3)",
  },
  alertIconBox: {
    width: 72, height: 72,
    borderRadius: RADIUS.full,
    backgroundColor: "rgba(239,68,68,0.15)",
    borderWidth: 2, borderColor: "rgba(239,68,68,0.4)",
    alignItems: "center", justifyContent: "center",
    marginBottom: SPACING.md,
  },
  alertIconSent: {
    backgroundColor: "rgba(74,222,128,0.15)",
    borderColor: "rgba(74,222,128,0.4)",
  },
  alertIconText: { fontSize: 30 },
  modalTitle: {
    fontSize: FONT.sizes.xl, fontWeight: FONT.weights.bold,
    color: COLORS.text, marginBottom: SPACING.sm,
  },
  modalSub: {
    fontSize: FONT.sizes.sm, color: COLORS.textMuted,
    textAlign: "center", lineHeight: 20,
  },
  closeBtn: {
    marginTop: SPACING.lg,
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 12, paddingHorizontal: SPACING.xl,
  },
  closeBtnText: {
    fontSize: FONT.sizes.md, fontWeight: FONT.weights.bold,
    color: "#000", letterSpacing: 1,
  },
});
