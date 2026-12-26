-- Kinspirit step 106: history for new group members, and video calls.
-- Run once in the Supabase SQL Editor. Safe to run again.

-- ============ 1. NEW GROUP MEMBERS SEE THE LAST 200 MESSAGES ============
-- history_from is null for everyone already in a chat (they keep seeing everything).
alter table public.conversation_members add column if not exists history_from timestamptz;

create or replace function public._set_history_from()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.history_from := null;
  if exists (select 1 from public.conversations c where c.id = new.conversation_id and c.kind = 'group') then
    -- the time of the 200th newest message; null (fewer than 200) means the whole chat
    select m.created_at into new.history_from
      from public.messages m
     where m.conversation_id = new.conversation_id and m.kind <> 'system'
     order by m.created_at desc
    offset 199 limit 1;
  end if;
  return new;
end;
$$;
drop trigger if exists members_history_from on public.conversation_members;
create trigger members_history_from before insert on public.conversation_members
  for each row execute function public._set_history_from();

create or replace function public.my_history_from(cid uuid)
returns timestamptz language sql security definer set search_path = public stable as $$
  select m.history_from from public.conversation_members m where m.conversation_id = cid and m.user_id = auth.uid();
$$;
revoke all on function public.my_history_from(uuid) from public, anon;
grant execute on function public.my_history_from(uuid) to authenticated;

drop policy if exists "members read messages" on public.messages;
create policy "members read messages" on public.messages for select
  using (public.is_member(conversation_id)
         and created_at >= coalesce(public.my_history_from(conversation_id), '-infinity'::timestamptz));

-- ============ 2. VIDEO CALLS ============
alter table public.messages add column if not exists call_video boolean not null default false;

-- The person who started a call marks it as a video call, so the other phone says so and opens the camera.
create or replace function public.call_set_video(mid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  update public.messages set call_video = true, updated_at = now()
   where id = mid and kind = 'call' and sender_id = auth.uid();
end;
$$;

-- Who is in the running call right now (for the floating bar).
create or replace function public.call_present(cid uuid)
returns table (user_id uuid, username text, avatar_url text)
language sql security definer set search_path = public stable as $$
  select p.id, p.username::text, p.avatar_url::text
    from public.profiles p
   where exists (select 1 from public.call_info($1))
     and p.id in (select a.user_id from public.call_attendance a
                   where a.cid = $1 and a.left_at is null and a.last_seen > now() - interval '150 seconds')
   limit 12;
$$;

do $$
declare f text;
begin
  foreach f in array array['call_set_video(uuid)', 'call_present(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
