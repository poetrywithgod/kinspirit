-- STEP 97: calls move from LiveKit to Agora.
-- Run this whole file once in the Supabase SQL Editor (New query, paste, Run). It is safe to run again.

-- Remembers "microphones locked" for a call, because Agora (unlike LiveKit) has nowhere to keep it.
-- Only the agora-token Edge Function (service key) touches this table: nobody can read or write it from the app.
create table if not exists public.call_locks (
  cid        uuid primary key,
  locked     boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.call_locks enable row level security;   -- no policies on purpose

-- The admin minutes meter keeps its database names (livekit_*), but now counts Agora minutes.
-- Agora's free allowance is 10,000 minutes a month, so move the old default (5,000) up, unless you set your own number.
update public.livekit_settings set monthly_limit = 10000 where id = 1 and monthly_limit = 5000;
