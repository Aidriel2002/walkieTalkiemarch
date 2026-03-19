import {
  View, Text, StyleSheet, SafeAreaView, FlatList,
  TouchableOpacity, ActivityIndicator, Modal, ScrollView, Linking,
} from "react-native";
import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/lib/supabase";
import { COLORS, FONT, RADIUS, SPACING } from "@/constants/theme";

interface SiteTask {
  id: string;
  title: string;
  site_name: string;
  site_location: { lat: number; lng: number; address: string } | null;
  site_leader_id: string | null;
  status: string;
  priority: string;
  due_date: string | null;
  branch_id: string | null;
  branch_name: string | null;
  branch_color: string | null;
  assignees: { id: string; full_name: string | null; email: string }[];
  leaderName: string | null;
}

const STATUS_COLOR: Record<string, string> = {
  todo: "#6b7280", in_progress: "#60a5fa",
  validating: "#fbbf24", done: "#4ade80", archived: "#c084fc",
};

const fmt = (dt: string) =>
  new Date(dt).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });

export default function AdminSites() {
  const [sites, setSites] = useState<SiteTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<SiteTask | null>(null);
  const [filter, setFilter] = useState<"all" | "active" | "done">("all");

  const loadSites = useCallback(async () => {
    setLoading(true);
    try {
      // Fetch all tasks that have a site_name (site visit tasks)
      const { data: taskRows } = await supabase
        .from("kanban_tasks")
        .select("id,title,site_name,site_location,site_leader_id,status,priority,due_date,branch_id")
        .not("site_name", "is", null)
        .not("site_name", "eq", "")
        .order("created_at", { ascending: false });

      if (!taskRows?.length) { setSites([]); setLoading(false); return; }

      const taskIds     = taskRows.map((t: any) => t.id);
      const branchIds   = [...new Set(taskRows.map((t: any) => t.branch_id).filter(Boolean))];
      const leaderIds   = [...new Set(taskRows.map((t: any) => t.site_leader_id).filter(Boolean))];

      const [
        { data: branchRows },
        { data: leaderRows },
        { data: assigneeRows },
      ] = await Promise.all([
        branchIds.length
          ? supabase.from("kanban_branches").select("id,name,color").in("id", branchIds)
          : Promise.resolve({ data: [] }),
        leaderIds.length
          ? supabase.from("profiles").select("id,full_name,email").in("id", leaderIds)
          : Promise.resolve({ data: [] }),
        supabase
          .from("kanban_task_assignees")
          .select("task_id,user_id,profiles(id,full_name,email)")
          .in("task_id", taskIds),
      ]);

      const branchMap: Record<string, { name: string; color: string }> = {};
      (branchRows || []).forEach((b: any) => { branchMap[b.id] = { name: b.name, color: b.color }; });

      const leaderMap: Record<string, string> = {};
      (leaderRows || []).forEach((p: any) => { leaderMap[p.id] = p.full_name ?? p.email; });

      const assigneeMap: Record<string, any[]> = {};
      (assigneeRows || []).forEach((a: any) => {
        if (!assigneeMap[a.task_id]) assigneeMap[a.task_id] = [];
        if (a.profiles) assigneeMap[a.task_id].push(a.profiles);
      });

      const built: SiteTask[] = taskRows.map((t: any) => ({
        ...t,
        branch_name:  branchMap[t.branch_id]?.name  ?? null,
        branch_color: branchMap[t.branch_id]?.color ?? COLORS.primary,
        assignees:    assigneeMap[t.id] ?? [],
        leaderName:   t.site_leader_id ? (leaderMap[t.site_leader_id] ?? null) : null,
      }));

      setSites(built);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { loadSites(); }, [loadSites]);

  const filtered = sites.filter((s) => {
    if (filter === "active") return ["todo", "in_progress", "validating"].includes(s.status);
    if (filter === "done")   return ["done", "archived"].includes(s.status);
    return true;
  });

  return (
    <SafeAreaView style={styles.root}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>📍 Site List</Text>
        <Text style={styles.headerSub}>{sites.length} site visit task{sites.length !== 1 ? "s" : ""} across all branches</Text>
      </View>

      {/* Filter chips */}
      <View style={styles.filterRow}>
        {(["all", "active", "done"] as const).map((f) => (
          <TouchableOpacity
            key={f}
            style={[styles.filterChip, filter === f && styles.filterChipActive]}
            onPress={() => setFilter(f)}
          >
            <Text style={[styles.filterChipText, filter === f && styles.filterChipTextActive]}>
              {f === "all" ? "All" : f === "active" ? "Active" : "Completed"}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <ActivityIndicator color={COLORS.primary} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(s) => s.id}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Text style={styles.emptyIcon}>🗺</Text>
              <Text style={styles.emptyText}>No site visit tasks found.</Text>
            </View>
          }
          renderItem={({ item: site }) => {
            const sc = STATUS_COLOR[site.status] ?? "#6b7280";
            return (
              <TouchableOpacity
                style={[styles.siteCard, { borderLeftColor: site.branch_color ?? COLORS.primary }]}
                onPress={() => setSelected(site)}
                activeOpacity={0.75}
              >
                {/* Branch badge */}
                {site.branch_name && (
                  <View style={[styles.branchBadge, { backgroundColor: (site.branch_color ?? COLORS.primary) + "22" }]}>
                    <View style={[styles.branchDot, { backgroundColor: site.branch_color ?? COLORS.primary }]} />
                    <Text style={[styles.branchBadgeText, { color: site.branch_color ?? COLORS.primary }]}>
                      {site.branch_name}
                    </Text>
                  </View>
                )}

                <Text style={styles.siteName}>{site.site_name}</Text>
                <Text style={styles.taskTitle}>{site.title}</Text>

                {site.site_location && (
                  <Text style={styles.siteAddress} numberOfLines={1}>
                    📍 {site.site_location.address}
                  </Text>
                )}

                <View style={styles.siteCardBottom}>
                  {site.leaderName && (
                    <Text style={styles.leaderText}>👤 {site.leaderName}</Text>
                  )}
                  <View style={{ flex: 1 }} />
                  <View style={[styles.statusPill, { backgroundColor: sc + "22", borderColor: sc + "55" }]}>
                    <Text style={[styles.statusPillText, { color: sc }]}>
                      {site.status.replace("_", " ")}
                    </Text>
                  </View>
                  {site.due_date && (
                    <Text style={styles.dueText}>📅 {fmt(site.due_date)}</Text>
                  )}
                </View>
              </TouchableOpacity>
            );
          }}
        />
      )}

      {/* Site Detail Modal */}
      {selected && (
        <Modal visible animationType="slide" transparent>
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle} numberOfLines={2}>{selected.site_name}</Text>
                <TouchableOpacity onPress={() => setSelected(null)} style={styles.closeBtn}>
                  <Text style={styles.closeBtnText}>✕</Text>
                </TouchableOpacity>
              </View>

              <ScrollView contentContainerStyle={styles.modalContent} showsVerticalScrollIndicator={false}>
                {/* Status */}
                <View style={styles.modalRow}>
                  <Text style={styles.modalLabel}>STATUS</Text>
                  <View style={[styles.statusPill, { backgroundColor: (STATUS_COLOR[selected.status] ?? "#6b7280") + "22", borderColor: (STATUS_COLOR[selected.status] ?? "#6b7280") + "55" }]}>
                    <Text style={[styles.statusPillText, { color: STATUS_COLOR[selected.status] ?? "#6b7280" }]}>
                      {selected.status.replace("_", " ")}
                    </Text>
                  </View>
                </View>

                {/* Task */}
                <View style={styles.infoBlock}>
                  <Text style={styles.infoBlockLabel}>TASK</Text>
                  <Text style={styles.infoBlockValue}>{selected.title}</Text>
                </View>

                {/* Branch */}
                {selected.branch_name && (
                  <View style={styles.infoBlock}>
                    <Text style={styles.infoBlockLabel}>BRANCH</Text>
                    <Text style={styles.infoBlockValue}>{selected.branch_name}</Text>
                  </View>
                )}

                {/* Priority */}
                <View style={styles.infoBlock}>
                  <Text style={styles.infoBlockLabel}>PRIORITY</Text>
                  <Text style={styles.infoBlockValue} style={{ textTransform: "capitalize" }}>{selected.priority}</Text>
                </View>

                {/* Due date */}
                {selected.due_date && (
                  <View style={styles.infoBlock}>
                    <Text style={styles.infoBlockLabel}>DUE DATE</Text>
                    <Text style={styles.infoBlockValue}>{fmt(selected.due_date)}</Text>
                  </View>
                )}

                {/* Site Leader */}
                <View style={styles.infoBlock}>
                  <Text style={styles.infoBlockLabel}>SITE LEADER</Text>
                  <Text style={styles.infoBlockValue}>{selected.leaderName ?? "Not assigned"}</Text>
                </View>

                {/* Assignees */}
                <View style={styles.infoBlock}>
                  <Text style={styles.infoBlockLabel}>ASSIGNED STAFF ({selected.assignees.length})</Text>
                  <View style={styles.assigneeList}>
                    {selected.assignees.map((a) => (
                      <View key={a.id} style={styles.assigneeChip}>
                        <View style={styles.assigneeAvatar}>
                          <Text style={styles.assigneeAvatarText}>
                            {(a.full_name ?? a.email ?? "?")[0].toUpperCase()}
                          </Text>
                        </View>
                        <Text style={styles.assigneeName}>{a.full_name ?? a.email}</Text>
                      </View>
                    ))}
                  </View>
                </View>

                {/* Location */}
                {selected.site_location && (
                  <View style={styles.infoBlock}>
                    <Text style={styles.infoBlockLabel}>SITE LOCATION</Text>
                    <Text style={styles.locationAddress}>{selected.site_location.address}</Text>
                    <Text style={styles.locationCoords}>
                      {selected.site_location.lat.toFixed(6)}, {selected.site_location.lng.toFixed(6)}
                    </Text>
                    <TouchableOpacity
                      style={styles.mapLinkBtn}
                      onPress={() => Linking.openURL(`https://www.google.com/maps?q=${selected.site_location!.lat},${selected.site_location!.lng}`)}
                    >
                      <Text style={styles.mapLinkBtnText}>🗺 Open in Google Maps</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: { paddingHorizontal: SPACING.lg, paddingTop: SPACING.lg, paddingBottom: SPACING.sm },
  headerTitle: { fontSize: FONT.sizes.xl, fontWeight: FONT.weights.bold, color: COLORS.text },
  headerSub: { fontSize: FONT.sizes.xs, color: COLORS.textMuted, marginTop: 2 },
  filterRow: { flexDirection: "row", gap: SPACING.sm, paddingHorizontal: SPACING.lg, marginBottom: SPACING.sm },
  filterChip: {
    paddingHorizontal: 14, paddingVertical: 7, borderRadius: RADIUS.full,
    backgroundColor: COLORS.bgCard, borderWidth: 1, borderColor: COLORS.border,
  },
  filterChipActive: { backgroundColor: COLORS.primaryGlow, borderColor: COLORS.primary },
  filterChipText: { fontSize: FONT.sizes.xs, color: COLORS.textMuted, fontWeight: FONT.weights.medium },
  filterChipTextActive: { color: COLORS.primary, fontWeight: FONT.weights.bold },
  listContent: { padding: SPACING.lg, gap: SPACING.sm, paddingBottom: 80 },
  emptyBox: { padding: SPACING.xxl, alignItems: "center", gap: SPACING.sm },
  emptyIcon: { fontSize: 40 },
  emptyText: { color: COLORS.textMuted, fontSize: FONT.sizes.sm },
  siteCard: {
    backgroundColor: COLORS.bgCard, borderRadius: RADIUS.lg,
    padding: SPACING.md, borderWidth: 1, borderColor: COLORS.border, borderLeftWidth: 4,
  },
  branchBadge: {
    flexDirection: "row", alignItems: "center", gap: 4,
    alignSelf: "flex-start", borderRadius: RADIUS.full,
    paddingHorizontal: 8, paddingVertical: 3, marginBottom: SPACING.sm,
  },
  branchDot: { width: 6, height: 6, borderRadius: 3 },
  branchBadgeText: { fontSize: 9, fontWeight: FONT.weights.bold, letterSpacing: 0.5 },
  siteName: { fontSize: FONT.sizes.lg, fontWeight: FONT.weights.bold, color: COLORS.text, marginBottom: 2 },
  taskTitle: { fontSize: FONT.sizes.sm, color: COLORS.textMuted, marginBottom: 4 },
  siteAddress: { fontSize: FONT.sizes.xs, color: COLORS.textDim, marginBottom: SPACING.sm },
  siteCardBottom: { flexDirection: "row", alignItems: "center", gap: SPACING.sm, flexWrap: "wrap" },
  leaderText: { fontSize: FONT.sizes.xs, color: COLORS.textMuted },
  statusPill: { borderRadius: RADIUS.full, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1 },
  statusPillText: { fontSize: 9, fontWeight: FONT.weights.bold, textTransform: "uppercase", letterSpacing: 0.5 },
  dueText: { fontSize: FONT.sizes.xs, color: COLORS.textDim },

  // Modal
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.7)", justifyContent: "flex-end" },
  modalCard: {
    backgroundColor: COLORS.bgCard, borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl,
    maxHeight: "88%", borderTopWidth: 1, borderColor: COLORS.border,
  },
  modalHeader: {
    flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between",
    padding: SPACING.lg, borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  modalTitle: { fontSize: FONT.sizes.xl, fontWeight: FONT.weights.bold, color: COLORS.text, flex: 1, marginRight: SPACING.md },
  closeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: COLORS.bgInput, alignItems: "center", justifyContent: "center" },
  closeBtnText: { color: COLORS.textMuted, fontSize: 14, fontWeight: FONT.weights.bold },
  modalContent: { padding: SPACING.lg, paddingBottom: SPACING.xxl },
  modalRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: SPACING.md },
  modalLabel: { fontSize: FONT.sizes.xs, fontWeight: FONT.weights.bold, color: COLORS.textMuted, letterSpacing: 1.5 },
  infoBlock: { marginBottom: SPACING.md, backgroundColor: COLORS.bgInput, borderRadius: RADIUS.md, padding: SPACING.md },
  infoBlockLabel: { fontSize: FONT.sizes.xs, fontWeight: FONT.weights.bold, color: COLORS.textMuted, letterSpacing: 1.5, marginBottom: 4 },
  infoBlockValue: { fontSize: FONT.sizes.md, fontWeight: FONT.weights.medium, color: COLORS.text },
  assigneeList: { gap: SPACING.sm, marginTop: 4 },
  assigneeChip: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  assigneeAvatar: {
    width: 28, height: 28, borderRadius: 14, backgroundColor: COLORS.primaryGlow,
    borderWidth: 1, borderColor: COLORS.primary + "44", alignItems: "center", justifyContent: "center",
  },
  assigneeAvatarText: { fontSize: 10, fontWeight: FONT.weights.bold, color: COLORS.primary },
  assigneeName: { fontSize: FONT.sizes.sm, color: COLORS.text },
  locationAddress: { fontSize: FONT.sizes.sm, color: COLORS.text, lineHeight: 20, marginBottom: 4 },
  locationCoords: { fontSize: 10, color: COLORS.textDim, marginBottom: SPACING.sm },
  mapLinkBtn: {
    backgroundColor: COLORS.staff + "22", borderRadius: RADIUS.sm, paddingVertical: 8,
    paddingHorizontal: 12, alignSelf: "flex-start", borderWidth: 1, borderColor: COLORS.staff + "44",
  },
  mapLinkBtnText: { fontSize: FONT.sizes.xs, color: COLORS.staff, fontWeight: FONT.weights.semibold },
});
