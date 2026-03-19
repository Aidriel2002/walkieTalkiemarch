import {
  View, Text, StyleSheet, ScrollView, SafeAreaView,
  TouchableOpacity, Modal, ActivityIndicator, Alert,
  Linking, StatusBar, BackHandler, Dimensions,
} from "react-native";
import { useState, useEffect, useCallback, useRef } from "react";
import { useKeepAwake } from "expo-keep-awake";
import { useAuth } from "@/hooks/use-auth";
import { useTaskLock, LockedTask } from "@/hooks/use-task-lock";
import { supabase } from "@/lib/supabase";
import { COLORS, FONT, RADIUS, SPACING } from "@/constants/theme";

const { width: SW } = Dimensions.get("window");

interface TaskItem {
  id: string;
  title: string;
  site_name: string | null;
  site_location: { lat: number; lng: number; address: string } | null;
  status: string;
  priority: string;
  due_date: string | null;
  branch_id: string | null;
  assignees: { id: string; full_name: string | null; email: string }[];
  myConfirmed: boolean;
  allConfirmed: boolean;
  confirmCount: number;
  totalAssignees: number;
}

interface TaskStats {
  todo: number;
  in_progress: number;
  validating: number;
  done: number;
}

export default function StaffHome() {
  const { profile } = useAuth();
  const { lockedTask, lockTask, unlockTask, isOnline } = useTaskLock();

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [stats, setStats] = useState<TaskStats>({ todo: 0, in_progress: 0, validating: 0, done: 0 });
  const [loading, setLoading] = useState(true);
  const [startingTask, setStartingTask] = useState<string | null>(null);
  const [completingTask, setCompletingTask] = useState<string | null>(null);

  // Keep screen awake while locked
  useKeepAwake();

  // Block back button while locked
  useEffect(() => {
    if (!lockedTask) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      Alert.alert("Task Active", "You cannot leave while a task is active. Complete the task first.");
      return true;
    });
    return () => sub.remove();
  }, [lockedTask]);

  const loadTasks = useCallback(async () => {
    if (!profile?.id) return;
    setLoading(true);
    try {
      // Get task IDs assigned to this user
      const { data: asgRows } = await supabase
        .from("kanban_task_assignees")
        .select("task_id")
        .eq("user_id", profile.id);
      const taskIds = (asgRows || []).map((r: any) => r.task_id);
      if (!taskIds.length) { setTasks([]); setLoading(false); return; }

      // Fetch tasks with site info
      const { data: taskRows } = await supabase
        .from("kanban_tasks")
        .select("id,title,site_name,site_location,status,priority,due_date,branch_id")
        .in("id", taskIds)
        .not("status", "eq", "archived")
        .order("created_at", { ascending: false });

      if (!taskRows?.length) { setTasks([]); setLoading(false); return; }

      // Fetch all assignees + confirmations for these tasks
      const ids = taskRows.map((t: any) => t.id);
      const [{ data: assigneeRows }, { data: confRows }] = await Promise.all([
        supabase.from("kanban_task_assignees").select("task_id,user_id,profiles(id,full_name,email)").in("task_id", ids),
        supabase.from("task_start_confirmations").select("task_id,user_id,confirmed").in("task_id", ids),
      ]);

      const built: TaskItem[] = taskRows.map((t: any) => {
        const assignees = (assigneeRows || [])
          .filter((a: any) => a.task_id === t.id)
          .map((a: any) => a.profiles);
        const confs = (confRows || []).filter((c: any) => c.task_id === t.id);
        const myConf = confs.find((c: any) => c.user_id === profile.id);
        const confirmedCount = confs.filter((c: any) => c.confirmed).length;
        return {
          ...t,
          assignees,
          myConfirmed: myConf?.confirmed ?? false,
          allConfirmed: confirmedCount >= assignees.length && assignees.length > 0,
          confirmCount: confirmedCount,
          totalAssignees: assignees.length,
        };
      });

      setTasks(built);
      setStats({
        todo:        built.filter(t => t.status === "todo").length,
        in_progress: built.filter(t => t.status === "in_progress").length,
        validating:  built.filter(t => t.status === "validating").length,
        done:        built.filter(t => t.status === "done").length,
      });
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [profile?.id]);

  useEffect(() => { loadTasks(); }, [loadTasks]);

  // Realtime: task updates
  useEffect(() => {
    const ch = supabase.channel("staff-tasks-rt")
      .on("postgres_changes", { event: "*", schema: "public", table: "kanban_tasks" }, loadTasks)
      .on("postgres_changes", { event: "*", schema: "public", table: "task_start_confirmations" }, loadTasks)
      .subscribe();
    return () => supabase.removeChannel(ch);
  }, [loadTasks]);

  const handleStartTask = async (task: TaskItem) => {
    if (!profile?.id) return;
    setStartingTask(task.id);
    try {
      // Upsert my confirmation
      await supabase.from("task_start_confirmations").upsert(
        { task_id: task.id, user_id: profile.id, confirmed: true, confirmed_at: new Date().toISOString() },
        { onConflict: "task_id,user_id" }
      );

      // Check if ALL assignees confirmed — if so, move task to in_progress
      const { data: confs } = await supabase
        .from("task_start_confirmations")
        .select("confirmed")
        .eq("task_id", task.id);
      const confirmedAll = (confs || []).every((c: any) => c.confirmed) && (confs?.length ?? 0) >= task.totalAssignees;

      if (confirmedAll) {
        await supabase.from("kanban_tasks").update({ status: "in_progress" }).eq("id", task.id);
        await supabase.from("kanban_task_history").insert({
          task_id: task.id, user_id: profile.id,
          action: "moved", from_status: "todo", to_status: "in_progress",
          note: "All assignees confirmed start",
        });
      }

      // Lock the screen for this task
      await lockTask({
        taskId: task.id,
        taskTitle: task.title,
        siteName: task.site_name,
        siteLocation: task.site_location,
        startedAt: new Date().toISOString(),
      });

      await loadTasks();
    } catch (e: any) {
      Alert.alert("Error", e.message);
    } finally {
      setStartingTask(null);
    }
  };

  const handleArrivedAtSite = async () => {
    if (!lockedTask || !profile?.id) return;
    await supabase.from("kanban_tasks").update({ status: "validating" }).eq("id", lockedTask.taskId);
    await supabase.from("kanban_task_history").insert({
      task_id: lockedTask.taskId, user_id: profile.id,
      action: "moved", from_status: "in_progress", to_status: "validating",
      note: "Staff arrived at site",
    });
    await loadTasks();
  };

  const handleCompleteTask = async () => {
    if (!lockedTask || !profile?.id) return;
    setCompletingTask(lockedTask.taskId);
    try {
      await supabase.from("kanban_tasks").update({ status: "done" }).eq("id", lockedTask.taskId);
      await supabase.from("kanban_task_history").insert({
        task_id: lockedTask.taskId, user_id: profile.id,
        action: "moved", from_status: "validating", to_status: "done",
        note: "Staff confirmed completion",
      });
      await unlockTask();
      await loadTasks();
    } finally {
      setCompletingTask(null);
    }
  };

  const openSiteMap = (loc: { lat: number; lng: number }) => {
    Linking.openURL(`https://www.google.com/maps?q=${loc.lat},${loc.lng}`);
  };

  const statTotal = stats.todo + stats.in_progress + stats.validating + stats.done || 1;
  const barW = (SW - SPACING.lg * 2 - SPACING.sm * 3) / 4;

  // ── Locked screen ────────────────────────────────────────────────────────
  if (lockedTask) {
    const currentTask = tasks.find(t => t.taskId === lockedTask.taskId) as any;
    const taskStatus = currentTask?.status ?? "in_progress";
    return (
      <View style={styles.lockRoot}>
        <StatusBar hidden />
        {/* Offline banner */}
        {!isOnline && (
          <View style={styles.offlineBanner}>
            <Text style={styles.offlineBannerText}>⚠️ OFFLINE — Task lock remains active</Text>
          </View>
        )}
        <View style={styles.lockCard}>
          <Text style={styles.lockEmoji}>🔒</Text>
          <Text style={styles.lockTitle}>Task In Progress</Text>
          <Text style={styles.lockTaskName}>{lockedTask.taskTitle}</Text>
          {lockedTask.siteName && <Text style={styles.lockSite}>📍 {lockedTask.siteName}</Text>}
          {lockedTask.siteLocation && (
            <TouchableOpacity onPress={() => openSiteMap(lockedTask.siteLocation!)} style={styles.lockMapBtn}>
              <Text style={styles.lockMapBtnText}>🗺 View Site Location</Text>
            </TouchableOpacity>
          )}
          <View style={styles.lockStatusRow}>
            {["in_progress","validating","done"].map((s, i) => (
              <View key={s} style={[styles.lockStep, taskStatus === s && styles.lockStepActive, i < ["in_progress","validating","done"].indexOf(taskStatus) && styles.lockStepDone]}>
                <Text style={styles.lockStepText}>{["In Progress","Validating","Done"][i]}</Text>
              </View>
            ))}
          </View>
          {taskStatus === "in_progress" && (
            <TouchableOpacity style={styles.lockArriveBtn} onPress={handleArrivedAtSite}>
              <Text style={styles.lockArriveBtnText}>✅ I've Arrived at Site</Text>
            </TouchableOpacity>
          )}
          {taskStatus === "validating" && (
            <TouchableOpacity
              style={[styles.lockCompleteBtn, completingTask && styles.btnDisabled]}
              onPress={handleCompleteTask}
              disabled={!!completingTask}
            >
              {completingTask
                ? <ActivityIndicator color="#000" />
                : <Text style={styles.lockCompleteBtnText}>✅ Mark Task Complete</Text>
              }
            </TouchableOpacity>
          )}
          {taskStatus === "done" && (
            <View style={styles.lockDoneBox}>
              <Text style={styles.lockDoneText}>✅ Task submitted — awaiting admin confirmation</Text>
            </View>
          )}
          <Text style={styles.lockHint}>Screen is locked until admin confirms this task</Text>
        </View>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Header */}
        <View style={styles.header}>
          <View style={{ flex: 1, paddingRight: 64 }}>
            <Text style={styles.greeting}>Welcome back,</Text>
            <Text style={styles.name} numberOfLines={1}>
              {profile?.full_name ?? profile?.email?.split("@")[0] ?? "Staff"}
            </Text>
          </View>
          <View style={styles.chip}>
            <Text style={styles.chipDot}>●</Text>
            <Text style={styles.chipText}>{profile?.role?.toUpperCase() ?? "STAFF"}</Text>
          </View>
        </View>

        {/* Stats Bar Chart */}
        <View style={styles.chartCard}>
          <Text style={styles.chartTitle}>MY TASKS</Text>
          <View style={styles.barsRow}>
            {[
              { label: "To Do",   val: stats.todo,        color: "#6b7280" },
              { label: "Active",  val: stats.in_progress, color: COLORS.staff },
              { label: "Review",  val: stats.validating,  color: COLORS.warning },
              { label: "Done",    val: stats.done,        color: COLORS.primary },
            ].map(({ label, val, color }) => {
              const h = Math.max(4, (val / statTotal) * 80);
              return (
                <View key={label} style={[styles.barCol, { width: barW }]}>
                  <Text style={styles.barVal}>{val}</Text>
                  <View style={[styles.bar, { height: h, backgroundColor: color }]} />
                  <Text style={styles.barLabel}>{label}</Text>
                </View>
              );
            })}
          </View>
        </View>

        {/* Task List */}
        <Text style={styles.sectionLabel}>ASSIGNED TASKS</Text>
        {loading ? (
          <ActivityIndicator color={COLORS.primary} style={{ marginTop: 32 }} />
        ) : tasks.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>No tasks assigned yet.</Text>
          </View>
        ) : (
          <View style={styles.taskList}>
            {tasks.map((task) => {
              const statusColor = {
                todo: "#6b7280", in_progress: COLORS.staff,
                validating: COLORS.warning, done: COLORS.primary,
              }[task.status] ?? "#6b7280";

              return (
                <View key={task.id} style={[styles.taskCard, { borderLeftColor: statusColor }]}>
                  {/* Task header */}
                  <View style={styles.taskCardTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.taskCardTitle}>{task.title}</Text>
                      {task.site_name && (
                        <Text style={styles.taskCardSite}>📍 {task.site_name}</Text>
                      )}
                    </View>
                    <View style={[styles.statusPill, { backgroundColor: statusColor + "22", borderColor: statusColor + "55" }]}>
                      <Text style={[styles.statusPillText, { color: statusColor }]}>
                        {task.status.replace("_", " ")}
                      </Text>
                    </View>
                  </View>

                  {/* Confirmation progress */}
                  <View style={styles.confRow}>
                    <View style={styles.confBar}>
                      <View style={[styles.confBarFill, { width: `${(task.confirmCount / Math.max(task.totalAssignees, 1)) * 100}%` as any }]} />
                    </View>
                    <Text style={styles.confText}>{task.confirmCount}/{task.totalAssignees} confirmed</Text>
                  </View>

                  {/* Assignees */}
                  <View style={styles.assigneeRow}>
                    {task.assignees.slice(0, 5).map((a: any) => (
                      <View key={a.id} style={styles.assigneeAvatar}>
                        <Text style={styles.assigneeAvatarText}>
                          {(a.full_name ?? a.email ?? "?")[0].toUpperCase()}
                        </Text>
                      </View>
                    ))}
                    {task.assignees.length > 5 && (
                      <Text style={styles.assigneeMore}>+{task.assignees.length - 5}</Text>
                    )}
                  </View>

                  {/* Due date */}
                  {task.due_date && (
                    <Text style={styles.taskDue}>
                      📅 Due: {new Date(task.due_date).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" })}
                    </Text>
                  )}

                  {/* Action buttons */}
                  <View style={styles.taskActions}>
                    {task.site_location && (
                      <TouchableOpacity
                        style={styles.viewLocBtn}
                        onPress={() => openSiteMap(task.site_location!)}
                      >
                        <Text style={styles.viewLocBtnText}>🗺 View Site</Text>
                      </TouchableOpacity>
                    )}
                    {task.status === "todo" && !task.myConfirmed && (
                      <TouchableOpacity
                        style={[styles.startBtn, startingTask === task.id && styles.btnDisabled]}
                        onPress={() => handleStartTask(task)}
                        disabled={!!startingTask}
                      >
                        {startingTask === task.id
                          ? <ActivityIndicator color="#000" size="small" />
                          : <Text style={styles.startBtnText}>▶ START</Text>
                        }
                      </TouchableOpacity>
                    )}
                    {task.status === "todo" && task.myConfirmed && (
                      <View style={styles.waitingBox}>
                        <Text style={styles.waitingText}>⏳ Waiting for others…</Text>
                      </View>
                    )}
                    {task.status === "in_progress" && (
                      <TouchableOpacity
                        style={styles.resumeBtn}
                        onPress={() => lockTask({
                          taskId: task.id,
                          taskTitle: task.title,
                          siteName: task.site_name,
                          siteLocation: task.site_location,
                          startedAt: new Date().toISOString(),
                        })}
                      >
                        <Text style={styles.resumeBtnText}>🔒 Resume Task</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  // Lock screen
  lockRoot: { flex: 1, backgroundColor: "#050505", alignItems: "center", justifyContent: "center", padding: SPACING.lg },
  offlineBanner: { position: "absolute", top: 0, left: 0, right: 0, backgroundColor: COLORS.warning, padding: 10 },
  offlineBannerText: { color: "#000", fontWeight: FONT.weights.bold, fontSize: FONT.sizes.xs, textAlign: "center" },
  lockCard: {
    width: "100%", backgroundColor: COLORS.bgCard, borderRadius: RADIUS.xl,
    padding: SPACING.xl, alignItems: "center", borderWidth: 1, borderColor: COLORS.border,
  },
  lockEmoji: { fontSize: 40, marginBottom: SPACING.sm },
  lockTitle: { fontSize: FONT.sizes.xl, fontWeight: FONT.weights.bold, color: COLORS.text, marginBottom: 4 },
  lockTaskName: { fontSize: FONT.sizes.lg, fontWeight: FONT.weights.semibold, color: COLORS.primary, textAlign: "center", marginBottom: 4 },
  lockSite: { fontSize: FONT.sizes.sm, color: COLORS.textMuted, marginBottom: SPACING.sm },
  lockMapBtn: { backgroundColor: COLORS.bgInput, borderRadius: RADIUS.md, paddingVertical: 10, paddingHorizontal: 20, marginBottom: SPACING.md },
  lockMapBtnText: { color: COLORS.staff, fontSize: FONT.sizes.sm, fontWeight: FONT.weights.semibold },
  lockStatusRow: { flexDirection: "row", gap: SPACING.sm, marginVertical: SPACING.md },
  lockStep: { flex: 1, paddingVertical: 8, borderRadius: RADIUS.sm, backgroundColor: COLORS.bgInput, alignItems: "center" },
  lockStepActive: { backgroundColor: COLORS.primary + "22", borderWidth: 1, borderColor: COLORS.primary },
  lockStepDone: { backgroundColor: "#1a3a1a" },
  lockStepText: { fontSize: 9, color: COLORS.textMuted, fontWeight: FONT.weights.semibold },
  lockArriveBtn: { width: "100%", backgroundColor: COLORS.staff, borderRadius: RADIUS.md, paddingVertical: 14, alignItems: "center", marginTop: SPACING.sm },
  lockArriveBtnText: { color: "#fff", fontWeight: FONT.weights.bold, fontSize: FONT.sizes.md },
  lockCompleteBtn: { width: "100%", backgroundColor: COLORS.primary, borderRadius: RADIUS.md, paddingVertical: 14, alignItems: "center", marginTop: SPACING.sm },
  lockCompleteBtnText: { color: "#000", fontWeight: FONT.weights.bold, fontSize: FONT.sizes.md },
  lockDoneBox: { backgroundColor: COLORS.primaryGlow, borderRadius: RADIUS.md, padding: SPACING.md, marginTop: SPACING.sm, width: "100%" },
  lockDoneText: { color: COLORS.primary, fontSize: FONT.sizes.sm, textAlign: "center", fontWeight: FONT.weights.medium },
  lockHint: { fontSize: 10, color: COLORS.textDim, marginTop: SPACING.lg, textAlign: "center" },

  // Normal screen
  root: { flex: 1, backgroundColor: COLORS.bg },
  scrollContent: { paddingBottom: 80 },
  header: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start",
    paddingHorizontal: SPACING.lg, paddingTop: SPACING.lg, paddingBottom: SPACING.md,
  },
  greeting: { fontSize: FONT.sizes.sm, color: COLORS.textMuted, marginBottom: 2 },
  name: { fontSize: FONT.sizes.xxl, fontWeight: FONT.weights.bold, color: COLORS.text },
  chip: {
    flexDirection: "row", alignItems: "center", backgroundColor: COLORS.staffBg,
    borderRadius: RADIUS.full, paddingHorizontal: 12, paddingVertical: 6, gap: 5,
    borderWidth: 1, borderColor: "rgba(96,165,250,0.3)",
  },
  chipDot: { color: COLORS.staff, fontSize: 8 },
  chipText: { color: COLORS.staff, fontSize: FONT.sizes.xs, fontWeight: FONT.weights.bold, letterSpacing: 1.5 },

  // Chart
  chartCard: {
    marginHorizontal: SPACING.lg, backgroundColor: COLORS.bgCard, borderRadius: RADIUS.lg,
    padding: SPACING.md, borderWidth: 1, borderColor: COLORS.border, marginBottom: SPACING.sm,
  },
  chartTitle: { fontSize: FONT.sizes.xs, fontWeight: FONT.weights.bold, color: COLORS.textMuted, letterSpacing: 2, marginBottom: SPACING.md },
  barsRow: { flexDirection: "row", alignItems: "flex-end", gap: SPACING.sm, height: 110 },
  barCol: { alignItems: "center", gap: 4 },
  bar: { width: "100%", borderRadius: 4, minHeight: 4 },
  barVal: { fontSize: 12, fontWeight: FONT.weights.bold, color: COLORS.text },
  barLabel: { fontSize: 9, color: COLORS.textMuted, textAlign: "center" },

  sectionLabel: {
    fontSize: FONT.sizes.xs, fontWeight: FONT.weights.bold, color: COLORS.textMuted,
    letterSpacing: 2, paddingHorizontal: SPACING.lg, marginTop: SPACING.md, marginBottom: SPACING.sm,
  },
  emptyBox: { margin: SPACING.lg, backgroundColor: COLORS.bgCard, borderRadius: RADIUS.lg, padding: SPACING.xl, alignItems: "center" },
  emptyText: { color: COLORS.textMuted, fontSize: FONT.sizes.sm },

  // Task cards
  taskList: { paddingHorizontal: SPACING.lg, gap: SPACING.sm },
  taskCard: {
    backgroundColor: COLORS.bgCard, borderRadius: RADIUS.lg, padding: SPACING.md,
    borderWidth: 1, borderColor: COLORS.border, borderLeftWidth: 3,
  },
  taskCardTop: { flexDirection: "row", alignItems: "flex-start", gap: SPACING.sm, marginBottom: SPACING.sm },
  taskCardTitle: { fontSize: FONT.sizes.md, fontWeight: FONT.weights.semibold, color: COLORS.text, marginBottom: 2 },
  taskCardSite: { fontSize: FONT.sizes.xs, color: COLORS.textMuted },
  statusPill: { borderRadius: RADIUS.full, paddingHorizontal: 8, paddingVertical: 3, borderWidth: 1 },
  statusPillText: { fontSize: 9, fontWeight: FONT.weights.bold, textTransform: "uppercase", letterSpacing: 0.5 },
  confRow: { flexDirection: "row", alignItems: "center", gap: SPACING.sm, marginBottom: SPACING.sm },
  confBar: { flex: 1, height: 4, backgroundColor: COLORS.bgInput, borderRadius: 2, overflow: "hidden" },
  confBarFill: { height: "100%", backgroundColor: COLORS.primary, borderRadius: 2 },
  confText: { fontSize: 10, color: COLORS.textMuted },
  assigneeRow: { flexDirection: "row", alignItems: "center", gap: -6, marginBottom: SPACING.sm },
  assigneeAvatar: {
    width: 24, height: 24, borderRadius: 12, backgroundColor: COLORS.bgInput,
    borderWidth: 1, borderColor: COLORS.bg, alignItems: "center", justifyContent: "center",
  },
  assigneeAvatarText: { fontSize: 9, fontWeight: FONT.weights.bold, color: COLORS.textMuted },
  assigneeMore: { fontSize: 10, color: COLORS.textDim, marginLeft: 10 },
  taskDue: { fontSize: FONT.sizes.xs, color: COLORS.textMuted, marginBottom: SPACING.sm },
  taskActions: { flexDirection: "row", gap: SPACING.sm, flexWrap: "wrap" },
  viewLocBtn: { borderRadius: RADIUS.sm, borderWidth: 1, borderColor: COLORS.border, paddingVertical: 8, paddingHorizontal: 12 },
  viewLocBtnText: { fontSize: FONT.sizes.xs, color: COLORS.staff, fontWeight: FONT.weights.semibold },
  startBtn: { flex: 1, backgroundColor: COLORS.primary, borderRadius: RADIUS.sm, paddingVertical: 10, alignItems: "center" },
  startBtnText: { fontSize: FONT.sizes.sm, fontWeight: FONT.weights.bold, color: "#000", letterSpacing: 1 },
  resumeBtn: { flex: 1, backgroundColor: COLORS.staff + "22", borderRadius: RADIUS.sm, paddingVertical: 10, alignItems: "center", borderWidth: 1, borderColor: COLORS.staff },
  resumeBtnText: { fontSize: FONT.sizes.xs, fontWeight: FONT.weights.bold, color: COLORS.staff },
  waitingBox: { flex: 1, backgroundColor: COLORS.bgInput, borderRadius: RADIUS.sm, paddingVertical: 10, alignItems: "center" },
  waitingText: { fontSize: FONT.sizes.xs, color: COLORS.textMuted },
  btnDisabled: { opacity: 0.5 },
});
