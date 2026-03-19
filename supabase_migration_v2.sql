-- ============================================================
-- Migration v2: Task locks, location tracking, channels, messages
-- Run after supabase_migration.sql
-- ============================================================

-- Task start confirmations (each staff must confirm before task goes in_progress)
CREATE TABLE IF NOT EXISTS task_start_confirmations (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id    UUID NOT NULL REFERENCES kanban_tasks(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  confirmed  BOOLEAN DEFAULT FALSE,
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(task_id, user_id)
);

-- Staff location tracking (live GPS pings)
CREATE TABLE IF NOT EXISTS staff_locations (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  task_id     UUID REFERENCES kanban_tasks(id) ON DELETE SET NULL,
  latitude    DOUBLE PRECISION NOT NULL,
  longitude   DOUBLE PRECISION NOT NULL,
  accuracy    DOUBLE PRECISION,
  is_online   BOOLEAN DEFAULT TRUE,
  recorded_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, task_id)
);

-- Phone offline log (records when phone went offline mid-task)
CREATE TABLE IF NOT EXISTS task_offline_log (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id      UUID NOT NULL REFERENCES kanban_tasks(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  event        TEXT NOT NULL, -- 'offline', 'online', 'phone_off', 'phone_on'
  recorded_at  TIMESTAMPTZ DEFAULT NOW()
);

-- Channel messages
CREATE TABLE IF NOT EXISTS channel_messages (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id  UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  content     TEXT,
  photo_url   TEXT,
  voice_url   TEXT,
  message_type TEXT DEFAULT 'text', -- 'text','photo','voice'
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- Channel archive (per user)
CREATE TABLE IF NOT EXISTS channel_archives (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id  UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  archived_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(channel_id, user_id)
);

-- Add is_branch_group and is_pinned to channels if not exists
ALTER TABLE channels ADD COLUMN IF NOT EXISTS is_branch_group BOOLEAN DEFAULT FALSE;
ALTER TABLE channels ADD COLUMN IF NOT EXISTS is_pinned       BOOLEAN DEFAULT FALSE;
ALTER TABLE channels ADD COLUMN IF NOT EXISTS description     TEXT;

-- RLS
ALTER TABLE task_start_confirmations ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_locations          ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_offline_log         ENABLE ROW LEVEL SECURITY;
ALTER TABLE channel_messages         ENABLE ROW LEVEL SECURITY;
ALTER TABLE channel_archives         ENABLE ROW LEVEL SECURITY;

CREATE POLICY "tsc_own"    ON task_start_confirmations FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "tsc_admin"  ON task_start_confirmations FOR SELECT USING (auth.uid() IN (SELECT id FROM profiles WHERE role='admin'));

CREATE POLICY "loc_own"    ON staff_locations FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "loc_admin"  ON staff_locations FOR SELECT USING (auth.uid() IN (SELECT id FROM profiles WHERE role='admin'));
CREATE POLICY "loc_branch" ON staff_locations FOR SELECT USING (
  auth.uid() IN (
    SELECT km.user_id FROM kanban_branch_members km
    JOIN staff_locations sl2 ON sl2.user_id = staff_locations.user_id
    JOIN kanban_tasks kt ON kt.id = sl2.task_id
    WHERE km.branch_id = kt.branch_id
  )
);

CREATE POLICY "offlog_own"   ON task_offline_log FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "offlog_admin" ON task_offline_log FOR SELECT USING (auth.uid() IN (SELECT id FROM profiles WHERE role='admin'));

CREATE POLICY "msg_member" ON channel_messages FOR SELECT USING (
  auth.uid() IN (SELECT user_id FROM channel_members WHERE channel_id = channel_messages.channel_id)
  OR auth.uid() IN (SELECT id FROM profiles WHERE role='admin')
);
CREATE POLICY "msg_insert" ON channel_messages FOR INSERT WITH CHECK (
  auth.uid() = user_id AND (
    auth.uid() IN (SELECT user_id FROM channel_members WHERE channel_id = channel_messages.channel_id)
    OR auth.uid() IN (SELECT id FROM profiles WHERE role='admin')
  )
);

CREATE POLICY "archive_own" ON channel_archives FOR ALL USING (auth.uid() = user_id);

-- Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE task_start_confirmations;
ALTER PUBLICATION supabase_realtime ADD TABLE staff_locations;
ALTER PUBLICATION supabase_realtime ADD TABLE channel_messages;
ALTER PUBLICATION supabase_realtime ADD TABLE task_offline_log;

-- Helper: auto-create branch group channel when branch is created
-- (Run manually for existing branches):
-- INSERT INTO channels (name, branch_id, is_branch_group, is_pinned, created_by)
-- SELECT name, id, TRUE, TRUE, NULL FROM kanban_branches
-- ON CONFLICT DO NOTHING;
-- Then add all branch members to that channel:
-- INSERT INTO channel_members (channel_id, user_id)
-- SELECT c.id, bm.user_id FROM channels c
-- JOIN kanban_branch_members bm ON bm.branch_id = c.branch_id
-- WHERE c.is_branch_group = TRUE
-- ON CONFLICT DO NOTHING;
