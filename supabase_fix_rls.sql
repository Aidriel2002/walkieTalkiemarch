-- ============================================================
-- Fix: RLS policies for channels and channel_members
-- The previous policies only allowed admins to INSERT channels.
-- These replacements allow the system to create channels for any
-- authenticated user, while keeping read access scoped correctly.
-- ============================================================

-- Drop old restrictive policies
DROP POLICY IF EXISTS "channels_admin_write"   ON channels;
DROP POLICY IF EXISTS "channels_member_read"   ON channels;
DROP POLICY IF EXISTS "channel_members_own"    ON channel_members;
DROP POLICY IF EXISTS "channel_members_admin_write" ON channel_members;

-- ── channels ────────────────────────────────────────────────────────────────

-- Any authenticated user can read channels they are a member of (or all for admin)
CREATE POLICY "channels_read" ON channels
  FOR SELECT USING (
    auth.uid() IN (
      SELECT user_id FROM channel_members WHERE channel_id = channels.id
    )
    OR auth.uid() IN (SELECT id FROM profiles WHERE role = 'admin')
  );

-- Any authenticated user can INSERT a channel (creation is controlled in app logic)
CREATE POLICY "channels_insert" ON channels
  FOR INSERT WITH CHECK (auth.role() = 'authenticated');

-- Only admins can UPDATE or DELETE channels
CREATE POLICY "channels_update" ON channels
  FOR UPDATE USING (auth.uid() IN (SELECT id FROM profiles WHERE role = 'admin'));

CREATE POLICY "channels_delete" ON channels
  FOR DELETE USING (auth.uid() IN (SELECT id FROM profiles WHERE role = 'admin'));

-- ── channel_members ──────────────────────────────────────────────────────────

-- Any authenticated user can read memberships (needed for channel list)
CREATE POLICY "channel_members_read" ON channel_members
  FOR SELECT USING (auth.role() = 'authenticated');

-- Any authenticated user can insert memberships (ensureBranchChannel / ensureTaskChannel)
CREATE POLICY "channel_members_insert" ON channel_members
  FOR INSERT WITH CHECK (auth.role() = 'authenticated');

-- Users can only delete their own membership (leave channel)
CREATE POLICY "channel_members_delete" ON channel_members
  FOR DELETE USING (auth.uid() = user_id);

-- ── channel_messages ─────────────────────────────────────────────────────────

-- Drop old and recreate to be consistent
DROP POLICY IF EXISTS "msg_member" ON channel_messages;
DROP POLICY IF EXISTS "msg_insert" ON channel_messages;

CREATE POLICY "msg_read" ON channel_messages
  FOR SELECT USING (
    auth.uid() IN (
      SELECT user_id FROM channel_members WHERE channel_id = channel_messages.channel_id
    )
    OR auth.uid() IN (SELECT id FROM profiles WHERE role = 'admin')
  );

CREATE POLICY "msg_insert" ON channel_messages
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND (
      auth.uid() IN (
        SELECT user_id FROM channel_members WHERE channel_id = channel_messages.channel_id
      )
      OR auth.uid() IN (SELECT id FROM profiles WHERE role = 'admin')
    )
  );

-- ── sos_alerts: allow staff to insert even without branch_id ─────────────────
DROP POLICY IF EXISTS "sos_insert" ON sos_alerts;
CREATE POLICY "sos_insert" ON sos_alerts
  FOR INSERT WITH CHECK (auth.uid() = user_id);

-- Verify policies
SELECT tablename, policyname, cmd
FROM pg_policies
WHERE tablename IN ('channels','channel_members','channel_messages','sos_alerts')
ORDER BY tablename, policyname;
