import {
  View, Text, StyleSheet, SafeAreaView, FlatList,
  TouchableOpacity, ActivityIndicator,
} from "react-native";
import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/lib/supabase";
import { COLORS, FONT, RADIUS, SPACING } from "@/constants/theme";

const PAGE_SIZE = 7;

interface HistoryTask {
  id: string;
  title: string;
  status: string;
  site_name: string | null;
  branch_name: string | null;
  branch_color: string | null;
  created_at: string;
  updated_at: string;
  assigneeNames: string[];
  history: {
    id: string;
    action: string;
    from_status: string | null;
    to_status: string | null;
    note: string | null;
    created_at: string;
    by: string;
  }[];
}

const STATUS_COLOR: Record<string, string> = {
  todo: "#6b7280", in_progress: "#60a5fa",
  validating: "#fbbf24", done: "#4ade80", archived: "#c084fc",
};

const fmt = (dt: string) =>
  new Date(dt).toLocaleString("en-PH", {
    month: "short", day: "numeric", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });

export default function AdminHistory() {
  const [tasks, setTasks]       = useState<HistoryTask[]>([]);
  const [loading, setLoading]   = useState(true);
  const [page, setPage]         = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const loadPage = useCallback(async (pg: number) => {
    setLoading(true);
    setExpanded({});
    try {
      // Count total
      const { count } = await supabase
        .from("kanban_tasks")
        .select("*", { count: "exact", head: true });
      setTotalPages(Math.ceil((count ?? 0) / PAGE_SIZE));

      const from = (pg - 1) * PAGE_SIZE;
      const { data: taskRows } = await supabase
        .from("kanban_tasks")
        .select("id,title,status,site_name,branch_id,created_at,updated_at")
        .order("updated_at", { ascending: false })
        .range(from, from + PAGE_SIZE - 1);

      if (!taskRows?.length) { setTasks([]); setLoading(false); return; }

      const taskIds   = taskRows.map((t: any) => t.id);
      const branchIds = [...new Set(taskRows.map((t: any) => t.branch_id).filter(Boolean))];

      const [{ data: histRows }, { data: assigneeRows }, { data: branchRows }, { data: profRows }] =
        await Promise.all([
          supabase.from("kanban_task_history").select("*").in("task_id", taskIds).order("created_at"),
          supabase.from("kanban_task_assignees").select("task_id,user_id,profiles(id,full_name,email)").in("task_id", taskIds),
          branchIds.length ? supabase.from("kanban_branches").select("id,name,color").in("id", branchIds) : Promise.resolve({ data: [] }),
          supabase.from("profiles").select("id,full_name,email"),
        ]);

      const branchMap: Record<string, { name: string; color: string }> = {};
      (branchRows || []).forEach((b: any) => { branchMap[b.id] = { name: b.name, color: b.color }; });

      const profMap: Record<string, string> = {};
      (profRows || []).forEach((p: any) => { profMap[p.id] = p.full_name ?? p.email; });

      const assigneeMap: Record<string, string[]> = {};
      (assigneeRows || []).forEach((a: any) => {
        if (!assigneeMap[a.task_id]) assigneeMap[a.task_id] = [];
        const name = a.profiles?.full_name ?? a.profiles?.email ?? "?";
        assigneeMap[a.task_id].push(name);
      });

      const built: HistoryTask[] = taskRows.map((t: any) => ({
        ...t,
        branch_name:   branchMap[t.branch_id]?.name  ?? null,
        branch_color:  branchMap[t.branch_id]?.color ?? null,
        assigneeNames: assigneeMap[t.id] ?? [],
        history: (histRows || [])
          .filter((h: any) => h.task_id === t.id)
          .map((h: any) => ({ ...h, by: profMap[h.user_id] ?? "?" })),
      }));

      setTasks(built);
      setPage(pg);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { loadPage(1); }, [loadPage]);

  const toggle = (id: string) => setExpanded(e => ({ ...e, [id]: !e[id] }));

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>📋 Task History</Text>
        <Text style={styles.headerSub}>All tasks — page {page} of {totalPages}</Text>
      </View>

      {loading ? (
        <ActivityIndicator color={COLORS.primary} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={tasks}
          keyExtractor={t => t.id}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <View style={styles.emptyBox}><Text style={styles.emptyText}>No history found.</Text></View>
          }
          ListFooterComponent={
            <View style={styles.pagination}>
              <TouchableOpacity
                style={[styles.pageBtn, page <= 1 && styles.pageBtnDisabled]}
                onPress={() => loadPage(page - 1)}
                disabled={page <= 1}
              >
                <Text style={[styles.pageBtnText, page <= 1 && styles.pageBtnTextDisabled]}>‹ Prev</Text>
              </TouchableOpacity>

              <View style={styles.pageIndicator}>
                {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
                  const pn = Math.max(1, page - 2) + i;
                  if (pn > totalPages) return null;
                  return (
                    <TouchableOpacity
                      key={pn}
                      style={[styles.pageNumBtn, page === pn && styles.pageNumBtnActive]}
                      onPress={() => loadPage(pn)}
                    >
                      <Text style={[styles.pageNumText, page === pn && styles.pageNumTextActive]}>
                        {pn}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                style={[styles.pageBtn, page >= totalPages && styles.pageBtnDisabled]}
                onPress={() => loadPage(page + 1)}
                disabled={page >= totalPages}
              >
                <Text style={[styles.pageBtnText, page >= totalPages && styles.pageBtnTextDisabled]}>Next ›</Text>
              </TouchableOpacity>
            </View>
          }
          renderItem={({ item: task }) => {
            const isOpen = !!expanded[task.id];
            const sc = STATUS_COLOR[task.status] ?? "#6b7280";
            return (
              <View style={styles.taskCard}>
                <TouchableOpacity style={styles.taskHeader} onPress={() => toggle(task.id)}>
                  <View style={[styles.statusDot, { backgroundColor: sc }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.taskTitle}>{task.title}</Text>
                    <View style={styles.taskMeta}>
                      {task.branch_name && (
                        <View style={[styles.branchDot, { backgroundColor: task.branch_color ?? COLORS.primary }]} />
                      )}
                      {task.branch_name && <Text style={styles.taskMetaText}>{task.branch_name}</Text>}
                      {task.site_name && <Text style={styles.taskMetaText}>· 📍 {task.site_name}</Text>}
                    </View>
                    {task.assigneeNames.length > 0 && (
                      <Text style={styles.assigneeText} numberOfLines={1}>
                        👥 {task.assigneeNames.join(", ")}
                      </Text>
                    )}
                  </View>
                  <View style={{ alignItems: "flex-end", gap: 4 }}>
                    <View style={[styles.statusPill, { backgroundColor: sc + "22", borderColor: sc + "55" }]}>
                      <Text style={[styles.statusPillText, { color: sc }]}>{task.status.replace("_", " ")}</Text>
                    </View>
                    <Text style={styles.chevron}>{isOpen ? "▲" : "▼"}</Text>
                  </View>
                </TouchableOpacity>

                {isOpen && (
                  <View style={styles.timeline}>
                    <Text style={styles.timelineLabel}>TIMELINE ({task.history.length} events)</Text>
                    {task.history.length === 0
                      ? <Text style={styles.noHist}>No timeline events yet.</Text>
                      : task.history.map((h, i) => {
                          const col = STATUS_COLOR[h.to_status ?? h.action] ?? COLORS.textMuted;
                          const label =
                            h.action === "created"   ? "Created"
                            : h.action === "archived"  ? "Confirmed & Archived"
                            : h.action === "commented" ? "Commented"
                            : h.action === "moved"     ? `Moved → ${h.to_status?.replace("_", " ")}`
                            : h.action;
                          return (
                            <View key={h.id || i} style={styles.timelineRow}>
                              {i < task.history.length - 1 && <View style={styles.timelineLine} />}
                              <View style={[styles.timelineDot, { borderColor: col }]} />
                              <View style={styles.timelineContent}>
                                <Text style={[styles.timelineAction, { color: col }]}>{label}</Text>
                                <Text style={styles.timelineMeta}>by {h.by} · {fmt(h.created_at)}</Text>
                                {h.note && <Text style={styles.timelineNote}>{h.note}</Text>}
                              </View>
                            </View>
                          );
                        })
                    }
                  </View>
                )}
              </View>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: { paddingHorizontal: SPACING.lg, paddingTop: SPACING.lg, paddingBottom: SPACING.sm },
  headerTitle: { fontSize: FONT.sizes.xl, fontWeight: FONT.weights.bold, color: COLORS.text },
  headerSub: { fontSize: FONT.sizes.xs, color: COLORS.textMuted, marginTop: 2 },
  listContent: { padding: SPACING.lg, gap: SPACING.sm, paddingBottom: 20 },
  emptyBox: { padding: SPACING.xl, alignItems: "center" },
  emptyText: { color: COLORS.textMuted },

  // Task cards
  taskCard: { backgroundColor: COLORS.bgCard, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.border, overflow: "hidden" },
  taskHeader: { flexDirection: "row", alignItems: "flex-start", gap: SPACING.sm, padding: SPACING.md },
  statusDot: { width: 10, height: 10, borderRadius: 5, marginTop: 4 },
  taskTitle: { fontSize: FONT.sizes.md, fontWeight: FONT.weights.semibold, color: COLORS.text, marginBottom: 2 },
  taskMeta: { flexDirection: "row", alignItems: "center", gap: 4, marginBottom: 2 },
  branchDot: { width: 6, height: 6, borderRadius: 3 },
  taskMetaText: { fontSize: FONT.sizes.xs, color: COLORS.textMuted },
  assigneeText: { fontSize: FONT.sizes.xs, color: COLORS.textDim },
  statusPill: { borderRadius: RADIUS.full, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1 },
  statusPillText: { fontSize: 9, fontWeight: FONT.weights.bold, textTransform: "uppercase", letterSpacing: 0.5 },
  chevron: { fontSize: 10, color: COLORS.textDim, marginTop: 2 },

  // Timeline
  timeline: { paddingHorizontal: SPACING.lg, paddingBottom: SPACING.md, paddingTop: 4 },
  timelineLabel: { fontSize: FONT.sizes.xs, fontWeight: FONT.weights.bold, color: COLORS.textMuted, letterSpacing: 1.5, marginBottom: SPACING.sm },
  noHist: { fontSize: FONT.sizes.xs, color: COLORS.textDim, fontStyle: "italic" },
  timelineRow: { flexDirection: "row", gap: SPACING.sm, position: "relative", paddingBottom: SPACING.sm },
  timelineLine: { position: "absolute", left: 8, top: 18, bottom: 0, width: 1, backgroundColor: COLORS.border },
  timelineDot: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, backgroundColor: COLORS.bg, marginTop: 2, zIndex: 1 },
  timelineContent: { flex: 1 },
  timelineAction: { fontSize: FONT.sizes.sm, fontWeight: FONT.weights.semibold },
  timelineMeta: { fontSize: 10, color: COLORS.textDim, marginTop: 1 },
  timelineNote: { fontSize: 10, color: COLORS.textMuted, fontStyle: "italic", marginTop: 1 },

  // Pagination
  pagination: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingVertical: SPACING.lg, paddingHorizontal: SPACING.md,
  },
  pageBtn: {
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    backgroundColor: COLORS.bgCard, borderRadius: RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border,
  },
  pageBtnDisabled: { opacity: 0.3 },
  pageBtnText: { fontSize: FONT.sizes.sm, fontWeight: FONT.weights.semibold, color: COLORS.primary },
  pageBtnTextDisabled: { color: COLORS.textDim },
  pageIndicator: { flexDirection: "row", gap: SPACING.xs },
  pageNumBtn: {
    width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center",
    backgroundColor: COLORS.bgCard, borderWidth: 1, borderColor: COLORS.border,
  },
  pageNumBtnActive: { backgroundColor: COLORS.primaryGlow, borderColor: COLORS.primary },
  pageNumText: { fontSize: FONT.sizes.sm, color: COLORS.textMuted, fontWeight: FONT.weights.medium },
  pageNumTextActive: { color: COLORS.primary, fontWeight: FONT.weights.bold },
});
