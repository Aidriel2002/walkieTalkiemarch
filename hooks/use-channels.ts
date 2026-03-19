// hooks/use-channels.ts
// Calls SECURITY DEFINER RPC functions to bypass RLS.
// Falls back to direct insert if RPC not yet available (schema cache delay).
import { supabase } from "@/lib/supabase";

export async function ensureBranchChannel(
  branchId: string,
  branchName: string,
  ensureUserId?: string
): Promise<string | null> {
  try {
    // Try RPC first (bypasses RLS)
    const { data, error } = await supabase.rpc("upsert_branch_channel", {
      p_branch_id:   branchId,
      p_branch_name: branchName,
      p_user_id:     ensureUserId ?? null,
    });
    if (!error) return data as string;
    console.warn("[ensureBranchChannel] rpc failed, trying direct:", error.message);
  } catch {}

  // Fallback: direct insert
  try {
    const { data: ex } = await supabase
      .from("channels").select("id")
      .eq("branch_id", branchId).eq("is_branch_group", true)
      .maybeSingle();

    let channelId = ex?.id as string | undefined;

    if (!channelId) {
      const { data: cr, error: ce } = await supabase
        .from("channels")
        .insert({ name: branchName, branch_id: branchId, is_branch_group: true, is_pinned: true })
        .select("id").single();
      if (ce || !cr) { console.error("[ensureBranchChannel] direct insert failed:", ce?.message); return null; }
      channelId = cr.id;
    }

    // Add members
    const ids = new Set<string>();
    const { data: bm } = await supabase.from("kanban_branch_members").select("user_id").eq("branch_id", branchId);
    const { data: pm } = await supabase.from("profiles").select("id").eq("branch_id", branchId);
    (bm || []).forEach((r: any) => ids.add(r.user_id));
    (pm || []).forEach((r: any) => ids.add(r.id));
    if (ensureUserId) ids.add(ensureUserId);

    if (ids.size) {
      await supabase.from("channel_members")
        .upsert([...ids].map(uid => ({ channel_id: channelId!, user_id: uid })), { onConflict: "channel_id,user_id" });
    }
    return channelId!;
  } catch (e: any) {
    console.error("[ensureBranchChannel] fallback exception:", e?.message);
    return null;
  }
}

export async function ensureTaskChannel(
  taskId: string,
  taskTitle: string,
  branchId: string | null,
  assigneeIds: string[],
  createdBy: string | null
): Promise<string | null> {
  try {
    const { data, error } = await supabase.rpc("upsert_task_channel", {
      p_task_id:    taskId,
      p_task_title: taskTitle,
      p_branch_id:  branchId  ?? null,
      p_created_by: createdBy ?? null,
    });
    if (!error) return data as string;
    console.warn("[ensureTaskChannel] rpc failed, trying direct:", error.message);
  } catch {}

  // Fallback: direct insert
  try {
    const { data: ex } = await supabase
      .from("channels").select("id").eq("task_id", taskId).maybeSingle();
    let channelId = ex?.id as string | undefined;

    if (!channelId) {
      const { data: cr, error: ce } = await supabase
        .from("channels")
        .insert({ name: taskTitle, task_id: taskId, branch_id: branchId, is_branch_group: false, created_by: createdBy })
        .select("id").single();
      if (ce || !cr) { console.error("[ensureTaskChannel] direct insert failed:", ce?.message); return null; }
      channelId = cr.id;
    }

    const allIds = [...new Set([...assigneeIds, ...(createdBy ? [createdBy] : [])])];
    if (allIds.length) {
      await supabase.from("channel_members")
        .upsert(allIds.map(uid => ({ channel_id: channelId!, user_id: uid })), { onConflict: "channel_id,user_id" });
    }
    return channelId!;
  } catch (e: any) {
    console.error("[ensureTaskChannel] fallback exception:", e?.message);
    return null;
  }
}

export async function getUserBranchChannelId(userId: string): Promise<string | null> {
  try {
    const { data, error } = await supabase.rpc("get_user_branch_channel", { p_user_id: userId });
    if (!error && data) return data as string;
    console.warn("[getUserBranchChannelId] rpc failed, trying direct:", error?.message);
  } catch {}

  // Fallback: look up branch manually then call ensureBranchChannel
  try {
    let branchId: string | null = null;
    let branchName: string | null = null;

    const { data: prof } = await supabase
      .from("profiles").select("branch_id, kanban_branches(id,name)").eq("id", userId).single();

    if ((prof as any)?.kanban_branches?.id) {
      branchId   = (prof as any).kanban_branches.id;
      branchName = (prof as any).kanban_branches.name;
    } else {
      const { data: mem } = await supabase
        .from("kanban_branch_members")
        .select("branch_id, kanban_branches(id,name)")
        .eq("user_id", userId).limit(1).single();
      if ((mem as any)?.kanban_branches?.id) {
        branchId   = (mem as any).kanban_branches.id;
        branchName = (mem as any).kanban_branches.name;
      }
    }

    if (!branchId || !branchName) return null;
    return await ensureBranchChannel(branchId, branchName, userId);
  } catch (e: any) {
    console.error("[getUserBranchChannelId] fallback exception:", e?.message);
    return null;
  }
}

export async function bootstrapAllBranchChannels(): Promise<void> {
  try {
    const { data: branches } = await supabase.from("kanban_branches").select("id, name");
    for (const b of branches || []) {
      await ensureBranchChannel(b.id, b.name);
    }
    const { data: tasks } = await supabase
      .from("kanban_tasks").select("id, title, branch_id, created_by")
      .not("status", "eq", "archived");
    for (const t of tasks || []) {
      await ensureTaskChannel(t.id, t.title, t.branch_id, [], t.created_by);
    }
  } catch (e: any) {
    console.error("[bootstrapAllBranchChannels] exception:", e?.message);
  }
}
