-- ============================================================
-- Run each block SEPARATELY in Supabase SQL Editor
-- ============================================================

-- ── BLOCK 1: Fix RLS (run this first) ──────────────────────
ALTER TABLE channels        DISABLE ROW LEVEL SECURITY;
ALTER TABLE channel_members DISABLE ROW LEVEL SECURITY;
ALTER TABLE channel_messages DISABLE ROW LEVEL SECURITY;

-- ── BLOCK 2: Create upsert_branch_channel function ─────────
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
BEGIN
  SELECT id INTO v_channel_id
  FROM channels
  WHERE branch_id = p_branch_id AND is_branch_group = TRUE
  LIMIT 1;

  IF v_channel_id IS NULL THEN
    INSERT INTO channels (name, branch_id, is_branch_group, is_pinned, description)
    VALUES (p_branch_name, p_branch_id, TRUE, TRUE, 'Branch group for ' || p_branch_name)
    RETURNING id INTO v_channel_id;
  END IF;

  INSERT INTO channel_members (channel_id, user_id)
  SELECT v_channel_id, bm.user_id
  FROM kanban_branch_members bm
  WHERE bm.branch_id = p_branch_id
  ON CONFLICT (channel_id, user_id) DO NOTHING;

  INSERT INTO channel_members (channel_id, user_id)
  SELECT v_channel_id, p.id
  FROM profiles p
  WHERE p.branch_id = p_branch_id
  ON CONFLICT (channel_id, user_id) DO NOTHING;

  IF p_user_id IS NOT NULL THEN
    INSERT INTO channel_members (channel_id, user_id)
    VALUES (v_channel_id, p_user_id)
    ON CONFLICT (channel_id, user_id) DO NOTHING;
  END IF;

  RETURN v_channel_id;
END;
$$;

GRANT EXECUTE ON FUNCTION upsert_branch_channel(UUID, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION upsert_branch_channel(UUID, TEXT, UUID) TO anon;

-- ── BLOCK 3: Create upsert_task_channel function ───────────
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
  SELECT id INTO v_channel_id
  FROM channels
  WHERE task_id = p_task_id
  LIMIT 1;

  IF v_channel_id IS NULL THEN
    INSERT INTO channels (name, task_id, branch_id, is_branch_group, is_pinned, description, created_by)
    VALUES (p_task_title, p_task_id, p_branch_id, FALSE, FALSE, 'Task: ' || p_task_title, p_created_by)
    RETURNING id INTO v_channel_id;
  END IF;

  INSERT INTO channel_members (channel_id, user_id)
  SELECT v_channel_id, kta.user_id
  FROM kanban_task_assignees kta
  WHERE kta.task_id = p_task_id
  ON CONFLICT (channel_id, user_id) DO NOTHING;

  IF p_created_by IS NOT NULL THEN
    INSERT INTO channel_members (channel_id, user_id)
    VALUES (v_channel_id, p_created_by)
    ON CONFLICT (channel_id, user_id) DO NOTHING;
  END IF;

  RETURN v_channel_id;
END;
$$;

GRANT EXECUTE ON FUNCTION upsert_task_channel(UUID, TEXT, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION upsert_task_channel(UUID, TEXT, UUID, UUID) TO anon;

-- ── BLOCK 4: Create get_user_branch_channel function ───────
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
  -- Check profiles.branch_id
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

  IF v_branch_id IS NULL OR v_branch_name IS NULL THEN
    RETURN NULL;
  END IF;

  v_channel_id := upsert_branch_channel(v_branch_id, v_branch_name, p_user_id);
  RETURN v_channel_id;
END;
$$;

GRANT EXECUTE ON FUNCTION get_user_branch_channel(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION get_user_branch_channel(UUID) TO anon;

-- ── BLOCK 5: Bootstrap existing data ───────────────────────
SELECT upsert_branch_channel(id, name, NULL)
FROM kanban_branches;

SELECT upsert_task_channel(kt.id, kt.title, kt.branch_id, kt.created_by)
FROM kanban_tasks kt
WHERE kt.status != 'archived';

-- ── BLOCK 6: Verify ────────────────────────────────────────
SELECT
  (SELECT COUNT(*) FROM channels WHERE is_branch_group = TRUE) AS branch_channels,
  (SELECT COUNT(*) FROM channels WHERE task_id IS NOT NULL)     AS task_channels,
  (SELECT COUNT(*) FROM channel_members)                        AS memberships;
