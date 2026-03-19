-- ============================================================
-- STEP 1: Fix RLS policies (drop old, add correct ones)
-- ============================================================

-- Drop ALL existing policies on these tables first
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT policyname, tablename
    FROM pg_policies
    WHERE tablename IN ('channels', 'channel_members', 'channel_messages', 'sos_alerts')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', r.policyname, r.tablename);
  END LOOP;
END $$;

-- channels: anyone authenticated can read/insert; only admin can update/delete
CREATE POLICY "channels_select" ON channels
  FOR SELECT USING (auth.role() = 'authenticated');

CREATE POLICY "channels_insert" ON channels
  FOR INSERT WITH CHECK (auth.role() = 'authenticated');

CREATE POLICY "channels_update" ON channels
  FOR UPDATE USING (auth.uid() IN (SELECT id FROM profiles WHERE role = 'admin'));

CREATE POLICY "channels_delete" ON channels
  FOR DELETE USING (auth.uid() IN (SELECT id FROM profiles WHERE role = 'admin'));

-- channel_members: anyone authenticated can read/insert; own delete only
CREATE POLICY "channel_members_select" ON channel_members
  FOR SELECT USING (auth.role() = 'authenticated');

CREATE POLICY "channel_members_insert" ON channel_members
  FOR INSERT WITH CHECK (auth.role() = 'authenticated');

CREATE POLICY "channel_members_delete" ON channel_members
  FOR DELETE USING (auth.uid() = user_id);

-- channel_messages: members can read/insert
CREATE POLICY "channel_messages_select" ON channel_messages
  FOR SELECT USING (auth.role() = 'authenticated');

CREATE POLICY "channel_messages_insert" ON channel_messages
  FOR INSERT WITH CHECK (auth.uid() = user_id AND auth.role() = 'authenticated');

-- sos_alerts
CREATE POLICY "sos_insert"      ON sos_alerts FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "sos_select_own"  ON sos_alerts FOR SELECT USING (auth.uid() = user_id OR auth.uid() IN (SELECT id FROM profiles WHERE role = 'admin'));
CREATE POLICY "sos_update_admin" ON sos_alerts FOR UPDATE USING (auth.uid() IN (SELECT id FROM profiles WHERE role = 'admin'));

-- ============================================================
-- STEP 2: Create SECURITY DEFINER functions so channel creation
-- always succeeds regardless of the calling user's role.
-- These run as the DB owner (bypasses RLS completely).
-- ============================================================

-- Function: upsert a branch group channel and add all members
CREATE OR REPLACE FUNCTION upsert_branch_channel(
  p_branch_id   UUID,
  p_branch_name TEXT,
  p_user_id     UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_channel_id UUID;
  v_user       RECORD;
BEGIN
  -- 1. Find or create the branch group channel
  SELECT id INTO v_channel_id
  FROM channels
  WHERE branch_id = p_branch_id AND is_branch_group = TRUE
  LIMIT 1;

  IF v_channel_id IS NULL THEN
    INSERT INTO channels (name, branch_id, is_branch_group, is_pinned, description)
    VALUES (p_branch_name, p_branch_id, TRUE, TRUE, 'Branch group for ' || p_branch_name)
    RETURNING id INTO v_channel_id;
  END IF;

  -- 2. Add members from kanban_branch_members
  INSERT INTO channel_members (channel_id, user_id)
  SELECT v_channel_id, bm.user_id
  FROM kanban_branch_members bm
  WHERE bm.branch_id = p_branch_id
  ON CONFLICT (channel_id, user_id) DO NOTHING;

  -- 3. Add members from profiles.branch_id
  INSERT INTO channel_members (channel_id, user_id)
  SELECT v_channel_id, p.id
  FROM profiles p
  WHERE p.branch_id = p_branch_id AND p.status = 'approved'
  ON CONFLICT (channel_id, user_id) DO NOTHING;

  -- 4. Add the specific user if provided
  IF p_user_id IS NOT NULL THEN
    INSERT INTO channel_members (channel_id, user_id)
    VALUES (v_channel_id, p_user_id)
    ON CONFLICT (channel_id, user_id) DO NOTHING;
  END IF;

  RETURN v_channel_id;
END;
$$;

-- Function: upsert a task channel and add assignees + creator
CREATE OR REPLACE FUNCTION upsert_task_channel(
  p_task_id    UUID,
  p_task_title TEXT,
  p_branch_id  UUID DEFAULT NULL,
  p_created_by UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_channel_id UUID;
BEGIN
  -- 1. Find or create the task channel
  SELECT id INTO v_channel_id
  FROM channels
  WHERE task_id = p_task_id
  LIMIT 1;

  IF v_channel_id IS NULL THEN
    INSERT INTO channels (name, task_id, branch_id, is_branch_group, is_pinned, description, created_by)
    VALUES (p_task_title, p_task_id, p_branch_id, FALSE, FALSE, 'Task channel: ' || p_task_title, p_created_by)
    RETURNING id INTO v_channel_id;
  END IF;

  -- 2. Add all task assignees
  INSERT INTO channel_members (channel_id, user_id)
  SELECT v_channel_id, kta.user_id
  FROM kanban_task_assignees kta
  WHERE kta.task_id = p_task_id
  ON CONFLICT (channel_id, user_id) DO NOTHING;

  -- 3. Add the creator
  IF p_created_by IS NOT NULL THEN
    INSERT INTO channel_members (channel_id, user_id)
    VALUES (v_channel_id, p_created_by)
    ON CONFLICT (channel_id, user_id) DO NOTHING;
  END IF;

  RETURN v_channel_id;
END;
$$;

-- Function: get a user's branch channel ID (checks both profiles.branch_id and kanban_branch_members)
CREATE OR REPLACE FUNCTION get_user_branch_channel(p_user_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_branch_id   UUID;
  v_branch_name TEXT;
  v_channel_id  UUID;
BEGIN
  -- Check profiles.branch_id first
  SELECT p.branch_id, b.name
  INTO v_branch_id, v_branch_name
  FROM profiles p
  LEFT JOIN kanban_branches b ON b.id = p.branch_id
  WHERE p.id = p_user_id
  LIMIT 1;

  -- Fallback: kanban_branch_members
  IF v_branch_id IS NULL THEN
    SELECT bm.branch_id, b.name
    INTO v_branch_id, v_branch_name
    FROM kanban_branch_members bm
    JOIN kanban_branches b ON b.id = bm.branch_id
    WHERE bm.user_id = p_user_id
    LIMIT 1;
  END IF;

  IF v_branch_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- Ensure the channel exists and user is a member
  v_channel_id := upsert_branch_channel(v_branch_id, v_branch_name, p_user_id);
  RETURN v_channel_id;
END;
$$;

-- Grant execute to authenticated users
GRANT EXECUTE ON FUNCTION upsert_branch_channel(UUID, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION upsert_task_channel(UUID, TEXT, UUID, UUID)  TO authenticated;
GRANT EXECUTE ON FUNCTION get_user_branch_channel(UUID) TO authenticated;

-- ============================================================
-- STEP 3: Bootstrap existing data
-- ============================================================

-- Branch group channels
SELECT upsert_branch_channel(id, name) FROM kanban_branches;

-- Task channels
SELECT upsert_task_channel(kt.id, kt.title, kt.branch_id, kt.created_by)
FROM kanban_tasks kt
WHERE kt.status != 'archived'
  AND EXISTS (SELECT 1 FROM kanban_task_assignees kta WHERE kta.task_id = kt.id);

-- Verify
SELECT
  (SELECT COUNT(*) FROM channels WHERE is_branch_group = TRUE)  AS branch_channels,
  (SELECT COUNT(*) FROM channels WHERE task_id IS NOT NULL)      AS task_channels,
  (SELECT COUNT(*) FROM channel_members)                         AS memberships;
