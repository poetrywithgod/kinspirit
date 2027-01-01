-- STEP 111: ended calls stop showing as going on.
-- Run once in the Supabase SQL Editor (New query, paste, Run), after step-110. Safe to run again.

-- "Still here" now means heard from in the last 90 seconds (was 150). The app reports every 25 seconds.
create or replace function public._call_live(cid_ uuid)
returns int language sql security definer set search_path = public stable as $$
  select count(distinct a.user_id)::int from public.call_attendance a
   where a.cid = cid_ and a.left_at is null and a.last_seen > now() - interval '90 seconds';
$$;

-- Closes any call nobody is in, including ones whose caller never managed to report.
create or replace function public._call_close_stale(cid_ uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public._call_live(cid_) > 0 then return; end if;
  update public.messages m
     set call_status = case when m.call_answered_at is null then 'missed' else 'ended' end,
         call_ended_at = coalesce((select max(coalesce(a.left_at, a.last_seen)) from public.call_attendance a where a.call_id = m.id), now()),
         updated_at = now()
   where m.conversation_id = cid_ and m.kind = 'call' and m.call_status in ('ringing', 'answered')
     and m.created_at < now() - interval '60 seconds';
end;
$$;

-- "I left". A one-to-one call ends when either person leaves; a group call when the last one does.
create or replace function public.call_leave(cid uuid)
returns void language plpgsql security definer set search_path = public as $$
#variable_conflict use_variable
declare me uuid := auth.uid(); n int; direct boolean;
begin
  if me is null then return; end if;
  perform pg_advisory_xact_lock(hashtext(cid::text));
  update public.call_attendance a set left_at = now(), last_seen = now()
   where a.cid = cid and a.user_id = me and a.left_at is null;
  if not found then return; end if;
  n := public._call_live(cid);
  direct := exists (select 1 from public.conversations c where c.id = cid and c.kind = 'direct');
  if n > (case when direct then 1 else 0 end) then return; end if;
  update public.messages m
     set call_status = case when m.call_answered_at is null then 'missed' else 'ended' end, call_ended_at = now(), updated_at = now()
   where m.conversation_id = cid and m.kind = 'call'
     -- still ringing with the caller waiting in it: leave it ringing
     and (m.call_status = 'answered' or (m.call_status = 'ringing' and n = 0));
end;
$$;

-- Hang up. Same rules as before, and a one-to-one call is now empty at once.
create or replace function public.end_call(mid uuid, failed boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare conv uuid;
begin
  update public.messages m
     set call_status = case when m.call_status = 'ringing' and failed then 'cancelled'
                            when m.call_status = 'ringing' then 'missed' else 'ended' end,
         call_ended_at = now(), updated_at = now()
   where m.id = mid and m.kind = 'call' and m.call_status in ('ringing', 'answered')
     and public.is_member(m.conversation_id)
     and (exists (select 1 from public.conversations c where c.id = m.conversation_id and c.kind = 'direct')
          or (m.sender_id = auth.uid() and m.call_status = 'ringing'))
  returning m.conversation_id into conv;
  if conv is not null and exists (select 1 from public.conversations c where c.id = conv and c.kind = 'direct') then
    update public.call_attendance a set left_at = now() where a.cid = conv and a.left_at is null;
  end if;
end;
$$;

-- A host ends a group call or meeting for everyone.
create or replace function public.call_end_all(cid uuid)
returns void language plpgsql security definer set search_path = public as $$
#variable_conflict use_variable
begin
  if auth.uid() is null or not exists (select 1 from public.call_info(cid) i where i.role = 'host') then
    raise exception 'not allowed';
  end if;
  perform pg_advisory_xact_lock(hashtext(cid::text));
  update public.call_attendance a set left_at = now() where a.cid = cid and a.left_at is null;
  update public.messages m
     set call_status = case when m.call_answered_at is null then 'missed' else 'ended' end, call_ended_at = now(), updated_at = now()
   where m.conversation_id = cid and m.kind = 'call' and m.call_status in ('ringing', 'answered');
end;
$$;
revoke all on function public.call_end_all(uuid) from public, anon;
grant execute on function public.call_end_all(uuid) to authenticated;

-- Tidy up the calls that are stuck on "Call in progress" right now.
update public.messages m
   set call_status = case when m.call_answered_at is null then 'missed' else 'ended' end,
       call_ended_at = coalesce(m.call_ended_at, (select max(coalesce(a.left_at, a.last_seen)) from public.call_attendance a where a.call_id = m.id), m.call_answered_at, m.created_at),
       updated_at = now()
 where m.kind = 'call' and m.call_status in ('ringing', 'answered')
   and m.created_at < now() - interval '60 seconds'
   and public._call_live(m.conversation_id) = 0;

notify pgrst, 'reload schema';
