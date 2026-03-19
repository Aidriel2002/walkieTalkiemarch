import {
  View, Text, StyleSheet, SafeAreaView, ScrollView,
  TouchableOpacity, Switch, Alert,
} from "react-native";
import { useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { COLORS, FONT, RADIUS, SPACING } from "@/constants/theme";

export default function AdminSettings() {
  const { profile, signOut } = useAuth();
  const [pushEnabled, setPushEnabled]       = useState(true);
  const [sosAlertsEnabled, setSosAlertsEnabled] = useState(true);
  const [locationEnabled, setLocationEnabled]   = useState(true);
  const [soundEnabled, setSoundEnabled]         = useState(true);

  const handleLogout = () => {
    Alert.alert("Sign Out", "Are you sure you want to sign out?", [
      { text: "Cancel", style: "cancel" },
      { text: "Sign Out", style: "destructive", onPress: signOut },
    ]);
  };

  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={styles.pageTitle}>⚙️ Settings</Text>

        {/* Admin Profile Card */}
        <View style={styles.profileCard}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>
              {(profile?.full_name ?? profile?.email ?? "A")[0].toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.profileName}>{profile?.full_name ?? "Administrator"}</Text>
            <Text style={styles.profileEmail}>{profile?.email}</Text>
          </View>
          <View style={styles.roleChip}>
            <Text style={styles.roleChipText}>ADMIN</Text>
          </View>
        </View>

        {/* Notifications */}
        <Text style={styles.sectionLabel}>NOTIFICATIONS</Text>
        <View style={styles.card}>
          <SettingRow label="Push Notifications"   sub="Task updates and system alerts"    icon="🔔" value={pushEnabled}       onToggle={setPushEnabled} />
          <Div />
          <SettingRow label="SOS Emergency Alerts" sub="Instant alerts when staff triggers SOS" icon="🚨" value={sosAlertsEnabled} onToggle={setSosAlertsEnabled} />
          <Div />
          <SettingRow label="Sound Alerts"         sub="Play sound for new messages"       icon="🔊" value={soundEnabled}      onToggle={setSoundEnabled} />
        </View>

        {/* Permissions */}
        <Text style={styles.sectionLabel}>PERMISSIONS</Text>
        <View style={styles.card}>
          <SettingRow label="Location Access"  sub="View staff locations on dashboard" icon="📍" value={locationEnabled} onToggle={setLocationEnabled} />
          <Div />
          <SettingRow label="Microphone"       sub="Voice messages in channels"        icon="🎙" value={true}           onToggle={() => {}} />
          <Div />
          <SettingRow label="Camera"           sub="Photo messages in channels"        icon="📷" value={true}           onToggle={() => {}} />
        </View>

        {/* Account Info */}
        <Text style={styles.sectionLabel}>ACCOUNT</Text>
        <View style={styles.card}>
          <InfoRow label="Role"         value={profile?.role ?? "—"} />
          <Div />
          <InfoRow label="Status"       value={profile?.status ?? "—"} />
          <Div />
          <InfoRow label="Member since" value={
            profile?.created_at
              ? new Date(profile.created_at).toLocaleDateString("en-PH", { month: "long", year: "numeric" })
              : "—"
          } />
        </View>

        {/* Danger Zone */}
        <Text style={styles.sectionLabel}>DANGER ZONE</Text>
        <View style={styles.card}>
          <TouchableOpacity style={styles.dangerRow} onPress={() => Alert.alert("Reset Data", "This will clear all cached data. Continue?", [{ text: "Cancel" }, { text: "Reset", style: "destructive" }])}>
            <Text style={styles.dangerIcon}>🗑</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.dangerLabel}>Clear Cache</Text>
              <Text style={styles.dangerSub}>Reset all locally cached data</Text>
            </View>
            <Text style={styles.dangerArrow}>›</Text>
          </TouchableOpacity>
        </View>

        {/* Logout */}
        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} activeOpacity={0.8}>
          <Text style={styles.logoutBtnText}>SIGN OUT</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

function Div() {
  return <View style={styles.divider} />;
}

function SettingRow({ label, sub, icon, value, onToggle, disabled = false }: any) {
  return (
    <View style={styles.settingRow}>
      <Text style={styles.settingIcon}>{icon}</Text>
      <View style={{ flex: 1 }}>
        <Text style={styles.settingLabel}>{label}</Text>
        <Text style={styles.settingSub}>{sub}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onToggle}
        disabled={disabled}
        trackColor={{ false: COLORS.border, true: COLORS.admin }}
        thumbColor="#fff"
      />
    </View>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: SPACING.lg, paddingBottom: 80 },
  pageTitle: { fontSize: FONT.sizes.xl, fontWeight: FONT.weights.bold, color: COLORS.text, marginBottom: SPACING.lg },
  profileCard: {
    flexDirection: "row", alignItems: "center", gap: SPACING.md,
    backgroundColor: COLORS.bgCard, borderRadius: RADIUS.lg,
    padding: SPACING.md, borderWidth: 1, borderColor: COLORS.border, marginBottom: SPACING.lg,
  },
  avatar: {
    width: 56, height: 56, borderRadius: RADIUS.full, backgroundColor: COLORS.adminBg,
    alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: COLORS.admin,
  },
  avatarText: { fontSize: FONT.sizes.xl, fontWeight: FONT.weights.bold, color: COLORS.admin },
  profileName: { fontSize: FONT.sizes.md, fontWeight: FONT.weights.bold, color: COLORS.text },
  profileEmail: { fontSize: FONT.sizes.xs, color: COLORS.textMuted, marginTop: 1 },
  roleChip: {
    backgroundColor: COLORS.adminBg, borderRadius: RADIUS.full,
    paddingHorizontal: 10, paddingVertical: 4,
    borderWidth: 1, borderColor: "rgba(192,132,252,0.3)",
  },
  roleChipText: { fontSize: 9, fontWeight: FONT.weights.bold, color: COLORS.admin, letterSpacing: 1.5 },
  sectionLabel: {
    fontSize: FONT.sizes.xs, fontWeight: FONT.weights.bold, color: COLORS.textMuted,
    letterSpacing: 2, marginBottom: SPACING.sm, marginTop: SPACING.md,
  },
  card: {
    backgroundColor: COLORS.bgCard, borderRadius: RADIUS.lg,
    borderWidth: 1, borderColor: COLORS.border, overflow: "hidden", marginBottom: SPACING.sm,
  },
  divider: { height: 1, backgroundColor: COLORS.border, marginLeft: SPACING.md },
  settingRow: { flexDirection: "row", alignItems: "center", padding: SPACING.md, gap: SPACING.md },
  settingIcon: { fontSize: 20, width: 28 },
  settingLabel: { fontSize: FONT.sizes.sm, fontWeight: FONT.weights.medium, color: COLORS.text },
  settingSub: { fontSize: FONT.sizes.xs, color: COLORS.textMuted, marginTop: 1 },
  infoRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: SPACING.md },
  infoLabel: { fontSize: FONT.sizes.sm, color: COLORS.textMuted },
  infoValue: { fontSize: FONT.sizes.sm, fontWeight: FONT.weights.semibold, color: COLORS.text, textTransform: "capitalize" },
  dangerRow: { flexDirection: "row", alignItems: "center", padding: SPACING.md, gap: SPACING.md },
  dangerIcon: { fontSize: 20, width: 28 },
  dangerLabel: { fontSize: FONT.sizes.sm, fontWeight: FONT.weights.medium, color: COLORS.error },
  dangerSub: { fontSize: FONT.sizes.xs, color: COLORS.textMuted, marginTop: 1 },
  dangerArrow: { fontSize: 22, color: COLORS.textDim },
  logoutBtn: {
    marginTop: SPACING.lg, backgroundColor: "transparent", borderRadius: RADIUS.md,
    paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: COLORS.error,
  },
  logoutBtnText: { fontSize: FONT.sizes.sm, fontWeight: FONT.weights.bold, color: COLORS.error, letterSpacing: 2 },
});
