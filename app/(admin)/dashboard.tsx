import {
  View, Text, StyleSheet, ScrollView, SafeAreaView,
  TouchableOpacity, ActivityIndicator, Dimensions,
} from "react-native";
import { useState, useEffect, useCallback } from "react";
import MapView, { Marker, PROVIDER_DEFAULT } from "react-native-maps";
import { useAuth } from "@/hooks/use-auth";
import { supabase, SosAlert } from "@/lib/supabase";
import { COLORS, FONT, RADIUS, SPACING } from "@/constants/theme";

const { width: SW } = Dimensions.get("window");

interface DayStat {
  label: string;
  value: number;
  color: string;
}

interface LeaderLoc {
  userId: string;
  name: string;
  taskTitle: string;
  latitude: number;
  longitude: number;
  isOnline: boolean;
  recordedAt: string;
}

export default function AdminDashboard() {
  const { profile, signOut } = useAuth();
  const [sosAlerts, setSosAlerts] = useState<any[]>([]);
  const [leaderLocations, setLeaderLocations] = useState<LeaderLoc[]>([]);
  const [dayStats, setDayStats] = useState<DayStat[]>([]);
  const [loading, setLoading] = useState(true);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      // Today's task stats
      const { data: taskRows } = await supabase
        .from("kanban_tasks")
        .select("status,updated_at")
        .gte("updated_at", today.toISOString());

      const grouped: Record<string, number> = {};
      (taskRows || []).forEach((t: any) => { grouped[t.status] = (grouped[t.status] || 0) + 1; });

      // How many groups confirmed a task today
      const { data: confRows } = await supabase
        .from("task_start_confirmations")
        .select("task_id,confirmed")
        .eq("confirmed", true)
        .gte("confirmed_at", today.toISOString());
      const uniqueConfirmedTasks = new Set((confRows || []).map((r: any) => r.task_id)).size;

      setDayStats([
        { label: "Started Today",    value: grouped["in_progress"] ?? 0, color: COLORS.staff },
        { label: "Completed Today",  value: grouped["done"] ?? 0,        color: COLORS.primary },
        { label: "Groups Confirmed", value: uniqueConfirmedTasks,        color: COLORS.warning },
        { label: "Pending Review",   value: grouped["validating"] ?? 0,  color: COLORS.admin },
      ]);

      // Active SOS alerts
      const { data: sos } = await supabase
        .from("sos_alerts")
        .select("*, profiles(full_name, email)")
        .eq("resolved", false)
        .order("created_at", { ascending: false });
      setSosAlerts(sos || []);

      // Leader live locations — fetch site_leader_id from active tasks
      const { data: activeTasks } = await supabase
        .from("kanban_tasks")
        .select("id,title,site_leader_id")
        .in("status", ["in_progress", "validating"])
        .not("site_leader_id", "is", null);

      if (activeTasks?.length) {
        const leaderIds = activeTasks.map((t: any) => t.site_leader_id);
        const { data: locRows } = await supabase
          .from("staff_locations")
          .select("user_id,latitude,longitude,is_online,recorded_at")
          .in("user_id", leaderIds);

        const { data: profRows } = await supabase
          .from("profiles").select("id,full_name,email").in("id", leaderIds);
        const profMap: Record<string, string> = {};
        (profRows || []).forEach((p: any) => { profMap[p.id] = p.full_name ?? p.email; });

        const locs: LeaderLoc[] = (locRows || []).map((loc: any) => {
          const task = activeTasks.find((t: any) => t.site_leader_id === loc.user_id);
          return {
            userId: loc.user_id,
            name: profMap[loc.user_id] ?? "Unknown",
            taskTitle: task?.title ?? "Task",
            latitude: loc.latitude,
            longitude: loc.longitude,
            isOnline: loc.is_online,
            recordedAt: loc.recorded_at,
          };
        });
        setLeaderLocations(locs);
      } else {
        setLeaderLocations([]);
      }
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  // Realtime SOS
  useEffect(() => {
    const ch = supabase.channel("admin-sos-rt")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "sos_alerts" }, loadData)
      .on("postgres_changes", { event: "*", schema: "public", table: "staff_locations" }, () => {
        // refresh leader locations
        loadData();
      })
      .subscribe();
    return () => supabase.removeChannel(ch);
  }, [loadData]);

  const resolveAlert = async (id: string) => {
    setResolvingId(id);
    await supabase.from("sos_alerts").update({ resolved: true, resolved_by: profile?.id, resolved_at: new Date().toISOString() }).eq("id", id);
    setSosAlerts(prev => prev.filter(a => a.id !== id));
    setResolvingId(null);
  };

  const fmt = (dt: string) => new Date(dt).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const barW = (SW - SPACING.lg * 2 - SPACING.sm * 3) / 4;
  const maxStat = Math.max(...dayStats.map(s => s.value), 1);

  const mapRegion = leaderLocations.length
    ? { latitude: leaderLocations[0].latitude, longitude: leaderLocations[0].longitude, latitudeDelta: 0.05, longitudeDelta: 0.05 }
    : { latitude: 8.15, longitude: 124.23, latitudeDelta: 0.1, longitudeDelta: 0.1 };

  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Header */}
        <View style={styles.header}>
          <View style={{ flex: 1, paddingRight: 64 }}>
            <Text style={styles.greeting}>Admin Dashboard</Text>
            <Text style={styles.name} numberOfLines={1}>{profile?.full_name ?? "Admin"}</Text>
          </View>
          <View style={styles.roleChip}>
            <Text style={styles.roleChipDot}>●</Text>
            <Text style={styles.roleChipText}>ADMIN</Text>
          </View>
        </View>

        {/* Today's Stats Bar Chart */}
        <View style={styles.chartCard}>
          <Text style={styles.chartTitle}>TODAY'S ACTIVITY</Text>
          {loading
            ? <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 20 }} />
            : <View style={styles.barsRow}>
                {dayStats.map(({ label, value, color }) => {
                  const h = Math.max(4, (value / maxStat) * 80);
                  return (
                    <View key={label} style={[styles.barCol, { width: barW }]}>
                      <Text style={styles.barVal}>{value}</Text>
                      <View style={[styles.bar, { height: h, backgroundColor: color }]} />
                      <Text style={styles.barLabel}>{label}</Text>
                    </View>
                  );
                })}
              </View>
          }
        </View>

        {/* SOS Alerts */}
        {sosAlerts.length > 0 && (
          <>
            <View style={styles.sosHeader}>
              <Text style={styles.sosTitle}>🚨 ACTIVE SOS ALERTS</Text>
              <View style={styles.sosBadge}><Text style={styles.sosBadgeText}>{sosAlerts.length}</Text></View>
            </View>
            <View style={styles.sosAlertsList}>
              {sosAlerts.map((alert: any) => (
                <View key={alert.id} style={styles.sosCard}>
                  <View style={styles.sosCardTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.sosName}>{alert.profiles?.full_name ?? alert.profiles?.email}</Text>
                      <Text style={styles.sosTime}>{fmt(alert.created_at)}</Text>
                    </View>
                    <TouchableOpacity
                      style={[styles.resolveBtn, resolvingId === alert.id && styles.btnDisabled]}
                      onPress={() => resolveAlert(alert.id)}
                      disabled={resolvingId === alert.id}
                    >
                      {resolvingId === alert.id
                        ? <ActivityIndicator color="#fff" size="small" />
                        : <Text style={styles.resolveBtnText}>RESOLVE</Text>
                      }
                    </TouchableOpacity>
                  </View>
                  {alert.address && <Text style={styles.sosAddress}>📍 {alert.address}</Text>}
                </View>
              ))}
            </View>
          </>
        )}

        {/* Live Leader Map */}
        <Text style={styles.sectionLabel}>LIVE STAFF LOCATIONS</Text>
        <View style={styles.mapCard}>
          {leaderLocations.length === 0 ? (
            <View style={styles.mapEmpty}>
              <Text style={styles.mapEmptyText}>No active tasks with site leaders.</Text>
            </View>
          ) : (
            <MapView
              provider={PROVIDER_DEFAULT}
              style={styles.map}
              region={mapRegion}
              showsUserLocation={false}
            >
              {leaderLocations.map((loc) => (
                <Marker
                  key={loc.userId}
                  coordinate={{ latitude: loc.latitude, longitude: loc.longitude }}
                  title={loc.name}
                  description={`${loc.taskTitle} · ${loc.isOnline ? "Online" : "Last seen: " + fmt(loc.recordedAt)}`}
                  pinColor={loc.isOnline ? "#4ade80" : "#f87171"}
                />
              ))}
            </MapView>
          )}
          {leaderLocations.length > 0 && (
            <View style={styles.mapLegend}>
              <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: "#4ade80" }]} /><Text style={styles.legendText}>Online</Text></View>
              <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: "#f87171" }]} /><Text style={styles.legendText}>Last known location</Text></View>
            </View>
          )}
        </View>

        {/* Leader location list */}
        {leaderLocations.length > 0 && (
          <View style={styles.leaderList}>
            {leaderLocations.map((loc) => (
              <View key={loc.userId} style={styles.leaderRow}>
                <View style={[styles.leaderDot, { backgroundColor: loc.isOnline ? COLORS.primary : COLORS.error }]} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.leaderName}>{loc.name}</Text>
                  <Text style={styles.leaderTask}>{loc.taskTitle}</Text>
                </View>
                <Text style={styles.leaderTime}>{loc.isOnline ? "Online" : fmt(loc.recordedAt)}</Text>
              </View>
            ))}
          </View>
        )}

        {/* Sign out */}
        <TouchableOpacity style={styles.signOutBtn} onPress={signOut} activeOpacity={0.8}>
          <Text style={styles.signOutText}>SIGN OUT</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  scrollContent: { paddingBottom: 80 },
  header: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start",
    paddingHorizontal: SPACING.lg, paddingTop: SPACING.lg, paddingBottom: SPACING.md,
  },
  greeting: { fontSize: FONT.sizes.sm, color: COLORS.textMuted, marginBottom: 2 },
  name: { fontSize: FONT.sizes.xxl, fontWeight: FONT.weights.bold, color: COLORS.text },
  roleChip: {
    flexDirection: "row", alignItems: "center", backgroundColor: COLORS.adminBg,
    borderRadius: RADIUS.full, paddingHorizontal: 12, paddingVertical: 6, gap: 5,
    borderWidth: 1, borderColor: "rgba(192,132,252,0.3)",
  },
  roleChipDot: { color: COLORS.admin, fontSize: 8 },
  roleChipText: { color: COLORS.admin, fontSize: FONT.sizes.xs, fontWeight: FONT.weights.bold, letterSpacing: 1.5 },
  chartCard: {
    marginHorizontal: SPACING.lg, backgroundColor: COLORS.bgCard, borderRadius: RADIUS.lg,
    padding: SPACING.md, borderWidth: 1, borderColor: COLORS.border, marginBottom: SPACING.sm,
  },
  chartTitle: { fontSize: FONT.sizes.xs, fontWeight: FONT.weights.bold, color: COLORS.textMuted, letterSpacing: 2, marginBottom: SPACING.md },
  barsRow: { flexDirection: "row", alignItems: "flex-end", gap: SPACING.sm, height: 110 },
  barCol: { alignItems: "center", gap: 4 },
  bar: { width: "100%", borderRadius: 4, minHeight: 4 },
  barVal: { fontSize: 12, fontWeight: FONT.weights.bold, color: COLORS.text },
  barLabel: { fontSize: 8, color: COLORS.textMuted, textAlign: "center" },
  sectionLabel: { fontSize: FONT.sizes.xs, fontWeight: FONT.weights.bold, color: COLORS.textMuted, letterSpacing: 2, paddingHorizontal: SPACING.lg, marginTop: SPACING.md, marginBottom: SPACING.sm },
  sosHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: SPACING.lg, marginTop: SPACING.sm, marginBottom: SPACING.sm },
  sosTitle: { fontSize: FONT.sizes.xs, fontWeight: FONT.weights.bold, color: COLORS.error, letterSpacing: 2 },
  sosBadge: { backgroundColor: COLORS.error, borderRadius: RADIUS.full, width: 22, height: 22, alignItems: "center", justifyContent: "center" },
  sosBadgeText: { fontSize: 11, fontWeight: FONT.weights.bold, color: "#fff" },
  sosAlertsList: { paddingHorizontal: SPACING.lg, gap: SPACING.sm },
  sosCard: { backgroundColor: "rgba(248,113,113,0.08)", borderRadius: RADIUS.lg, padding: SPACING.md, borderWidth: 1, borderColor: "rgba(248,113,113,0.25)" },
  sosCardTop: { flexDirection: "row", alignItems: "center", marginBottom: 4 },
  sosName: { fontSize: FONT.sizes.md, fontWeight: FONT.weights.bold, color: COLORS.text },
  sosTime: { fontSize: FONT.sizes.xs, color: COLORS.textMuted },
  sosAddress: { fontSize: FONT.sizes.xs, color: COLORS.textMuted },
  resolveBtn: { backgroundColor: COLORS.primary, borderRadius: RADIUS.sm, paddingHorizontal: 12, paddingVertical: 6 },
  resolveBtnText: { fontSize: 10, fontWeight: FONT.weights.bold, color: "#000" },
  btnDisabled: { opacity: 0.5 },
  mapCard: { marginHorizontal: SPACING.lg, borderRadius: RADIUS.lg, overflow: "hidden", borderWidth: 1, borderColor: COLORS.border },
  map: { width: "100%", height: 260 },
  mapEmpty: { height: 100, alignItems: "center", justifyContent: "center", backgroundColor: COLORS.bgCard },
  mapEmptyText: { color: COLORS.textMuted, fontSize: FONT.sizes.sm },
  mapLegend: { flexDirection: "row", gap: SPACING.md, padding: SPACING.sm, backgroundColor: COLORS.bgCard },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 10, color: COLORS.textMuted },
  leaderList: { marginHorizontal: SPACING.lg, marginTop: SPACING.sm, backgroundColor: COLORS.bgCard, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.border, overflow: "hidden" },
  leaderRow: { flexDirection: "row", alignItems: "center", gap: SPACING.sm, padding: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  leaderDot: { width: 10, height: 10, borderRadius: 5 },
  leaderName: { fontSize: FONT.sizes.sm, fontWeight: FONT.weights.semibold, color: COLORS.text },
  leaderTask: { fontSize: FONT.sizes.xs, color: COLORS.textMuted },
  leaderTime: { fontSize: 10, color: COLORS.textDim },
  signOutBtn: { marginHorizontal: SPACING.lg, marginTop: SPACING.xl, borderRadius: RADIUS.md, paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: COLORS.border },
  signOutText: { fontSize: FONT.sizes.sm, fontWeight: FONT.weights.bold, color: COLORS.textMuted, letterSpacing: 2 },
});
