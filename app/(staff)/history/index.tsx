import {
  View, Text, StyleSheet, SafeAreaView,
  FlatList, TouchableOpacity, ActivityIndicator,
} from "react-native";
import { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/lib/supabase";
import { COLORS, FONT, RADIUS, SPACING } from "@/constants/theme";

interface HistoryTask {
  id: string;
  title: string;
  status: string;
  site_name: string | null;
  created_at: string;
  updated_at: string;
  history: { action: string; from_status: string | null; to_status: string | null; note: string | null; created_at: string; by: string }[];
}

const STATUS_COLOR: Record<string, string> = {
  todo: "#6b7280", in_progress: "#60a5fa",
  validating: "#fbbf24", done: "#4ade80", archived: "#c084fc",
};
const fmt = (dt: string) => new Date(dt).toLocaleString("en-PH", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default function StaffHistory() {
  const { profile } = useAuth();
  const [tasks, setTasks] = useState<HistoryTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    if (!profile?.id) return;
    setLoading(true);
    try {
      const { data: asgRows } = await supabase.from("kanban_task_assignees").select("task_id").eq("user_id", profile.id);
      const taskIds = (asgRows || []).map((r: any) => r.task_id);
      if (!taskIds.length) { setTasks([]); setLoading(false); return; }

      const { data: taskRows } = await supabase
        .from("kanban_tasks")
        .select("id,title,status,site_name,created_at,updated_at")
        .in("id", taskIds)
        .order("updated_at", { ascending: false });

      const ids = (taskRows || []).map((t: any) => t.id);
      const [{ data: histRows }, { data: profileRows }] = await Promise.all([
        supabase.from("kanban_task_history").select("*").in("task_id", ids).order("created_at"),
        supabase.from("profiles").select("id,full_name,email"),
      ]);

      const profMap: Record<string, string> = {};
      (profileRows || []).forEach((p: any) => { profMap[p.id] = p.full_name ?? p.email; });

      const built: HistoryTask[] = (taskRows || []).map((t: any) => ({
        ...t,
        history: (histRows || [])
          .filter((h: any) => h.task_id === t.id)
          .map((h: any) => ({ ...h, by: profMap[h.user_id] ?? "?" })),
      }));

      setTasks(built);
    } finally { setLoading(false); }
  }, [profile?.id]);

  useEffect(() => { load(); }, [load]);

  const toggle = (id: string) => setExpanded(e => ({ ...e, [id]: !e[id] }));

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>📋 Task History</Text>
        <Text style={styles.headerSub}>Timeline of tasks assigned to you</Text>
      </View>
      {loading
        ? <ActivityIndicator color={COLORS.primary} style={{ marginTop: 40 }} />
        : <FlatList
            data={tasks}
            keyExtractor={t => t.id}
            contentContainerStyle={styles.listContent}
            ListEmptyComponent={<View style={styles.emptyBox}><Text style={styles.emptyText}>No task history yet.</Text></View>}
            renderItem={({ item: task }) => {
              const isOpen = !!expanded[task.id];
              const sc = STATUS_COLOR[task.status] ?? "#6b7280";
              return (
                <View style={styles.taskCard}>
                  <TouchableOpacity style={styles.taskHeader} onPress={() => toggle(task.id)}>
                    <View style={[styles.statusDot, { backgroundColor: sc }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.taskTitle}>{task.title}</Text>
                      {task.site_name && <Text style={styles.taskSite}>📍 {task.site_name}</Text>}
                      <Text style={styles.taskMeta}>{fmt(task.updated_at)}</Text>
                    </View>
                    <View style={[styles.statusPill, { borderColor: sc + "55", backgroundColor: sc + "22" }]}>
                      <Text style={[styles.statusPillText, { color: sc }]}>{task.status.replace("_", " ")}</Text>
                    </View>
                    <Text style={styles.chevron}>{isOpen ? "▲" : "▼"}</Text>
                  </TouchableOpacity>

                  {isOpen && (
                    <View style={styles.timeline}>
                      {task.history.length === 0
                        ? <Text style={styles.noHist}>No timeline events yet.</Text>
                        : task.history.map((h, i) => {
                          const col = STATUS_COLOR[h.to_status ?? "todo"] ?? COLORS.textMuted;
                          return (
                            <View key={h.created_at + i} style={styles.timelineRow}>
                              {i < task.history.length - 1 && <View style={styles.timelineLine} />}
                              <View style={[styles.timelineDot, { borderColor: col }]} />
                              <View style={styles.timelineContent}>
                                <Text style={[styles.timelineAction, { color: col }]}>
                                  {h.action === "created" ? "Created"
                                    : h.action === "moved" ? `→ ${h.to_status?.replace("_", " ")}`
                                    : h.action === "commented" ? "Commented"
                                    : h.action}
                                </Text>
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
      }
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: { paddingHorizontal: SPACING.lg, paddingTop: SPACING.lg, paddingBottom: SPACING.sm },
  headerTitle: { fontSize: FONT.sizes.xl, fontWeight: FONT.weights.bold, color: COLORS.text },
  headerSub: { fontSize: FONT.sizes.xs, color: COLORS.textMuted, marginTop: 2 },
  listContent: { padding: SPACING.lg, gap: SPACING.sm, paddingBottom: 80 },
  emptyBox: { padding: SPACING.xl, alignItems: "center" },
  emptyText: { color: COLORS.textMuted },
  taskCard: { backgroundColor: COLORS.bgCard, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.border, overflow: "hidden" },
  taskHeader: { flexDirection: "row", alignItems: "center", gap: SPACING.sm, padding: SPACING.md },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  taskTitle: { fontSize: FONT.sizes.md, fontWeight: FONT.weights.semibold, color: COLORS.text },
  taskSite: { fontSize: FONT.sizes.xs, color: COLORS.textMuted, marginTop: 1 },
  taskMeta: { fontSize: 10, color: COLORS.textDim, marginTop: 1 },
  statusPill: { borderRadius: RADIUS.full, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1 },
  statusPillText: { fontSize: 9, fontWeight: FONT.weights.bold, textTransform: "uppercase" },
  chevron: { fontSize: 10, color: COLORS.textDim },
  timeline: { paddingHorizontal: SPACING.lg, paddingBottom: SPACING.md, paddingTop: 0 },
  noHist: { fontSize: FONT.sizes.xs, color: COLORS.textDim, fontStyle: "italic" },
  timelineRow: { flexDirection: "row", gap: SPACING.sm, position: "relative", paddingBottom: SPACING.sm },
  timelineLine: { position: "absolute", left: 8, top: 18, bottom: 0, width: 1, backgroundColor: COLORS.border },
  timelineDot: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, backgroundColor: COLORS.bg, marginTop: 2, zIndex: 1 },
  timelineContent: { flex: 1 },
  timelineAction: { fontSize: FONT.sizes.sm, fontWeight: FONT.weights.semibold },
  timelineMeta: { fontSize: 10, color: COLORS.textDim, marginTop: 1 },
  timelineNote: { fontSize: 10, color: COLORS.textMuted, fontStyle: "italic", marginTop: 1 },
});
