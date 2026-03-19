import {
  View, Text, ScrollView, TouchableOpacity,
  StyleSheet, SafeAreaView, ActivityIndicator,
} from "react-native";
import { useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { COLORS, FONT, RADIUS, SPACING } from "@/constants/theme";

export default function EulaScreen() {
  const { acceptEula, declineEula, profile } = useAuth();
  const [accepting, setAccepting] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [scrolledToBottom, setScrolledToBottom] = useState(false);

  const handleScroll = ({ nativeEvent }: any) => {
    const { layoutMeasurement, contentOffset, contentSize } = nativeEvent;
    const isBottom = layoutMeasurement.height + contentOffset.y >= contentSize.height - 40;
    if (isBottom) setScrolledToBottom(true);
  };

  const handleAccept = async () => {
    setAccepting(true);
    await acceptEula();
    setAccepting(false);
  };

  const handleDecline = async () => {
    setDeclining(true);
    await declineEula();
    setDeclining(false);
  };

  return (
    <SafeAreaView style={styles.root}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.logoBox}>
          <Text style={styles.logoLetter}>W</Text>
        </View>
        <View style={styles.headerText}>
          <Text style={styles.title}>Terms of Service</Text>
          <Text style={styles.subtitle}>End User License Agreement · v1.0</Text>
        </View>
      </View>

      {/* Greeting */}
      <View style={styles.greetingRow}>
        <Text style={styles.greetingText}>
          Welcome, <Text style={styles.greetingName}>{profile?.full_name ?? profile?.email ?? "User"}</Text>.
        </Text>
        <Text style={styles.greetingHint}>Please read and scroll to the bottom before accepting.</Text>
      </View>

      {/* EULA Content */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        onScroll={handleScroll}
        scrollEventThrottle={200}
        showsVerticalScrollIndicator
      >
        <Section title="1. Acceptance of Terms">
          By using the Walkie application ("App"), you agree to be bound by these Terms of Service. If you do not agree to these terms, you must not use the App and your access will be terminated.
        </Section>

        <Section title="2. Use of the Application">
          The App is provided exclusively for authorized personnel. You agree to use it only for legitimate business purposes within your assigned role. Unauthorized access, sharing of credentials, or misuse of the system is strictly prohibited and may result in disciplinary action.
        </Section>

        <Section title="3. Location Data & SOS Feature">
          The App may collect your real-time GPS location when you activate the SOS emergency feature. This data is transmitted to designated administrators and emergency contacts to facilitate rapid response. Location is only shared during active SOS events and is stored for audit purposes.
        </Section>

        <Section title="4. Data Privacy">
          Your personal data (name, email, role, activity logs) is processed for operational purposes only. Data is stored securely using industry-standard encryption. We do not sell or share your data with third parties outside the organization.
        </Section>

        <Section title="5. Channels & Communication">
          Task-based channels created within the App are monitored by administrators. All messages, files, and communications within the App may be reviewed for compliance and safety purposes.
        </Section>

        <Section title="6. User Conduct">
          You agree not to: (a) use the App to harass or harm others; (b) transmit false emergency alerts; (c) attempt to circumvent security controls; (d) share account credentials with unauthorized persons.
        </Section>

        <Section title="7. Account Suspension">
          Violation of these terms may result in immediate account suspension. The organization reserves the right to terminate access at any time without prior notice in cases of misconduct.
        </Section>

        <Section title="8. Emergency Alerts">
          The SOS feature is intended for genuine emergencies only. Misuse of emergency alerts is a serious violation that may result in disciplinary action and removal from the platform.
        </Section>

        <Section title="9. Limitation of Liability">
          The App is provided "as is". The organization is not liable for any indirect or incidental damages arising from the use or inability to use the service. In emergency situations, always contact official emergency services (911 or local equivalent) in addition to using the App.
        </Section>

        <Section title="10. Changes to Terms">
          These terms may be updated periodically. Continued use of the App after changes are posted constitutes acceptance of the revised terms. You will be prompted to review and accept updated terms when they are released.
        </Section>

        <View style={styles.lastUpdated}>
          <Text style={styles.lastUpdatedText}>Last updated: March 2026 · Version 1.0</Text>
        </View>
      </ScrollView>

      {/* Scroll hint */}
      {!scrolledToBottom && (
        <View style={styles.scrollHint}>
          <Text style={styles.scrollHintText}>↓ Scroll to read all terms</Text>
        </View>
      )}

      {/* Action Buttons */}
      <View style={styles.actions}>
        <TouchableOpacity
          style={[styles.declineBtn, declining && styles.btnDisabled]}
          onPress={handleDecline}
          disabled={declining || accepting}
          activeOpacity={0.8}
        >
          {declining
            ? <ActivityIndicator color={COLORS.error} size="small" />
            : <Text style={styles.declineBtnText}>DECLINE</Text>
          }
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.acceptBtn,
            (!scrolledToBottom || accepting) && styles.acceptBtnDisabled,
          ]}
          onPress={handleAccept}
          disabled={!scrolledToBottom || accepting || declining}
          activeOpacity={0.85}
        >
          {accepting
            ? <ActivityIndicator color="#000" size="small" />
            : <Text style={styles.acceptBtnText}>ACCEPT & CONTINUE →</Text>
          }
        </TouchableOpacity>
      </View>

      {/* Decline warning */}
      <Text style={styles.declineWarning}>
        Declining will sign you out and revoke your access.
      </Text>
    </SafeAreaView>
  );
}

function Section({ title, children }: { title: string; children: string }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <Text style={styles.sectionBody}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  logoBox: {
    width: 40, height: 40, borderRadius: RADIUS.md,
    backgroundColor: COLORS.primary,
    alignItems: "center", justifyContent: "center",
  },
  logoLetter: { fontSize: 20, fontWeight: FONT.weights.black, color: "#000" },
  headerText: { flex: 1 },
  title: { fontSize: FONT.sizes.lg, fontWeight: FONT.weights.bold, color: COLORS.text },
  subtitle: { fontSize: FONT.sizes.xs, color: COLORS.textMuted, marginTop: 1 },
  greetingRow: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.bgCard,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  greetingText: { fontSize: FONT.sizes.sm, color: COLORS.textMuted },
  greetingName: { color: COLORS.primary, fontWeight: FONT.weights.bold },
  greetingHint: { fontSize: FONT.sizes.xs, color: COLORS.textDim, marginTop: 2 },
  scroll: { flex: 1 },
  scrollContent: { padding: SPACING.lg, paddingBottom: SPACING.xl },
  section: { marginBottom: SPACING.lg },
  sectionTitle: {
    fontSize: FONT.sizes.sm, fontWeight: FONT.weights.bold,
    color: COLORS.primary, marginBottom: 6, letterSpacing: 0.3,
  },
  sectionBody: {
    fontSize: FONT.sizes.sm, color: COLORS.textMuted,
    lineHeight: 21,
  },
  lastUpdated: { alignItems: "center", paddingTop: SPACING.md },
  lastUpdatedText: { fontSize: FONT.sizes.xs, color: COLORS.textDim },
  scrollHint: {
    alignItems: "center", paddingVertical: 6,
    backgroundColor: COLORS.bgCard,
    borderTopWidth: 1, borderTopColor: COLORS.border,
  },
  scrollHintText: { fontSize: FONT.sizes.xs, color: COLORS.textMuted },
  actions: {
    flexDirection: "row",
    gap: SPACING.sm,
    padding: SPACING.md,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  declineBtn: {
    flex: 1, paddingVertical: 14, borderRadius: RADIUS.md,
    borderWidth: 1, borderColor: COLORS.error,
    alignItems: "center", justifyContent: "center",
  },
  declineBtnText: {
    fontSize: FONT.sizes.sm, fontWeight: FONT.weights.bold,
    color: COLORS.error, letterSpacing: 1.5,
  },
  acceptBtn: {
    flex: 2, paddingVertical: 14, borderRadius: RADIUS.md,
    backgroundColor: COLORS.primary,
    alignItems: "center", justifyContent: "center",
    shadowColor: COLORS.primary, shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4, shadowRadius: 10, elevation: 6,
  },
  acceptBtnDisabled: { backgroundColor: COLORS.border, shadowOpacity: 0, elevation: 0 },
  acceptBtnText: {
    fontSize: FONT.sizes.sm, fontWeight: FONT.weights.bold,
    color: "#000", letterSpacing: 1.5,
  },
  btnDisabled: { opacity: 0.5 },
  declineWarning: {
    textAlign: "center", fontSize: FONT.sizes.xs,
    color: COLORS.textDim, paddingBottom: SPACING.sm,
    paddingHorizontal: SPACING.lg,
  },
});
