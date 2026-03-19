import {
  View, Text, StyleSheet, SafeAreaView, ScrollView,
  TouchableOpacity, Switch, Alert,
} from "react-native";
import { useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { COLORS, FONT, RADIUS, SPACING } from "@/constants/theme";

export default function StaffSettings() {
  const { profile, signOut } = useAuth();
  const [pushEnabled, setPushEnabled] = useState(true);
  const [locationEnabled, setLocationEnabled] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);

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

        {/* Profile Card */}
        <View style={styles.profileCard}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>
              {(profile?.full_name ?? profile?.email ?? "S")[0].toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.profileName}>{profile?.full_name ?? "Staff Member"}</Text>
            <Text style={styles.profileEmail}>{profile?.email}</Text>
          </View>
          <View style={styles.roleChip}>
            <Text style={styles.roleChipText}>{profile?.role?.toUpperCase()}</Text>
          </View>
        </View>

        {/* Notifications */}
        <Text style={styles.sectionLabel}>NOTIFICATIONS</Text>
        <View style={styles.settingsCard}>
          <SettingRow
            label="Push Notifications"
            sub="Task updates and alerts"
            icon="🔔"
            value={pushEnabled}
            onToggle={setPushEnabled}
          />
          <View style={styles.divider} />
          <SettingRow
            label="Sound Alerts"
            sub="Play sound for new messages"
            icon="🔊"
            value={soundEnabled}
            onToggle={setSoundEnabled}
          />
          <View style={styles.divider} />
          <SettingRow
            label="SOS Alerts"
            sub="Receive emergency notifications"
            icon="🚨"
            value={true}
            onToggle={() => {}}
            disabled
          />
        </View>

        {/* Permissions */}
        <Text style={styles.sectionLabel}>PERMISSIONS</Text>
        <View style={styles.settingsCard}>
          <SettingRow
            label="Location Access"
            sub="Required for task tracking and SOS"
            icon="📍"
            value={locationEnabled}
            onToggle={setLocationEnabled}
          />
          <View style={styles.divider} />
          <SettingRow
            label="Microphone"
            sub="Voice messages in channels"
            icon="🎙"
            value={true}
            onToggle={() => {}}
          />
          <View style={styles.divider} />
          <SettingRow
            label="Camera"
            sub="Photo messages in channels"
            icon="📷"
            value={true}
            onToggle={() => {}}
          />
        </View>

        {/* Account info */}
        <Text style={styles.sectionLabel}>ACCOUNT</Text>
        <View style={styles.settingsCard}>
          <InfoRow label="Role" value={profile?.role ?? "—"} />
          <View style={styles.divider} />
          <InfoRow label="Status" value={profile?.status ?? "—"} />
          <View style={styles.divider} />
          <InfoRow label="Member since" value={profile?.created_at ? new Date(profile.created_at).toLocaleDateString("en-PH", { month: "long", year: "numeric" }) : "—"} />
        </View>

        {/* Logout */}
        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} activeOpacity={0.8}>
          <Text style={styles.logoutBtnText}>SIGN OUT</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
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
        trackColor={{ false: COLORS.border, true: COLORS.primary }}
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
    width: 56, height: 56, borderRadius: RADIUS.full, backgroundColor: COLORS.staffBg,
    alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: COLORS.staff,
  },
  avatarText: { fontSize: FONT.sizes.xl, fontWeight: FONT.weights.bold, color: COLORS.staff },
  profileName: { fontSize: FONT.sizes.md, fontWeight: FONT.weights.bold, color: COLORS.text },
  profileEmail: { fontSize: FONT.sizes.xs, color: COLORS.textMuted, marginTop: 1 },
  roleChip: { backgroundColor: COLORS.staffBg, borderRadius: RADIUS.full, paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1, borderColor: "rgba(96,165,250,0.3)" },
  roleChipText: { fontSize: 9, fontWeight: FONT.weights.bold, color: COLORS.staff, letterSpacing: 1.5 },
  sectionLabel: { fontSize: FONT.sizes.xs, fontWeight: FONT.weights.bold, color: COLORS.textMuted, letterSpacing: 2, marginBottom: SPACING.sm, marginTop: SPACING.md },
  settingsCard: { backgroundColor: COLORS.bgCard, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.border, overflow: "hidden", marginBottom: SPACING.sm },
  divider: { height: 1, backgroundColor: COLORS.border, marginLeft: SPACING.md },
  settingRow: { flexDirection: "row", alignItems: "center", padding: SPACING.md, gap: SPACING.md },
  settingIcon: { fontSize: 20, width: 28 },
  settingLabel: { fontSize: FONT.sizes.sm, fontWeight: FONT.weights.medium, color: COLORS.text },
  settingSub: { fontSize: FONT.sizes.xs, color: COLORS.textMuted, marginTop: 1 },
  infoRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: SPACING.md },
  infoLabel: { fontSize: FONT.sizes.sm, color: COLORS.textMuted },
  infoValue: { fontSize: FONT.sizes.sm, fontWeight: FONT.weights.semibold, color: COLORS.text, textTransform: "capitalize" },
  logoutBtn: {
    marginTop: SPACING.lg, backgroundColor: "transparent", borderRadius: RADIUS.md,
    paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: COLORS.error,
  },
  logoutBtnText: { fontSize: FONT.sizes.sm, fontWeight: FONT.weights.bold, color: COLORS.error, letterSpacing: 2 },
});
