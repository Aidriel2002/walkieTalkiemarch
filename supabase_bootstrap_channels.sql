-- ============================================================
-- Bootstrap channels v2 — handles BOTH kanban_branch_members
-- AND profiles.branch_id as sources of branch membership.
-- Run this ONCE after supabase_migration_v2.sql
-- ============================================================

-- 1. Create branch group channels for every branch
INSERT INTO channels (name, branch_id, is_branch_group, is_pinned, description)
SELECT b.name, b.id, TRUE, TRUE, 'Branch group for ' || b.name
FROM kanban_branches b
WHERE NOT EXISTS (
  SELECT 1 FROM channels c WHERE c.branch_id = b.id AND c.is_branch_group = TRUE
) ON CONFLICT DO NOTHING;

-- 2a. Add members from kanban_branch_members
INSERT INTO channel_members (channel_id, user_id)
SELECT c.id, bm.user_id
FROM channels c
JOIN kanban_branch_members bm ON bm.branch_id = c.branch_id
WHERE c.is_branch_group = TRUE
ON CONFLICT (channel_id, user_id) DO NOTHING;

-- 2b. Add staff whose profiles.branch_id matches
INSERT INTO channel_members (channel_id, user_id)
SELECT c.id, p.id
FROM channels c
JOIN profiles p ON p.branch_id = c.branch_id
WHERE c.is_branch_group = TRUE AND p.status = 'approved'
ON CONFLICT (channel_id, user_id) DO NOTHING;

-- 3. Create task channels
INSERT INTO channels (name, task_id, branch_id, is_branch_group, is_pinned, description, created_by)
SELECT kt.title, kt.id, kt.branch_id, FALSE, FALSE, 'Task channel: ' || kt.title, kt.created_by
FROM kanban_tasks kt
WHERE kt.status != 'archived'
  AND NOT EXISTS (SELECT 1 FROM channels c WHERE c.task_id = kt.id)
  AND EXISTS (SELECT 1 FROM kanban_task_assignees kta WHERE kta.task_id = kt.id)
ON CONFLICT DO NOTHING;

-- 4. Add task assignees
INSERT INTO channel_members (channel_id, user_id)
SELECT c.id, kta.user_id FROM channels c
JOIN kanban_task_assignees kta ON kta.task_id = c.task_id
WHERE c.task_id IS NOT NULL
ON CONFLICT (channel_id, user_id) DO NOTHING;

-- 5. Add task creators
INSERT INTO channel_members (channel_id, user_id)
SELECT c.id, kt.created_by FROM channels c
JOIN kanban_tasks kt ON kt.id = c.task_id
WHERE c.task_id IS NOT NULL AND kt.created_by IS NOT NULL
ON CONFLICT (channel_id, user_id) DO NOTHING;

-- Verify results
SELECT 'Branch channels' AS type, COUNT(*)::text AS count FROM channels WHERE is_branch_group = TRUE
UNION ALL SELECT 'Task channels', COUNT(*)::text FROM channels WHERE task_id IS NOT NULL
UNION ALL SELECT 'Total memberships', COUNT(*)::text FROM channel_members;
