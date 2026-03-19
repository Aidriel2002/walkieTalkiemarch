# Walkie App — v2

React Native (Expo) app with Supabase auth, EULA, SOS emergency alerts, and task-based channels.

## Setup

```bash
npm install
npx expo start --clear
```

## New in v2

### 1. Run the SQL Migration
Open `supabase_migration.sql` in your **Supabase SQL Editor** and run it. It creates:
- `eula_acceptances` — tracks which users have accepted the EULA
- `channels` — task-based group chat channels
- `channel_members` — users assigned to each channel
- `sos_alerts` — emergency SOS events with location

Also make sure your `profiles` table has a `branch_id` column:
```sql
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS branch_id UUID REFERENCES kanban_branches(id) ON DELETE SET NULL;
```

### 2. EULA Flow
After login, users are redirected to the EULA screen before accessing their dashboard.
- Must scroll to the bottom before "Accept" is enabled
- Declining logs the user out and records the refusal
- Acceptance is stored in `eula_acceptances` per user per version
- Re-prompts automatically if a new EULA version is released (update `EULA_VERSION` in `hooks/use-auth.tsx`)

### 3. SOS Button
- Appears in the top-right corner of **every screen** when logged in
- Requires **3 taps within 2 seconds** to trigger (prevents accidental activation)
- Visual dot counter shows progress (● ● ●)
- On trigger:
  1. Requests GPS location permission
  2. Gets current coordinates + reverse-geocoded address
  3. Inserts a record into `sos_alerts`
  4. Inserts notifications for all admins + branch members
  5. Shows confirmation modal with status

### 4. Channels
- Created by admins tied to Kanban tasks
- Staff see their assigned channels on the dashboard
- Channel members are automatically populated from `kanban_task_assignees`

## Project Structure

```
app/
  _layout.tsx          — Root layout: EULA guard + global SOS button
  (auth)/login.tsx     — Login screen
  (eula)/index.tsx     — EULA / Terms of Service screen
  (admin)/dashboard.tsx — Admin: shows live SOS alerts + channels
  (staff)/dashboard.tsx — Staff: shows assigned channels + schedule
components/
  SosButton.tsx        — Global SOS button (triple-tap trigger)
hooks/
  use-auth.tsx         — Auth + EULA state
lib/
  supabase.ts          — Supabase client + all type definitions
```

## EULA Version Bumping
To show the EULA again to all users after a policy change:
1. Open `hooks/use-auth.tsx`
2. Change `const EULA_VERSION = "1.0"` to `"1.1"` (or whatever version)
3. Users who haven't accepted the new version will be redirected to the EULA screen on next login

## SOS Notification Table
The SOS feature tries to insert into a `notifications` table. If you don't have one, create it:
```sql
CREATE TABLE IF NOT EXISTS notifications (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  type       TEXT,
  title      TEXT,
  message    TEXT,
  data       JSONB,
  read       BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "notif_own" ON notifications FOR ALL USING (auth.uid() = user_id);
```
