-- STEP 105: one lasting link per call, one call at a time per chat, names in calls, call summaries.
-- Run this whole file once in the Supabase SQL Editor (New query, paste, Run). It is safe to run again.
-- Run it AFTER schema.sql, step-79 and step-97. (If you ever run schema.sql again, run this file again after it.)

-- ============ 1. WHO IS / WAS IN A CALL ============
create table if not exists public.call_attendance (
  id        bigint generated always as identity primary key,
  cid       uuid not null,                                              -- chat or meeting
  call_id   uuid references public.messages (id) on delete cascade,     -- the call in the chat (none for meetings)
  user_id   uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  left_at   timestamptz
);
create index if not exists call_attendance_cid_idx on public.call_attendance (cid, last_seen desc);
create index if not exists call_attendance_call_idx on public.call_attendance (call_id);
alter table public.call_attendance enable row level security;   -- closed: the app only uses the functions below
revoke all on public.call_attendance from anon, authenticated;

-- "Still here" means: not left, and heard from in the last 150 seconds (the app reports every 25 seconds).
create or replace function public._call_live(cid_ uuid)
returns int language sql security definer set search_path = public stable as $$
  select count(distinct a.user_id)::int from public.call_attendance a
   where a.cid = cid_ and a.left_at is null and a.last_seen > now() - interval '150 seconds';
$$;

-- Closes calls everybody has dropped out of (phone died, app killed). Only calls the new app took part in.
create or replace function public._call_close_stale(cid_ uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public._call_live(cid_) > 0 then return; end if;
  update public.messages m
     set call_status = case when m.call_answered_at is null then 'missed' else 'ended' end,
         call_ended_at = (select max(coalesce(a.left_at, a.last_seen)) from public.call_attendance a where a.call_id = m.id),
         updated_at = now()
   where m.conversation_id = cid_ and m.kind = 'call' and m.call_status in ('ringing', 'answered')
     and m.created_at < now() - interval '60 seconds'
     and exists (select 1 from public.call_attendance a where a.call_id = m.id and a.user_id = m.sender_id);
end;
$$;

-- The app says "I am in this call". Returns how many people are in it.
create or replace function public.call_beat(cid uuid)
returns int language plpgsql security definer set search_path = public as $$
#variable_conflict use_variable
declare me uuid := auth.uid(); mid uuid; aid bigint; n int;
begin
  if me is null or not exists (select 1 from public.call_info(cid)) then raise exception 'not allowed'; end if;
  perform pg_advisory_xact_lock(hashtext(cid::text));
  perform public._call_close_stale(cid);
  select m.id into mid from public.messages m
   where m.conversation_id = cid and m.kind = 'call'
     and (
       (m.call_status in ('ringing', 'answered') and m.created_at > now() - interval '60 seconds')
       or exists (select 1 from public.call_attendance a where a.call_id = m.id and a.left_at is null and a.last_seen > now() - interval '150 seconds')
     )
   order by m.created_at desc limit 1;
  select a.id into aid from public.call_attendance a
   where a.cid = cid and a.user_id = me and a.left_at is null and a.last_seen > now() - interval '150 seconds'
   order by a.id desc limit 1;
  if aid is null then
    insert into public.call_attendance (cid, call_id, user_id) values (cid, mid, me);
  else
    update public.call_attendance a set last_seen = now(), call_id = coalesce(a.call_id, mid) where a.id = aid;
  end if;
  n := public._call_live(cid);
  -- Two people are in it, however they got there (ring, "Join" strip or link): the call was answered.
  if n > 1 and mid is not null then
    update public.messages m
       set call_status = 'answered', call_answered_at = coalesce(m.call_answered_at, now()), call_ended_at = null, updated_at = now()
     where m.id = mid and m.call_status in ('ringing', 'missed');
  end if;
  return n;
end;
$$;

-- The app says "I left". When the last person leaves a group call, it is closed with its real end time.
create or replace function public.call_leave(cid uuid)
returns void language plpgsql security definer set search_path = public as $$
#variable_conflict use_variable
declare me uuid := auth.uid();
begin
  if me is null then return; end if;
  perform pg_advisory_xact_lock(hashtext(cid::text));
  update public.call_attendance a set left_at = now(), last_seen = now()
   where a.cid = cid and a.user_id = me and a.left_at is null;
  if not found or public._call_live(cid) > 0 then return; end if;
  update public.messages m
     set call_status = case when m.call_answered_at is null then 'missed' else 'ended' end, call_ended_at = now(), updated_at = now()
   where m.conversation_id = cid and m.kind = 'call' and m.call_status in ('ringing', 'answered')
     and exists (select 1 from public.call_attendance a where a.call_id = m.id and a.user_id = m.sender_id)
     and exists (select 1 from public.conversations c where c.id = m.conversation_id and c.kind <> 'direct');
end;
$$;

-- Is a call running in this chat right now?
create or replace function public.call_ongoing(cid uuid)
returns table (call_id uuid, count int)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_variable
declare n int;
begin
  if auth.uid() is null or not exists (select 1 from public.call_info(cid)) then return; end if;
  perform public._call_close_stale(cid);
  n := public._call_live(cid);
  if n = 0 then return; end if;
  return query select (select a.call_id from public.call_attendance a
    where a.cid = cid and a.call_id is not null and a.left_at is null and a.last_seen > now() - interval '150 seconds'
    order by a.id desc limit 1), n;
end;
$$;

-- Names and photos of everyone who can be in this call, so nobody shows as "Guest".
create or replace function public.call_roster(cid uuid)
returns table (user_id uuid, username text, avatar_url text)
language sql security definer set search_path = public stable as $$
  select p.id, p.username::text, p.avatar_url::text
    from public.profiles p
   where exists (select 1 from public.call_info($1))
     and p.id in (
       select m.user_id from public.conversation_members m where m.conversation_id = $1
       union select i.user_id from public.call_invites i where i.conversation_id = $1 and i.created_at > now() - interval '24 hours'
       union select mt.host_id from public.meetings mt where mt.id = $1
       union select mi.user_id from public.meeting_invites mi where mi.meeting_id = $1
       union select a.user_id from public.call_attendance a where a.cid = $1 and a.last_seen > now() - interval '24 hours'
     );
$$;

-- Who joined a finished (or running) call, for the call details sheet.
create or replace function public.call_summary(mid uuid)
returns table (user_id uuid, username text, avatar_url text, joined_at timestamptz, seconds int)
language sql security definer set search_path = public stable as $$
  select a.user_id, p.username::text, p.avatar_url::text, min(a.joined_at),
         sum(greatest(0, extract(epoch from (coalesce(a.left_at, a.last_seen) - a.joined_at))))::int
    from public.messages m
    join public.call_attendance a on a.call_id = m.id
    join public.profiles p on p.id = a.user_id
   where m.id = $1 and public.is_member(m.conversation_id)
   group by a.user_id, p.username, p.avatar_url
   order by min(a.joined_at);
$$;

-- ============ 2. ONE CALL AT A TIME ============
-- Starting a call while one is running returns the running one (mine = false): the app joins it and nobody is rung again.
create or replace function public.start_call(cid uuid)
returns table (id uuid, mine boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare me uuid := auth.uid(); mid uuid; snd uuid; other uuid; c text;
begin
  if me is null or not public.is_member(cid) then raise exception 'not allowed'; end if;
  select kind into c from public.conversations where conversations.id = cid;
  if c = 'direct' then
    select user_id into other from public.conversation_members
     where conversation_id = cid and user_id <> me limit 1;
    if other is not null and public.is_blocked_between(me, other) then
      raise exception 'cannot call this person right now';
    end if;
  end if;
  perform pg_advisory_xact_lock(hashtext(cid::text)); -- two people pressing Call at the same moment take turns
  perform public._call_close_stale(cid);
  select m.id into mid from public.messages m
   where m.conversation_id = cid and m.kind = 'call'
     and exists (select 1 from public.call_attendance a where a.call_id = m.id and a.user_id <> me
                  and a.left_at is null and a.last_seen > now() - interval '150 seconds')
   order by m.created_at desc limit 1;
  if mid is not null then
    return query select mid, false;
    return;
  end if;
  select m.id, m.sender_id into mid, snd from public.messages m
   where m.conversation_id = cid and m.kind = 'call' and m.call_status = 'ringing'
     and m.created_at > now() - interval '45 seconds'
   order by m.created_at desc limit 1;
  if mid is null then
    insert into public.messages (conversation_id, sender_id, body, kind, call_status)
    values (cid, me, 'Call', 'call', 'ringing') returning messages.id into mid;
    snd := me;
  end if;
  return query select mid, snd = me;
end;
$$;

-- ============ 3. CALL LINKS THAT DO NOT CHANGE OR RUN OUT ============
-- One link per chat, the same every time it is copied or shared. ("fresh" is ignored, so old app versions cannot change it.)
create or replace function public.call_link_make(cid uuid, fresh boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if auth.uid() is null or not public.is_member(cid) then raise exception 'link_members_only'; end if;
  c := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12) || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  insert into public.call_links (conversation_id, code, created_by, expires_at)
  values (cid, c, auth.uid(), now() + interval '100 years')
  on conflict (conversation_id) do update set expires_at = excluded.expires_at
  returning code into c;
  return c;
end;
$$;
update public.call_links set expires_at = now() + interval '100 years';

-- A meeting link now works until 24 hours after the planned end (it was 3), and for as long as people are still in it.
create or replace function public.meeting_state(mid uuid)
returns text language sql security definer set search_path = public stable as $$
  select case
    when m.cancelled_at is not null then 'cancelled'
    when now() < m.starts_at - interval '10 minutes' then 'upcoming'
    when now() < m.starts_at + make_interval(mins => m.duration_min) + interval '24 hours' or public._call_live(m.id) > 0 then 'open'
    else 'ended' end
  from public.meetings m where m.id = mid;
$$;

-- ============ 4. WHO MAY CALL WHAT ============
revoke all on function public._call_live(uuid) from public, anon, authenticated;
revoke all on function public._call_close_stale(uuid) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['call_beat(uuid)', 'call_leave(uuid)', 'call_ongoing(uuid)', 'call_roster(uuid)', 'call_summary(uuid)', 'start_call(uuid)', 'call_link_make(uuid, boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
