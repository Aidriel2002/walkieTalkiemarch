import {
  View, Text, StyleSheet, FlatList, SafeAreaView,
  TouchableOpacity, TextInput, ActivityIndicator,
  Modal, ScrollView, Image, Alert, Pressable,
} from "react-native";
import { useState, useEffect, useRef, useCallback } from "react";
import { Audio } from "expo-av";
import * as ImagePicker from "expo-image-picker";
import { Camera } from "expo-camera";
import { useAuth } from "@/hooks/use-auth";
import { bootstrapAllBranchChannels, getUserBranchChannelId } from "@/hooks/use-channels";
import { supabase } from "@/lib/supabase";
import { COLORS, FONT, RADIUS, SPACING } from "@/constants/theme";

const PAGE_SIZE = 7;

interface ChannelItem {
  id: string;
  name: string;
  is_branch_group: boolean;
  is_pinned: boolean;
  branch_id: string | null;
  task_id: string | null;
  lastMessage?: string;
  lastAt?: string;
  unread?: number;
  archived?: boolean;
}

interface Message {
  id: string;
  channel_id: string;
  user_id: string;
  content: string | null;
  photo_url: string | null;
  voice_url: string | null;
  message_type: string;
  created_at: string;
  profiles?: { full_name: string | null; email: string };
}

interface Props {
  isAdmin?: boolean;
}

export default function MessagesScreen({ isAdmin = false }: Props) {
  const { profile } = useAuth();
  const [tab, setTab] = useState<"chats" | "archived">("chats");
  const [channels, setChannels] = useState<ChannelItem[]>([]);
  const [loadingChannels, setLoadingChannels] = useState(true);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [search, setSearch] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [activeChannel, setActiveChannel] = useState<ChannelItem | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [newMsg, setNewMsg] = useState("");
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordingObj, setRecordingObj] = useState<Audio.Recording | null>(null);
  const [recordTime, setRecordTime] = useState(0);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const flatRef = useRef<FlatList>(null);

  // Debounced search (3s delay)
  useEffect(() => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => setSearchQuery(search), 3000);
    return () => { if (searchTimerRef.current) clearTimeout(searchTimerRef.current); };
  }, [search]);

  const loadChannels = useCallback(async (pg = 1, reset = false) => {
    if (!profile?.id) return;
    setLoadingChannels(true);
    try {
      let query;
      if (isAdmin) {
        // Admin: ensure all channels exist then show all
        if (pg === 1 && reset) bootstrapAllBranchChannels().catch(() => {});
        query = supabase.from("channels").select("*").order("is_pinned", { ascending: false }).order("created_at", { ascending: false });
      } else {
        // Staff: only channels they're member of
        const { data: memberRows } = await supabase
          .from("channel_members").select("channel_id").eq("user_id", profile.id);
        const ids = (memberRows || []).map((r: any) => r.channel_id);
        if (!ids.length) {
          // No memberships yet — use getUserBranchChannelId which checks
          // both profiles.branch_id AND kanban_branch_members as fallback
          try {
            await getUserBranchChannelId(profile.id);
          } catch {}
          // Re-fetch after sync attempt
          const { data: refreshed } = await supabase
            .from("channel_members").select("channel_id").eq("user_id", profile.id);
          const refreshedIds = (refreshed || []).map((r: any) => r.channel_id);
          if (!refreshedIds.length) { setChannels([]); setLoadingChannels(false); return; }
          query = supabase.from("channels").select("*").in("id", refreshedIds)
            .order("is_pinned", { ascending: false }).order("created_at", { ascending: false });
        } else {
          query = supabase.from("channels").select("*").in("id", ids)
          .order("is_pinned", { ascending: false }).order("created_at", { ascending: false });
        }
      }

      if (searchQuery) query = query.ilike("name", `%${searchQuery}%`);

      // Get archived channel IDs for this user
      const { data: archRows } = await supabase.from("channel_archives").select("channel_id").eq("user_id", profile.id);
      const archivedIds = new Set((archRows || []).map((r: any) => r.channel_id));

      const from = (pg - 1) * PAGE_SIZE;
      const { data: all } = await query.range(from, from + PAGE_SIZE);
      const rawList: ChannelItem[] = (all || []).map((c: any) => ({ ...c, archived: archivedIds.has(c.id) }));

      const active   = rawList.filter(c => !c.archived);
      const archived = rawList.filter(c => c.archived);
      const list     = tab === "archived" ? archived : active;

      setHasMore(rawList.length === PAGE_SIZE + 1);
      setChannels(reset ? list : (prev) => {
        const ids = new Set(list.map(c => c.id));
        return [...prev.filter(c => !ids.has(c.id)), ...list];
      });
      setPage(pg);
    } finally { setLoadingChannels(false); }
  }, [profile?.id, isAdmin, searchQuery, tab]);

  useEffect(() => { loadChannels(1, true); }, [searchQuery, tab]);

  const openChannel = async (ch: ChannelItem) => {
    setActiveChannel(ch);
    setMessages([]);
    setLoadingMsgs(true);
    const { data } = await supabase
      .from("channel_messages")
      .select("*, profiles(full_name, email)")
      .eq("channel_id", ch.id)
      .order("created_at", { ascending: false })
      .limit(50);
    setMessages((data || []).reverse());
    setLoadingMsgs(false);
    setTimeout(() => flatRef.current?.scrollToEnd({ animated: true }), 200);
  };

  // Track IDs we already added optimistically so realtime doesn't double-add
  const seenMsgIds = useRef<Set<string>>(new Set());

  // Realtime messages — only add if not already in state (dedup optimistic adds)
  useEffect(() => {
    if (!activeChannel) return;
    seenMsgIds.current.clear();
    const ch = supabase.channel("msgs-" + activeChannel.id)
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "channel_messages",
        filter: `channel_id=eq.${activeChannel.id}`,
      }, async (payload) => {
        const incoming = payload.new as Message;
        if (seenMsgIds.current.has(incoming.id)) return; // already added optimistically
        seenMsgIds.current.add(incoming.id);
        // Fetch with profile join so sender name shows correctly
        const { data: full } = await supabase
          .from("channel_messages")
          .select("*, profiles(full_name, email)")
          .eq("id", incoming.id)
          .single();
        if (full) {
          setMessages(prev => {
            if (prev.some(m => m.id === full.id)) return prev;
            return [...prev, full];
          });
          setTimeout(() => flatRef.current?.scrollToEnd({ animated: true }), 100);
        }
      }).subscribe();
    return () => supabase.removeChannel(ch);
  }, [activeChannel?.id]);

  const sendText = async () => {
    if (!newMsg.trim() || !activeChannel || !profile?.id) return;
    setSending(true);
    const { data } = await supabase.from("channel_messages").insert({
      channel_id: activeChannel.id, user_id: profile.id,
      content: newMsg.trim(), message_type: "text",
    }).select("*, profiles(full_name, email)").single();
    setNewMsg("");
    if (data) {
      seenMsgIds.current.add(data.id); // mark as seen so realtime skips it
      setMessages(prev => prev.some(m => m.id === data.id) ? prev : [...prev, data]);
      setTimeout(() => flatRef.current?.scrollToEnd({ animated: true }), 100);
    }
    setSending(false);
  };

  const pickImage = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.8 });
    if (!res.canceled && res.assets[0] && activeChannel && profile?.id) {
      const uri = res.assets[0].uri;
      const name = `msg_${Date.now()}.jpg`;
      const formData: any = new FormData();
      formData.append("file", { uri, name, type: "image/jpeg" });
      const { data: upData } = await supabase.storage.from("walkie-messages").upload(`photos/${name}`, formData);
      if (upData) {
        const { data: urlData } = supabase.storage.from("walkie-messages").getPublicUrl(upData.path);
        const { data: msgData } = await supabase.from("channel_messages").insert({
          channel_id: activeChannel.id, user_id: profile.id,
          photo_url: urlData.publicUrl, message_type: "photo",
        }).select("*, profiles(full_name, email)").single();
        if (msgData) {
          seenMsgIds.current.add(msgData.id);
          setMessages(prev => prev.some(m => m.id === msgData.id) ? prev : [...prev, msgData]);
          setTimeout(() => flatRef.current?.scrollToEnd({ animated: true }), 100);
        }
      }
    }
  };

  const startWalkie = async () => {
    await Audio.requestPermissionsAsync();
    await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
    const { recording } = await Audio.Recording.createAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
    setRecordingObj(recording);
    setRecording(true);
    setRecordTime(0);
    recordTimerRef.current = setInterval(() => setRecordTime(t => t + 1), 1000);
  };

  const stopWalkie = async () => {
    if (!recordingObj || !activeChannel || !profile?.id) return;
    clearInterval(recordTimerRef.current!);
    setRecording(false);
    await recordingObj.stopAndUnloadAsync();
    const uri = recordingObj.getURI();
    setRecordingObj(null);
    if (!uri) return;
    const name = `walkie_${Date.now()}.m4a`;
    const formData: any = new FormData();
    formData.append("file", { uri, name, type: "audio/m4a" });
    const { data: upData } = await supabase.storage.from("walkie-messages").upload(`voice/${name}`, formData);
    if (upData) {
      const { data: urlData } = supabase.storage.from("walkie-messages").getPublicUrl(upData.path);
      const { data: voiceMsg } = await supabase.from("channel_messages").insert({
        channel_id: activeChannel.id, user_id: profile.id,
        voice_url: urlData.publicUrl, message_type: "voice",
      }).select("*, profiles(full_name, email)").single();
      if (voiceMsg) {
        seenMsgIds.current.add(voiceMsg.id);
        setMessages(prev => prev.some(m => m.id === voiceMsg.id) ? prev : [...prev, voiceMsg]);
        setTimeout(() => flatRef.current?.scrollToEnd({ animated: true }), 100);
      }
    }
  };

  const archiveChannel = async (channelId: string) => {
    if (!profile?.id) return;
    await supabase.from("channel_archives").upsert({ channel_id: channelId, user_id: profile.id }, { onConflict: "channel_id,user_id" });
    setChannels(prev => prev.filter(c => c.id !== channelId));
  };

  const unarchiveChannel = async (channelId: string) => {
    if (!profile?.id) return;
    await supabase.from("channel_archives").delete().eq("channel_id", channelId).eq("user_id", profile.id);
    loadChannels(1, true);
  };

  const fmt = (dt: string) => new Date(dt).toLocaleTimeString("en-PH", { hour: "2-digit", minute: "2-digit" });
  const fmtSecs = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

  // ── Channel list ──────────────────────────────────────────────────────────
  if (!activeChannel) {
    return (
      <SafeAreaView style={styles.root}>
        {/* Tabs */}
        <View style={styles.tabs}>
          {(["chats", "archived"] as const).map(t => (
            <TouchableOpacity key={t} style={[styles.tab, tab === t && styles.tabActive]} onPress={() => setTab(t)}>
              <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>{t === "chats" ? "💬 Chats" : "📦 Archived"}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Search */}
        <View style={styles.searchRow}>
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search channels…"
            placeholderTextColor={COLORS.textDim}
            style={styles.searchInput}
          />
          {search !== searchQuery && <ActivityIndicator size="small" color={COLORS.primary} style={{ marginLeft: 8 }} />}
        </View>

        {loadingChannels && <ActivityIndicator color={COLORS.primary} style={{ marginTop: 32 }} />}

        <FlatList
          data={channels}
          keyExtractor={(c, i) => c.id ?? `ch-${i}`}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={!loadingChannels ? (
            <View style={styles.emptyBox}>
              <Text style={{ fontSize: 32, marginBottom: 8 }}>{tab === "archived" ? "📦" : "💬"}</Text>
              <Text style={styles.emptyText}>
                {tab === "archived"
                  ? "No archived channels."
                  : "No channels yet. Channels are auto-created when tasks are assigned to you."}
              </Text>
            </View>
          ) : null}
          ListFooterComponent={hasMore ? (
            <TouchableOpacity style={styles.loadMoreBtn} onPress={() => loadChannels(page + 1)}>
              <Text style={styles.loadMoreText}>Load more</Text>
            </TouchableOpacity>
          ) : null}
          renderItem={({ item: ch }) => (
            <TouchableOpacity
              style={[styles.channelRow, ch.is_pinned && styles.channelRowPinned]}
              onPress={() => openChannel(ch)}
              onLongPress={() => {
                Alert.alert(
                  ch.name,
                  "Options",
                  tab === "chats"
                    ? [{ text: "Archive", onPress: () => archiveChannel(ch.id) }, { text: "Cancel", style: "cancel" }]
                    : [{ text: "Unarchive", onPress: () => unarchiveChannel(ch.id) }, { text: "Cancel", style: "cancel" }]
                );
              }}
            >
              <View style={[styles.channelAvatar, ch.is_branch_group && styles.channelAvatarBranch]}>
                <Text style={styles.channelAvatarText}>{ch.is_branch_group ? "🏢" : "#"}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.channelNameRow}>
                  <Text style={styles.channelName}>{ch.name}</Text>
                  {ch.is_pinned && <Text style={styles.pinnedBadge}>📌</Text>}
                  {ch.is_branch_group && <Text style={styles.branchBadge}>Branch</Text>}
                </View>
                {ch.lastMessage && <Text style={styles.channelLast} numberOfLines={1}>{ch.lastMessage}</Text>}
              </View>
              {ch.lastAt && <Text style={styles.channelTime}>{fmt(ch.lastAt)}</Text>}
            </TouchableOpacity>
          )}
        />
      </SafeAreaView>
    );
  }

  // ── Chat view ─────────────────────────────────────────────────────────────
  return (
    <SafeAreaView style={styles.root}>
      {/* Chat header */}
      <View style={styles.chatHeader}>
        <TouchableOpacity onPress={() => setActiveChannel(null)} style={styles.backBtn}>
          <Text style={styles.backBtnText}>‹</Text>
        </TouchableOpacity>
        <View style={[styles.channelAvatar, activeChannel.is_branch_group && styles.channelAvatarBranch]}>
          <Text style={styles.channelAvatarText}>{activeChannel.is_branch_group ? "🏢" : "#"}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.chatHeaderName}>{activeChannel.name}</Text>
          {activeChannel.is_branch_group && <Text style={styles.chatHeaderSub}>Branch Group</Text>}
        </View>
      </View>

      {/* Messages */}
      {loadingMsgs
        ? <ActivityIndicator color={COLORS.primary} style={{ flex: 1 }} />
        : <FlatList
            ref={flatRef}
            data={messages}
            keyExtractor={(m, i) => m.id ?? `msg-${i}`}
            contentContainerStyle={styles.msgsContent}
            renderItem={({ item: msg }) => {
              const isMe = msg.user_id === profile?.id;
              return (
                <View style={[styles.msgRow, isMe && styles.msgRowMe]}>
                  {!isMe && (
                    <View style={styles.msgAvatar}>
                      <Text style={styles.msgAvatarText}>
                        {(msg.profiles?.full_name ?? msg.profiles?.email ?? "?")[0].toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <View style={[styles.msgBubble, isMe && styles.msgBubbleMe]}>
                    {!isMe && <Text style={styles.msgSender}>{msg.profiles?.full_name ?? msg.profiles?.email}</Text>}
                    {msg.message_type === "text" && <Text style={[styles.msgText, isMe && styles.msgTextMe]}>{msg.content}</Text>}
                    {msg.message_type === "photo" && msg.photo_url && (
                      <Image source={{ uri: msg.photo_url }} style={styles.msgPhoto} resizeMode="cover" />
                    )}
                    {msg.message_type === "voice" && msg.voice_url && (
                      <TouchableOpacity style={styles.voiceBtn} onPress={async () => {
                        const { sound } = await Audio.Sound.createAsync({ uri: msg.voice_url! });
                        await sound.playAsync();
                      }}>
                        <Text style={styles.voiceBtnText}>🎙 Play Voice ({fmtSecs(0)})</Text>
                      </TouchableOpacity>
                    )}
                    <Text style={[styles.msgTime, isMe && styles.msgTimeMe]}>{fmt(msg.created_at)}</Text>
                  </View>
                </View>
              );
            }}
          />
      }

      {/* Input bar */}
      <View style={styles.inputBar}>
        <TouchableOpacity onPress={pickImage} style={styles.inputAction}>
          <Text style={{ fontSize: 20 }}>📷</Text>
        </TouchableOpacity>

        <TextInput
          value={newMsg}
          onChangeText={setNewMsg}
          placeholder="Message…"
          placeholderTextColor={COLORS.textDim}
          style={styles.msgInput}
          multiline
          onSubmitEditing={sendText}
        />

        {/* Walkie-talkie mic (hold and swipe up) */}
        <Pressable
          onPressIn={startWalkie}
          onPressOut={stopWalkie}
          style={[styles.inputAction, styles.micBtn, recording && styles.micBtnActive]}
        >
          <Text style={{ fontSize: 18 }}>{recording ? "🔴" : "🎙"}</Text>
          {recording && <Text style={styles.recTime}>{fmtSecs(recordTime)}</Text>}
        </Pressable>

        <TouchableOpacity onPress={sendText} disabled={!newMsg.trim() || sending} style={[styles.sendBtn, (!newMsg.trim() || sending) && styles.btnDisabled]}>
          <Text style={styles.sendBtnText}>↑</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  tabs: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: COLORS.border },
  tab: { flex: 1, paddingVertical: 12, alignItems: "center" },
  tabActive: { borderBottomWidth: 2, borderBottomColor: COLORS.primary },
  tabText: { fontSize: FONT.sizes.sm, color: COLORS.textMuted, fontWeight: FONT.weights.medium },
  tabTextActive: { color: COLORS.primary, fontWeight: FONT.weights.bold },
  searchRow: {
    flexDirection: "row", alignItems: "center",
    margin: SPACING.md, backgroundColor: COLORS.bgInput,
    borderRadius: RADIUS.lg, paddingHorizontal: SPACING.md,
    borderWidth: 1, borderColor: COLORS.border,
  },
  searchInput: { flex: 1, paddingVertical: 10, color: COLORS.text, fontSize: FONT.sizes.sm },
  listContent: { paddingBottom: 80 },
  emptyBox: { padding: SPACING.xl, alignItems: "center" },
  emptyText: { color: COLORS.textMuted, fontSize: FONT.sizes.sm },
  loadMoreBtn: { alignItems: "center", padding: SPACING.md },
  loadMoreText: { color: COLORS.primary, fontSize: FONT.sizes.sm, fontWeight: FONT.weights.semibold },
  channelRow: {
    flexDirection: "row", alignItems: "center", gap: SPACING.md,
    paddingHorizontal: SPACING.lg, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  channelRowPinned: { backgroundColor: COLORS.bgCard },
  channelAvatar: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: COLORS.bgInput,
    alignItems: "center", justifyContent: "center",
  },
  channelAvatarBranch: { backgroundColor: COLORS.adminBg },
  channelAvatarText: { fontSize: 18 },
  channelNameRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 2 },
  channelName: { fontSize: FONT.sizes.md, fontWeight: FONT.weights.semibold, color: COLORS.text },
  pinnedBadge: { fontSize: 10 },
  branchBadge: {
    fontSize: 9, backgroundColor: COLORS.adminBg, color: COLORS.admin,
    borderRadius: RADIUS.full, paddingHorizontal: 6, paddingVertical: 1, fontWeight: FONT.weights.bold,
  },
  channelLast: { fontSize: FONT.sizes.xs, color: COLORS.textMuted },
  channelTime: { fontSize: 10, color: COLORS.textDim },

  // Chat
  chatHeader: {
    flexDirection: "row", alignItems: "center", gap: SPACING.sm,
    paddingHorizontal: SPACING.md, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: COLORS.border,
    paddingRight: 72, // SOS button space
  },
  backBtn: { padding: SPACING.sm },
  backBtnText: { fontSize: 24, color: COLORS.primary, fontWeight: FONT.weights.bold },
  chatHeaderName: { fontSize: FONT.sizes.md, fontWeight: FONT.weights.bold, color: COLORS.text },
  chatHeaderSub: { fontSize: FONT.sizes.xs, color: COLORS.textMuted },
  msgsContent: { padding: SPACING.md, gap: SPACING.sm },
  msgRow: { flexDirection: "row", alignItems: "flex-end", gap: SPACING.sm },
  msgRowMe: { flexDirection: "row-reverse" },
  msgAvatar: {
    width: 28, height: 28, borderRadius: 14, backgroundColor: COLORS.bgInput,
    alignItems: "center", justifyContent: "center",
  },
  msgAvatarText: { fontSize: 10, fontWeight: FONT.weights.bold, color: COLORS.textMuted },
  msgBubble: {
    maxWidth: "75%", backgroundColor: COLORS.bgCard, borderRadius: 14,
    borderBottomLeftRadius: 4, padding: SPACING.sm,
    borderWidth: 1, borderColor: COLORS.border,
  },
  msgBubbleMe: {
    backgroundColor: COLORS.primaryGlow, borderBottomRightRadius: 4,
    borderBottomLeftRadius: 14, borderColor: COLORS.primary + "44",
  },
  msgSender: { fontSize: 10, fontWeight: FONT.weights.bold, color: COLORS.primary, marginBottom: 2 },
  msgText: { fontSize: FONT.sizes.sm, color: COLORS.text, lineHeight: 19 },
  msgTextMe: { color: COLORS.text },
  msgPhoto: { width: 200, height: 150, borderRadius: RADIUS.md },
  voiceBtn: { flexDirection: "row", alignItems: "center", gap: 6, padding: 4 },
  voiceBtnText: { fontSize: FONT.sizes.xs, color: COLORS.staff },
  msgTime: { fontSize: 9, color: COLORS.textDim, marginTop: 2 },
  msgTimeMe: { textAlign: "right" },
  inputBar: {
    flexDirection: "row", alignItems: "flex-end", gap: SPACING.sm,
    padding: SPACING.sm, borderTopWidth: 1, borderTopColor: COLORS.border,
    backgroundColor: COLORS.bgCard,
  },
  inputAction: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  micBtn: { backgroundColor: COLORS.bgInput, borderRadius: RADIUS.full },
  micBtnActive: { backgroundColor: "rgba(239,68,68,0.2)" },
  recTime: { fontSize: 8, color: COLORS.error, fontWeight: FONT.weights.bold },
  msgInput: {
    flex: 1, backgroundColor: COLORS.bgInput, borderRadius: RADIUS.lg,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    color: COLORS.text, fontSize: FONT.sizes.sm, maxHeight: 120,
    borderWidth: 1, borderColor: COLORS.border,
  },
  sendBtn: {
    width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.primary,
    alignItems: "center", justifyContent: "center",
  },
  sendBtnText: { color: "#000", fontSize: 16, fontWeight: FONT.weights.bold },
  btnDisabled: { opacity: 0.4 },
});
