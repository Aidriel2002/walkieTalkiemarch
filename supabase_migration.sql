-- ============================================================
-- Migration: EULA acceptance, Channels, SOS alerts
-- Run this in your Supabase SQL editor
-- ============================================================

-- 1. EULA acceptance tracking
CREATE TABLE IF NOT EXISTS eula_acceptances (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  accepted    BOOLEAN NOT NULL DEFAULT FALSE,
  accepted_at TIMESTAMPTZ,
  version     TEXT NOT NULL DEFAULT '1.0',
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, version)
);

-- 2. Channels (task-based group chats)
CREATE TABLE IF NOT EXISTS channels (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL,
  task_id     UUID REFERENCES kanban_tasks(id) ON DELETE SET NULL,
  branch_id   UUID REFERENCES kanban_branches(id) ON DELETE SET NULL,
  created_by  UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Channel members
CREATE TABLE IF NOT EXISTS channel_members (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  joined_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(channel_id, user_id)
);

-- 4. SOS alerts
CREATE TABLE IF NOT EXISTS sos_alerts (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  branch_id   UUID REFERENCES kanban_branches(id) ON DELETE SET NULL,
  latitude    DOUBLE PRECISION,
  longitude   DOUBLE PRECISION,
  address     TEXT,
  message     TEXT DEFAULT 'EMERGENCY - SOS ACTIVATED',
  resolved    BOOLEAN DEFAULT FALSE,
  resolved_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- RLS Policies
ALTER TABLE eula_acceptances ENABLE ROW LEVEL SECURITY;
ALTER TABLE channels         ENABLE ROW LEVEL SECURITY;
ALTER TABLE channel_members  ENABLE ROW LEVEL SECURITY;
ALTER TABLE sos_alerts       ENABLE ROW LEVEL SECURITY;

-- EULA: users can read/write their own
CREATE POLICY "eula_own" ON eula_acceptances
  FOR ALL USING (auth.uid() = user_id);

-- Channels: members can read their channels
CREATE POLICY "channels_member_read" ON channels
  FOR SELECT USING (
    auth.uid() IN (SELECT user_id FROM channel_members WHERE channel_id = id)
    OR auth.uid() IN (SELECT id FROM profiles WHERE role = 'admin')
  );
CREATE POLICY "channels_admin_write" ON channels
  FOR ALL USING (auth.uid() IN (SELECT id FROM profiles WHERE role = 'admin'));

-- Channel members: can see own memberships
CREATE POLICY "channel_members_own" ON channel_members
  FOR SELECT USING (
    auth.uid() = user_id
    OR auth.uid() IN (SELECT id FROM profiles WHERE role = 'admin')
  );
CREATE POLICY "channel_members_admin_write" ON channel_members
  FOR ALL USING (auth.uid() IN (SELECT id FROM profiles WHERE role = 'admin'));

-- SOS: anyone can insert, admins can read all, users can read own
CREATE POLICY "sos_insert" ON sos_alerts
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "sos_read_admin" ON sos_alerts
  FOR SELECT USING (auth.uid() IN (SELECT id FROM profiles WHERE role = 'admin'));
CREATE POLICY "sos_read_own" ON sos_alerts
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "sos_update_admin" ON sos_alerts
  FOR UPDATE USING (auth.uid() IN (SELECT id FROM profiles WHERE role = 'admin'));

-- Enable realtime on SOS
ALTER PUBLICATION supabase_realtime ADD TABLE sos_alerts;
ALTER PUBLICATION supabase_realtime ADD TABLE channels;
ALTER PUBLICATION supabase_realtime ADD TABLE channel_members;
