-- Kinspirit database setup. Paste ALL of this into the Supabase dashboard:
-- SQL Editor > New query > paste > Run. It is safe to run more than once,
-- so run the whole file again whenever a new version of the app asks for it.
--
-- HOW THIS FILE IS BUILT: every table, column, constraint and function is defined ONCE, in its
-- final form, in dependency order. Older versions of this file defined some of them several
-- times (for example "messages_kind_check" was first created with a short list and widened
-- later). On a database that already held image / video / file messages, the first, shorter
-- version failed on the existing rows. That cannot happen any more.

-- 1. Profiles: one row per person -------------------------------------------
create table if not exists public.profiles (
  id             uuid primary key references auth.users (id) on delete cascade,
  username       text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  phone          text,
  phone_verified boolean not null default false,
  avatar_url     text,
  created_at     timestamptz not null default now()
);
-- Can people who have my phone number find me? (switch in Settings)
alter table public.profiles add column if not exists discoverable boolean not null default true;

alter table public.profiles enable row level security;

drop policy if exists "signed-in users can read profiles" on public.profiles;
create policy "signed-in users can read profiles"
  on public.profiles for select to authenticated using (true);

drop policy if exists "users create their own profile" on public.profiles;
create policy "users create their own profile"
  on public.profiles for insert to authenticated with check (auth.uid() = id);

drop policy if exists "users edit their own profile" on public.profiles;
create policy "users edit their own profile"
  on public.profiles for update to authenticated
  using (auth.uid() = id) with check (auth.uid() = id);

-- Newer Supabase projects do not hand out table access automatically, so grant it explicitly.
grant usage on schema public to authenticated;

-- Other people can see a username and photo, but NEVER a phone number.
revoke all on public.profiles from anon;
revoke select on public.profiles from authenticated;
grant select (id, username, avatar_url, created_at) on public.profiles to authenticated;

-- People may never set phone_verified themselves; only the server can.
revoke insert, update on public.profiles from authenticated;
grant insert (id, username, phone, avatar_url) on public.profiles to authenticated;
grant update (id, username, phone, avatar_url) on public.profiles to authenticated;

-- Usernames can be changed, but only once every 30 days (and never to a reserved name).
alter table public.profiles add column if not exists username_changed_at timestamptz;

create or replace function public.guard_username_change()
returns trigger
language plpgsql
as $$
begin
  if new.username is distinct from old.username then
    if lower(new.username) = any (array['admin','kinspirit','support','help','root']) then
      raise exception 'username_reserved';
    end if;
    if old.username_changed_at is not null and old.username_changed_at > now() - interval '30 days' then
      raise exception 'username_recently_changed';
    end if;
    new.username_changed_at := now();
  end if;
  return new;
end;
$$;

-- When can I change my username again? Null means: now.
create or replace function public.username_locked_until()
returns timestamptz
language sql
security definer
set search_path = public
stable
as $$
  select case when username_changed_at > now() - interval '30 days'
              then username_changed_at + interval '30 days' end
  from public.profiles where id = auth.uid();
$$;

-- One-time reset (runs once, however often this file is re-run): everybody starts the new 30-day rule fresh.
create table if not exists public.schema_flags (name text primary key, done_at timestamptz not null default now());
alter table public.schema_flags enable row level security;
do $$
begin
  if not exists (select 1 from public.schema_flags where name = 'username_reset_30d') then
    update public.profiles set username_changed_at = null where username_changed_at is not null;
    insert into public.schema_flags (name) values ('username_reset_30d');
  end if;
end $$;

drop trigger if exists profiles_guard_username on public.profiles;
create trigger profiles_guard_username
  before update on public.profiles
  for each row execute function public.guard_username_change();

-- 2. Username check ----------------------------------------------------------
create or replace function public.username_available(u text)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select lower(u) <> all (array['admin','kinspirit','support','help','root'])
     and not exists (select 1 from public.profiles where username = lower(u));
$$;

-- 3. Profile photos ----------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do nothing;

drop policy if exists "avatars are public" on storage.objects;
create policy "avatars are public"
  on storage.objects for select using (bucket_id = 'avatars');

drop policy if exists "users upload their own avatar" on storage.objects;
create policy "users upload their own avatar"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "users replace their own avatar" on storage.objects;
create policy "users replace their own avatar"
  on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- 4. Tables ---------------------------------------------------------------------
create table if not exists public.contacts (
  owner      uuid not null references public.profiles (id) on delete cascade,
  contact_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner, contact_id),
  check (owner <> contact_id)
);

create table if not exists public.conversations (
  id              uuid primary key default gen_random_uuid(),
  kind            text not null default 'direct' check (kind in ('direct', 'group')),
  title           text,
  created_by      uuid references public.profiles (id) on delete set null,
  direct_key      text unique,
  last_message_at timestamptz not null default now(),
  created_at      timestamptz not null default now()
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  role            text not null default 'member' check (role in ('admin', 'member')),
  joined_at       timestamptz not null default now(),
  last_read_at    timestamptz not null default now(),
  last_delivered_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
alter table public.conversation_members add column if not exists last_delivered_at timestamptz not null default now();
create index if not exists conversation_members_user_idx on public.conversation_members (user_id);

create table if not exists public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id       uuid not null references public.profiles (id) on delete cascade,
  body            text not null check (char_length(body) between 1 and 4000),
  created_at      timestamptz not null default now()
);

-- Every message column, added once (safe on both new and existing databases).
alter table public.messages add column if not exists kind             text not null default 'text';
alter table public.messages add column if not exists file_path        text;
alter table public.messages add column if not exists file_name        text;
alter table public.messages add column if not exists file_size        integer;
alter table public.messages add column if not exists duration         integer;
alter table public.messages add column if not exists file_type        text;  -- original format, e.g. application/pdf
alter table public.messages add column if not exists media_w          integer;
alter table public.messages add column if not exists media_h          integer;
alter table public.messages add column if not exists reply_to         uuid references public.messages (id) on delete set null;
alter table public.messages add column if not exists edited_at        timestamptz;
alter table public.messages add column if not exists deleted_at       timestamptz;
alter table public.messages add column if not exists updated_at       timestamptz not null default now();
alter table public.messages add column if not exists call_status      text
  check (call_status in ('ringing', 'answered', 'declined', 'missed', 'ended', 'cancelled'));
alter table public.messages add column if not exists call_ringing_at  timestamptz; -- the other phone has been reached
alter table public.messages add column if not exists call_answered_at timestamptz;
alter table public.messages add column if not exists call_ended_at    timestamptz;
alter table public.messages add column if not exists file_removed_at  timestamptz; -- server copy cleaned up (see cleanup-files)

-- Message rules, defined ONCE in their final form.
-- "not valid" means old rows are not re-checked (so an older row can never block this script),
-- while every NEW or EDITED message is still checked.
alter table public.messages drop constraint if exists messages_kind_check;
alter table public.messages add constraint messages_kind_check
  check (kind in ('text', 'audio', 'voice', 'call', 'image', 'video', 'file', 'sticker', 'system')) not valid;

alter table public.messages drop constraint if exists messages_audio_check;
alter table public.messages add constraint messages_audio_check
  check (kind in ('text', 'call', 'sticker', 'system') or file_removed_at is not null
         or (file_path is not null and file_path like conversation_id::text || '/%')) not valid;

create index if not exists messages_conversation_idx on public.messages (conversation_id, created_at desc);
create index if not exists messages_updated_idx on public.messages (conversation_id, updated_at);
create index if not exists messages_expiring_idx on public.messages (created_at) where file_path is not null;
create index if not exists messages_ringing_idx on public.messages (created_at) where call_status = 'ringing';

-- Audio files: remember who has saved a file, so the server copy is removed only after everyone has it.
create table if not exists public.message_downloads (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  primary key (message_id, user_id)
);

-- Block and report.
create table if not exists public.blocks (
  blocker    uuid not null references public.profiles (id) on delete cascade,
  blocked    uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked)
);

create table if not exists public.reports (
  id              uuid primary key default gen_random_uuid(),
  reporter        uuid not null references public.profiles (id) on delete cascade,
  reported        uuid not null references public.profiles (id) on delete cascade,
  conversation_id uuid,
  message_id      uuid,
  reason          text not null,
  created_at      timestamptz not null default now()
);
-- Reports are read by you in the Supabase Table Editor (reports table).

-- Push notifications: one row per phone/browser that wants pings.
create table if not exists public.push_subscriptions (
  endpoint   text primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

-- Where the server should send "new message" pings (filled in once, see the setup steps).
create table if not exists public.push_config (
  id     integer primary key default 1 check (id = 1),
  url    text,
  secret text
);
alter table public.push_config add column if not exists cleanup_url text;

-- Reactions: one per person per message.
create table if not exists public.message_reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  emoji      text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

-- Contact sync: how many numbers each person has looked up today (a limit against scraping).
create table if not exists public.phone_lookups (
  user_id uuid not null references public.profiles (id) on delete cascade,
  at      timestamptz not null default now(),
  n       integer not null
);
create index if not exists phone_lookups_user_idx on public.phone_lookups (user_id, at);

alter table public.contacts             enable row level security;
alter table public.conversations        enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages             enable row level security;
alter table public.message_downloads    enable row level security;
alter table public.blocks               enable row level security;
alter table public.reports              enable row level security;
alter table public.push_subscriptions   enable row level security;
alter table public.push_config          enable row level security;
alter table public.message_reactions    enable row level security;
alter table public.phone_lookups        enable row level security;

-- The app reaches these tables only through the functions below (messages: read + send, see section 6).
revoke all on public.contacts             from anon, authenticated;
revoke all on public.conversations        from anon, authenticated;
revoke all on public.conversation_members from anon, authenticated;
revoke all on public.messages             from anon, authenticated;
revoke all on public.message_downloads    from anon, authenticated;
revoke all on public.blocks               from anon, authenticated;
revoke all on public.reports              from anon, authenticated;
revoke all on public.push_subscriptions   from anon, authenticated;
revoke all on public.push_config          from anon, authenticated;
revoke all on public.message_reactions    from anon, authenticated;
revoke all on public.phone_lookups        from anon, authenticated;

-- 5. Helper checks -------------------------------------------------------------
-- Am I a member of this conversation?
create or replace function public.is_member(cid uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.conversation_members m
    where m.conversation_id = cid and m.user_id = auth.uid()
  );
$$;

-- Has either person blocked the other? (internal only)
create or replace function public.is_blocked_between(a uuid, b uuid)
returns boolean language sql security definer set search_path = public stable as $$
  select exists (select 1 from public.blocks
    where (blocker = a and blocked = b) or (blocker = b and blocked = a));
$$;

-- 6. Messages: access, triggers ---------------------------------------------------
-- Members can read, and can send as themselves.
grant select on public.messages to authenticated;
grant insert (id, conversation_id, sender_id, body, kind, file_path, file_name, file_size,
              duration, reply_to, file_type, media_w, media_h)
  on public.messages to authenticated;

drop policy if exists "members read messages" on public.messages;
create policy "members read messages"
  on public.messages for select to authenticated
  using (public.is_member(conversation_id));

drop policy if exists "members send messages" on public.messages;
create policy "members send messages"
  on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.is_member(conversation_id));

-- Keep the conversation's "last message" time fresh.
create or replace function public.touch_conversation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.conversations set last_message_at = new.created_at where id = new.conversation_id;
  return new;
end;
$$;
drop trigger if exists messages_touch_conversation on public.messages;
create trigger messages_touch_conversation
  after insert on public.messages
  for each row execute function public.touch_conversation();

-- A blocked sender is not told; the message just never reaches the other person.
-- Spam guard: no more than 40 messages in 30 seconds.
create or replace function public.messages_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare other uuid; c text;
begin
  if (select count(*) from public.messages where sender_id = new.sender_id
        and created_at > now() - interval '30 seconds') >= 40 then
    raise exception 'slow down';
  end if;
  select kind into c from public.conversations where id = new.conversation_id;
  if c = 'direct' then
    select user_id into other from public.conversation_members
     where conversation_id = new.conversation_id and user_id <> new.sender_id limit 1;
    if other is not null then
      if exists (select 1 from public.blocks where blocker = new.sender_id and blocked = other) then
        raise exception 'you blocked this person';
      end if;
      if exists (select 1 from public.blocks where blocker = other and blocked = new.sender_id) then
        return null; -- silently dropped
      end if;
    end if;
  end if;
  return new;
end; $$;
drop trigger if exists messages_guard_trg on public.messages;
create trigger messages_guard_trg before insert on public.messages
  for each row execute function public.messages_guard();

-- 7. Files in chats (audio, photos, videos, documents) ----------------------------
-- Files wait on the server only until the receiver saves them on their device. Up to 50 MB.
insert into storage.buckets (id, name, public, file_size_limit)
values ('chat-files', 'chat-files', false, 52428800)
on conflict (id) do update set file_size_limit = 52428800, public = false;

drop policy if exists "members read chat files" on storage.objects;
create policy "members read chat files" on storage.objects for select to authenticated
  using (bucket_id = 'chat-files' and public.is_member(((storage.foldername(name))[1])::uuid));

drop policy if exists "members add chat files" on storage.objects;
create policy "members add chat files" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-files' and public.is_member(((storage.foldername(name))[1])::uuid));

drop policy if exists "members update chat files" on storage.objects;
create policy "members update chat files" on storage.objects for update to authenticated
  using (bucket_id = 'chat-files' and public.is_member(((storage.foldername(name))[1])::uuid));

drop policy if exists "members remove chat files" on storage.objects;
create policy "members remove chat files" on storage.objects for delete to authenticated
  using (bucket_id = 'chat-files' and public.is_member(((storage.foldername(name))[1])::uuid));

-- 8. People, contacts and one-to-one chats -----------------------------------------
-- Find people by the start of a username (at least 2 letters).
create or replace function public.search_profiles(q text)
returns table (id uuid, username text, avatar_url text)
language sql
security definer
set search_path = public
stable
as $$
  with s as (select lower(regexp_replace(coalesce(q, ''), '[^a-zA-Z0-9_]', '', 'g')) as t)
  select p.id, p.username, p.avatar_url
  from public.profiles p, s
  where length(s.t) >= 2 and p.id <> auth.uid() and starts_with(p.username, s.t)
  order by p.username
  limit 20;
$$;

create or replace function public.my_contacts()
returns table (id uuid, username text, avatar_url text)
language sql
security definer
set search_path = public
stable
as $$
  select p.id, p.username, p.avatar_url
  from public.contacts c join public.profiles p on p.id = c.contact_id
  where c.owner = auth.uid()
  order by p.username;
$$;

create or replace function public.add_contact(other uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if other is null or other = auth.uid() then raise exception 'invalid person'; end if;
  if not exists (select 1 from public.profiles where id = other) then raise exception 'person not found'; end if;
  insert into public.contacts (owner, contact_id) values (auth.uid(), other) on conflict do nothing;
end;
$$;

create or replace function public.remove_contact(other uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.contacts where owner = auth.uid() and contact_id = other;
$$;

-- Open (or create) the one-to-one chat with another person.
-- Not with someone who blocked you / whom you blocked, and no more than 30 new chats a day.
create or replace function public.start_direct_chat(other uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me  uuid := auth.uid();
  k   text;
  cid uuid;
begin
  if me is null then raise exception 'not signed in'; end if;
  if other is null or other = me then raise exception 'invalid person'; end if;
  if not exists (select 1 from public.profiles where id = other) then raise exception 'person not found'; end if;

  k := least(me::text, other::text) || ':' || greatest(me::text, other::text);
  select id into cid from public.conversations where direct_key = k;
  if cid is null then
    if public.is_blocked_between(me, other) then raise exception 'cannot message this person'; end if;
    if (select count(*) from public.conversations where created_by = me and kind = 'direct'
          and created_at > now() - interval '1 day') >= 30 then
      raise exception 'slow down';
    end if;
    insert into public.conversations (kind, created_by, direct_key)
    values ('direct', me, k)
    on conflict (direct_key) do nothing
    returning id into cid;
    if cid is null then select id into cid from public.conversations where direct_key = k; end if;
  end if;

  insert into public.conversation_members (conversation_id, user_id)
  values (cid, me), (cid, other)
  on conflict do nothing;

  insert into public.contacts (owner, contact_id) values (me, other) on conflict do nothing;
  return cid;
end;
$$;

-- 9. Chat list ----------------------------------------------------------------------
-- Newest first, with the last message and how many are unread.
-- Groups appear as soon as they are created, even before the first message.
-- Deleted messages show as "Message deleted", missed calls as such, files with an icon.
-- Group description and photo; per-person pinned chats.
alter table public.conversations add column if not exists description text;
alter table public.conversations add column if not exists cover_url text;
alter table public.conversation_members add column if not exists pinned_at timestamptz;

drop function if exists public.my_conversations();
create or replace function public.my_conversations()
returns table (
  id uuid, kind text, title text, last_message_at timestamptz,
  other_id uuid, other_username text, other_avatar text,
  last_body text, last_sender uuid, last_sender_name text, unread integer, mentioned boolean, pinned boolean
)
language sql
security definer
set search_path = public
stable
as $$
  select c.id, c.kind, c.title, c.last_message_at,
         o.user_id, p.username, coalesce(p.avatar_url, c.cover_url),
         coalesce(lm.body, 'Group created'), lm.sender_id, lp.username,
         (select count(*)::integer from public.messages m
           where m.conversation_id = c.id and m.sender_id <> auth.uid() and m.deleted_at is null
             and m.kind <> 'system' and coalesce(m.call_status, '') <> 'cancelled' and m.created_at > me.last_read_at),
         -- someone wrote @my_username in a message I have not read yet (groups)
         (c.kind = 'group' and exists (
           select 1 from public.messages x
           where x.conversation_id = c.id and x.sender_id <> auth.uid() and x.deleted_at is null
             and x.kind = 'text' and x.created_at > me.last_read_at
             and x.body ~* ('(^|[^a-z0-9_])@' || (select pr.username from public.profiles pr where pr.id = auth.uid()) || '([^a-z0-9_]|$)'))),
         (me.pinned_at is not null)
  from public.conversation_members me
  join public.conversations c on c.id = me.conversation_id
  left join lateral (
    select case when m.deleted_at is not null then '🚫 Message deleted'
                when m.kind = 'audio' then '🎵 ' || m.body
                when m.kind = 'voice' then '🎤 Voice note'
                when m.kind = 'sticker' then '🙂 Sticker'
                when m.kind = 'image' then '📷 Photo'
                when m.kind = 'video' then '🎥 Video'
                when m.kind = 'file'  then '📄 ' || coalesce(m.file_name, 'File')
                when m.kind = 'call' and m.call_status in ('missed', 'ringing') and m.sender_id <> auth.uid() then '📞 Missed call'
                when m.kind = 'call' then '📞 Call'
                else m.body end as body, m.sender_id
    from public.messages m
    where m.conversation_id = c.id and coalesce(m.call_status, '') <> 'cancelled'
    order by m.created_at desc limit 1
  ) lm on true
  left join lateral (
    select x.user_id from public.conversation_members x
    where x.conversation_id = c.id and x.user_id <> auth.uid() and c.kind = 'direct' limit 1
  ) o on true
  left join public.profiles p on p.id = o.user_id
  left join public.profiles lp on lp.id = lm.sender_id
  where me.user_id = auth.uid() and (lm.sender_id is not null or c.kind = 'group')
  order by me.pinned_at desc nulls last, c.last_message_at desc;
$$;

create or replace function public.mark_read(cid uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.conversation_members set last_read_at = now(), last_delivered_at = now()
  where conversation_id = cid and user_id = auth.uid();
$$;

-- 10. Groups -----------------------------------------------------------------------
-- Up to 2000 people. Any member can add friends; admins can remove people, rename and promote.
-- Group history: who added, removed, promoted or renamed, and who left. Written only by the functions below
-- (kind 'system'), never by the app, so nobody can fake an entry. The app shows "You" or "@name" before the text.
create or replace function public.group_note(cid uuid, actor uuid, note text)
returns void language sql security definer set search_path = public as $$
  insert into public.messages (conversation_id, sender_id, body, kind) values (cid, actor, left(note, 500), 'system');
$$;
create or replace function public.names_of(ids uuid[])
returns text language sql stable security definer set search_path = public as $$
  select case
    when count(*) = 0 then ''
    when count(*) <= 3 then string_agg('@' || username, ', ' order by username)
    else (select string_agg('@' || x.username, ', ') from (select username from public.profiles where id = any(ids) order by username limit 3) x)
         || ' and ' || (count(*) - 3)::text || ' others'
  end
  from public.profiles where id = any(ids);
$$;

create or replace function public.create_group(group_title text, member_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me  uuid := auth.uid();
  t   text := btrim(coalesce(group_title, ''));
  cid uuid;
begin
  if me is null then raise exception 'not signed in'; end if;
  if char_length(t) < 1 or char_length(t) > 60 then raise exception 'group name must be 1 to 60 characters'; end if;
  insert into public.conversations (kind, title, created_by) values ('group', t, me) returning id into cid;
  insert into public.conversation_members (conversation_id, user_id, role) values (cid, me, 'admin');
  insert into public.conversation_members (conversation_id, user_id)
  select cid, p.id from public.profiles p
  where p.id = any (coalesce(member_ids, '{}'::uuid[])) and p.id <> me
  limit 1999
  on conflict do nothing;
  perform public.group_note(cid, me, 'created this group' ||
    case when exists (select 1 from public.conversation_members x where x.conversation_id = cid and x.user_id <> me)
         then ' and added ' || public.names_of(array(select x.user_id from public.conversation_members x where x.conversation_id = cid and x.user_id <> me))
         else '' end);
  return cid;
end;
$$;

create or replace function public.group_members(cid uuid)
returns table (id uuid, username text, avatar_url text, role text)
language sql
security definer
set search_path = public
stable
as $$
  select p.id, p.username, p.avatar_url, m.role
  from public.conversation_members m
  join public.profiles p on p.id = m.user_id
  where m.conversation_id = cid and public.is_member(cid)
  order by (m.role = 'admin') desc, p.username
  limit 2000;
$$;

create or replace function public.add_group_members(cid uuid, member_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare n integer; added uuid[];
begin
  if auth.uid() is null or not public.is_member(cid) then raise exception 'not allowed'; end if;
  if not exists (select 1 from public.conversations c where c.id = cid and c.kind = 'group') then
    raise exception 'not a group';
  end if;
  if exists (select 1 from public.conversations c where c.id = cid and c.only_admins_add)
     and not exists (select 1 from public.conversation_members x
                     where x.conversation_id = cid and x.user_id = auth.uid() and x.role = 'admin') then
    raise exception 'only admins can add people to this group';
  end if;
  select count(*) into n from public.conversation_members x where x.conversation_id = cid;
  if n >= 2000 then raise exception 'this group is full'; end if;
  with ins as (
    insert into public.conversation_members (conversation_id, user_id)
    select cid, p.id from public.profiles p
    where p.id = any (coalesce(member_ids, '{}'::uuid[]))
    limit (2000 - n)
    on conflict do nothing
    returning user_id
  )
  select coalesce(array_agg(user_id), '{}'::uuid[]) into added from ins;
  if cardinality(added) > 0 then perform public.group_note(cid, auth.uid(), 'added ' || public.names_of(added)); end if;
end;
$$;

create or replace function public.remove_group_member(cid uuid, who uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare me uuid := auth.uid();
begin
  if not exists (select 1 from public.conversation_members x
                 where x.conversation_id = cid and x.user_id = me and x.role = 'admin') then
    raise exception 'only admins can remove people';
  end if;
  if who = me then raise exception 'use leave instead'; end if;
  delete from public.conversation_members where conversation_id = cid and user_id = who;
  if found then perform public.group_note(cid, me, 'removed ' || public.names_of(array[who])); end if;
end;
$$;

create or replace function public.set_group_admin(cid uuid, who uuid, make_admin boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare me uuid := auth.uid();
begin
  if not exists (select 1 from public.conversation_members x
                 where x.conversation_id = cid and x.user_id = me and x.role = 'admin') then
    raise exception 'only admins can change roles';
  end if;
  if not make_admin and (select count(*) from public.conversation_members x
                         where x.conversation_id = cid and x.role = 'admin') <= 1 then
    raise exception 'a group needs at least one admin';
  end if;
  update public.conversation_members
  set role = case when make_admin then 'admin' else 'member' end
  where conversation_id = cid and user_id = who and role is distinct from case when make_admin then 'admin' else 'member' end;
  if found then
    perform public.group_note(cid, me, case when make_admin then 'made ' || public.names_of(array[who]) || ' an admin'
                                            else 'removed ' || public.names_of(array[who]) || ' as admin' end);
  end if;
end;
$$;

create or replace function public.rename_group(cid uuid, new_title text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare t text := btrim(coalesce(new_title, ''));
begin
  if not exists (select 1 from public.conversation_members x
                 where x.conversation_id = cid and x.user_id = auth.uid() and x.role = 'admin') then
    raise exception 'only admins can rename the group';
  end if;
  if char_length(t) < 1 or char_length(t) > 60 then raise exception 'group name must be 1 to 60 characters'; end if;
  update public.conversations set title = t where id = cid and kind = 'group' and title is distinct from t;
  if found then perform public.group_note(cid, auth.uid(), 'renamed the group to "' || t || '"'); end if;
end;
$$;

-- Leaving: if nobody is left the group is deleted; if no admin is left the longest-standing member becomes one.
create or replace function public.leave_group(cid uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.conversations c where c.id = cid and c.kind = 'group') then return; end if;
  if exists (select 1 from public.conversation_members x where x.conversation_id = cid and x.user_id = auth.uid()) then
    perform public.group_note(cid, auth.uid(), 'left');
  end if;
  delete from public.conversation_members where conversation_id = cid and user_id = auth.uid();
  if not exists (select 1 from public.conversation_members x where x.conversation_id = cid) then
    delete from public.conversations where id = cid;
  elsif not exists (select 1 from public.conversation_members x where x.conversation_id = cid and x.role = 'admin') then
    update public.conversation_members set role = 'admin'
    where conversation_id = cid
      and user_id = (select y.user_id from public.conversation_members y
                     where y.conversation_id = cid order by y.joined_at limit 1);
  end if;
end;
$$;

-- 1. Bio: a short write-up about yourself, shown on your profile (max 300 characters).
alter table public.profiles add column if not exists bio text;
alter table public.profiles drop constraint if exists profiles_bio_len;
alter table public.profiles add constraint profiles_bio_len check (bio is null or char_length(bio) <= 300);
grant select (bio) on public.profiles to authenticated;
grant update (bio) on public.profiles to authenticated;

-- Delete my account: hands over workspaces and communities I own, leaves my groups (an admin is chosen if I was
-- the last), removes my one-to-one chats, then removes the login itself. Everything else tied to me goes with it.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  g uuid;
  w uuid;
  nxt uuid;
begin
  if me is null then raise exception 'not signed in'; end if;

  -- workspaces I own or created
  for w in
    select workspace_id from public.workspace_members where user_id = me and role = 'owner'
    union select id from public.workspaces where created_by = me
  loop
    select user_id into nxt from public.workspace_members
     where workspace_id = w and user_id <> me
     order by (role = 'owner') desc, (role = 'admin') desc, joined_at limit 1;
    if nxt is not null then
      update public.workspaces set created_by = nxt where id = w and created_by = me;
      update public.workspace_members set role = 'owner' where workspace_id = w and user_id = nxt;
    end if;
  end loop;

  -- communities I own or created
  for w in
    select community_id from public.community_members where user_id = me and role = 'owner'
    union select id from public.communities where created_by = me
  loop
    select user_id into nxt from public.community_members
     where community_id = w and user_id <> me
     order by (role = 'owner') desc, (role = 'admin') desc, joined_at limit 1;
    if nxt is not null then
      update public.communities set created_by = nxt where id = w and created_by = me;
      update public.community_members set role = 'owner' where community_id = w and user_id = nxt;
    end if;
  end loop;

  for g in
    select c.id from public.conversations c
    join public.conversation_members m on m.conversation_id = c.id and m.user_id = me
    where c.kind = 'group' and c.direct_key is distinct from 'general'
  loop
    perform public.leave_group(g);
  end loop;
  delete from public.conversations c
  where c.kind = 'direct' and c.direct_key is distinct from 'general'
    and exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.user_id = me);

  -- Some projects tie stored files to the login, which would stop it being removed. Let go of that link
  -- (group cover photos stay in place for the group). Harmless where it does not apply.
  begin update storage.objects set owner = null where owner = me; exception when others then null; end;
  begin update storage.objects set owner_id = null where owner_id = me::text; exception when others then null; end;

  delete from auth.users where id = me;
end;
$$;

drop policy if exists "users delete their own avatar" on storage.objects;
create policy "users delete their own avatar"
  on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- 11. Saved audio files ---------------------------------------------------------------
-- Returns true once everyone else in the chat has saved the file, so the server copy can be removed.
create or replace function public.audio_saved(mid uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare cid uuid; snd uuid;
begin
  select m.conversation_id, m.sender_id into cid, snd from public.messages m where m.id = mid;
  if cid is null or not public.is_member(cid) then raise exception 'not allowed'; end if;
  insert into public.message_downloads (message_id, user_id) values (mid, auth.uid()) on conflict do nothing;
  return not exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = cid and cm.user_id <> snd
      and not exists (select 1 from public.message_downloads d where d.message_id = mid and d.user_id = cm.user_id)
  );
end;
$$;

-- 11b. Scheduled meetings ---------------------------------------------------------------
-- A meeting has its own room (its id). Anyone who has the link can join while it is open; the people the
-- host invited also see it in their Meetings tab. Tables are closed: everything goes through functions.
create table if not exists public.meetings (
  id            uuid primary key default gen_random_uuid(),
  host_id       uuid not null references public.profiles (id) on delete cascade,
  title         text not null check (char_length(title) between 1 and 80),
  starts_at     timestamptz not null,
  duration_min  int not null default 60 check (duration_min between 5 and 480),
  cancelled_at  timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists meetings_host_idx on public.meetings (host_id, starts_at);
alter table public.meetings enable row level security;
alter table public.meetings add column if not exists reminded_at timestamptz;

create table if not exists public.meeting_invites (
  meeting_id uuid not null references public.meetings (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  primary key (meeting_id, user_id)
);
create index if not exists meeting_invites_user_idx on public.meeting_invites (user_id);
alter table public.meeting_invites enable row level security;

-- cancelled | upcoming (too early to enter) | open | ended
create or replace function public.meeting_state(mid uuid)
returns text
language sql
security definer
set search_path = public
stable
as $$
  select case
    when m.cancelled_at is not null then 'cancelled'
    when now() < m.starts_at - interval '10 minutes' then 'upcoming'
    when now() < m.starts_at + make_interval(mins => m.duration_min) + interval '3 hours' then 'open'
    else 'ended' end
  from public.meetings m where m.id = mid;
$$;

-- 12. Calls ---------------------------------------------------------------------------
-- Invitations to join a call that is already running ("add someone"). The invited person gets a ring,
-- and may enter the call's room even though they are not a member of that chat.
create table if not exists public.call_invites (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  invited_by      uuid not null references public.profiles (id) on delete cascade,
  status          text not null default 'ringing',
  created_at      timestamptz not null default now()
);
create index if not exists call_invites_user_idx on public.call_invites (user_id, status, created_at desc);
alter table public.call_invites enable row level security;

-- Used by the "livekit-token" Edge Function: am I in this chat, and am I a host?
-- Hosts are group admins. In one-to-one chats both people are equal.
create or replace function public.call_info(cid uuid)
returns table (role text, username text)
language sql
security definer
set search_path = public
stable
as $$
  select case when c.kind = 'group' and m.role = 'admin' then 'host' else 'member' end, p.username
  from public.conversation_members m
  join public.conversations c on c.id = m.conversation_id
  join public.profiles p on p.id = m.user_id
  where m.conversation_id = cid and m.user_id = auth.uid()
  union all
  select 'member', p.username
  from public.call_invites i
  join public.profiles p on p.id = i.user_id
  where i.conversation_id = cid and i.user_id = auth.uid()
    and i.status in ('ringing', 'answered') and i.created_at > now() - interval '12 hours'
    and not exists (select 1 from public.conversation_members x where x.conversation_id = cid and x.user_id = auth.uid())
  union all
  -- a scheduled meeting: the host any time, everyone else while it is open
  select case when mt.host_id = auth.uid() then 'host' else 'member' end, p.username
  from public.meetings mt
  join public.profiles p on p.id = auth.uid()
  where mt.id = cid and mt.cancelled_at is null
    and (mt.host_id = auth.uid() or public.meeting_state(mt.id) = 'open');
$$;

-- A call is a chat message (kind 'call') that carries its own status.
-- Start ringing. If this chat is already ringing, returns that call (mine = false means someone else rang first).
-- Refused quietly when blocked either way.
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

-- Calls ringing for me right now. Reaching me marks the call as "ringing" on the caller's screen.
-- Calls nobody picked up for 45 seconds become "missed".
create or replace function public.incoming_calls()
returns table (
  id uuid, conversation_id uuid, kind text, title text,
  caller_id uuid, caller_username text, caller_avatar text, created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  update public.messages m set call_status = 'missed', updated_at = now()
   where m.kind = 'call' and m.call_status = 'ringing' and m.created_at < now() - interval '45 seconds'
     and public.is_member(m.conversation_id);
  update public.call_invites i set status = 'missed'
   where i.user_id = auth.uid() and i.status = 'ringing' and i.created_at < now() - interval '45 seconds';
  update public.messages m set call_ringing_at = now(), updated_at = now()
   where m.kind = 'call' and m.call_status = 'ringing' and m.call_ringing_at is null
     and m.sender_id <> auth.uid() and m.created_at > now() - interval '45 seconds'
     and public.is_member(m.conversation_id);
  return query
    select x.id, x.conversation_id, x.kind, x.title, x.caller_id, x.caller_username, x.caller_avatar, x.created_at
    from (
      select m.id, m.conversation_id, c.kind::text as kind, c.title::text as title,
             m.sender_id as caller_id, p.username::text as caller_username, p.avatar_url::text as caller_avatar, m.created_at
        from public.messages m
        join public.conversations c on c.id = m.conversation_id
        join public.profiles p on p.id = m.sender_id
       where m.kind = 'call' and m.call_status = 'ringing' and m.sender_id <> auth.uid()
         and m.created_at > now() - interval '45 seconds' and public.is_member(m.conversation_id)
      union all
      select i.id, i.conversation_id, 'group'::text, ('@' || p.username || '''s call')::text,
             i.invited_by, p.username::text, p.avatar_url::text, i.created_at
        from public.call_invites i
        join public.profiles p on p.id = i.invited_by
       where i.user_id = auth.uid() and i.status = 'ringing' and i.created_at > now() - interval '45 seconds'
    ) x
    order by x.created_at desc;
end;
$$;

-- Pick up. Returns the call's status afterwards ('answered' means it worked).
create or replace function public.answer_call(mid uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare s text;
begin
  update public.messages m set call_status = 'answered', call_answered_at = now(), updated_at = now()
   where m.id = mid and m.kind = 'call' and m.call_status = 'ringing' and m.sender_id <> auth.uid()
     and m.created_at > now() - interval '60 seconds' and public.is_member(m.conversation_id);
  update public.call_invites i set status = 'answered'
   where i.id = mid and i.user_id = auth.uid() and i.status = 'ringing' and i.created_at > now() - interval '60 seconds';
  select m.call_status into s from public.messages m where m.id = mid and public.is_member(m.conversation_id);
  if s is null then
    select i.status into s from public.call_invites i where i.id = mid and i.user_id = auth.uid();
  end if;
  return s;
end;
$$;

-- Say no. In one-to-one chats the caller is told; in groups it only hides the call for the one who said no.
create or replace function public.decline_call(mid uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.messages m set call_status = 'declined', updated_at = now()
   where m.id = mid and m.kind = 'call' and m.call_status = 'ringing' and m.sender_id <> auth.uid()
     and public.is_member(m.conversation_id)
     and exists (select 1 from public.conversations c where c.id = m.conversation_id and c.kind = 'direct');
  update public.call_invites i set status = 'declined'
   where i.id = mid and i.user_id = auth.uid() and i.status = 'ringing';
end;
$$;

-- Add someone to a call that is running in this chat. They get a ring, and a pass to the call's room.
-- Only people in the chat can invite; blocked people cannot be invited, and in a one-to-one chat the
-- other person is already there.
create or replace function public.invite_to_call(cid uuid, uid uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare me uuid := auth.uid(); k text; iid uuid;
begin
  if me is null or not public.is_member(cid) then raise exception 'not allowed'; end if;
  if uid is null or uid = me then raise exception 'pick someone else'; end if;
  if not exists (select 1 from public.profiles p where p.id = uid) then raise exception 'person not found'; end if;
  if public.is_blocked_between(me, uid) then raise exception 'cannot call this person right now'; end if;
  select c.kind into k from public.conversations c where c.id = cid;
  if k = 'direct' and exists (select 1 from public.conversation_members m where m.conversation_id = cid and m.user_id = uid) then
    raise exception 'already in this call';
  end if;
  select i.id into iid from public.call_invites i
   where i.conversation_id = cid and i.user_id = uid and i.status = 'ringing' and i.created_at > now() - interval '45 seconds';
  if iid is not null then return iid; end if;
  if (select count(*) from public.call_invites i where i.invited_by = me and i.created_at > now() - interval '10 minutes') >= 20 then
    raise exception 'too many invitations, try again in a few minutes';
  end if;
  insert into public.call_invites (conversation_id, user_id, invited_by) values (cid, uid, me) returning id into iid;
  return iid;
end;
$$;

-- Hang up. Before anyone answers it counts as missed (or "cancelled" when the call failed to start);
-- after answering it ends the one-to-one call. Group calls only end while still ringing.
create or replace function public.end_call(mid uuid, failed boolean default false)
returns void
language sql
security definer
set search_path = public
as $$
  update public.messages m
     set call_status = case when m.call_status = 'ringing' and failed then 'cancelled'
                            when m.call_status = 'ringing' then 'missed' else 'ended' end,
         call_ended_at = now(), updated_at = now()
   where m.id = mid and m.kind = 'call' and m.call_status in ('ringing', 'answered')
     and public.is_member(m.conversation_id)
     and (exists (select 1 from public.conversations c where c.id = m.conversation_id and c.kind = 'direct')
          or (m.sender_id = auth.uid() and m.call_status = 'ringing'));
$$;

-- 13. Reply, edit and delete ------------------------------------------------------------
-- updated_at moves forward on every edit or delete, so the app's polling sees changes.

-- Edit my own text message.
create or replace function public.edit_message(mid uuid, new_body text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare n integer;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  new_body := btrim(coalesce(new_body, ''));
  if char_length(new_body) not between 1 and 4000 then raise exception 'empty message'; end if;
  update public.messages
     set body = new_body, edited_at = now(), updated_at = now()
   where id = mid and sender_id = auth.uid() and kind = 'text' and deleted_at is null
     and public.is_member(conversation_id);
  get diagnostics n = row_count;
  if n = 0 then raise exception 'cannot edit this message'; end if;
end;
$$;

-- Delete for everyone: the sender can delete their own; in a group, admins can delete anyone's.
-- Returns the file path (if any) so the app can remove the file from storage.
create or replace function public.delete_message(mid uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare m public.messages%rowtype; allowed boolean;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into m from public.messages where id = mid;
  if not found or not public.is_member(m.conversation_id) then raise exception 'message not found'; end if;
  allowed := m.sender_id = auth.uid() or exists (
    select 1 from public.conversation_members cm join public.conversations c on c.id = cm.conversation_id
    where cm.conversation_id = m.conversation_id and cm.user_id = auth.uid() and cm.role = 'admin' and c.kind = 'group'
  );
  if not allowed then raise exception 'not allowed'; end if;
  if m.deleted_at is not null then return null; end if;
  update public.messages set deleted_at = now(), updated_at = now() where id = mid;
  return m.file_path;
end;
$$;

-- 14. Block and report ----------------------------------------------------------------------
create or replace function public.block_user(who uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or who is null or who = auth.uid() then raise exception 'invalid person'; end if;
  insert into public.blocks (blocker, blocked) values (auth.uid(), who) on conflict do nothing;
end; $$;

create or replace function public.unblock_user(who uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.blocks where blocker = auth.uid() and blocked = who;
end; $$;

create or replace function public.my_blocks()
returns table (id uuid, username text, avatar_url text)
language sql security definer set search_path = public stable as $$
  select p.id, p.username, p.avatar_url
  from public.blocks b join public.profiles p on p.id = b.blocked
  where b.blocker = auth.uid() order by b.created_at desc;
$$;

create or replace function public.report_user(who uuid, reason text, mid uuid default null, cid uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or who is null or who = auth.uid() then raise exception 'invalid person'; end if;
  if (select count(*) from public.reports where reporter = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'too many reports today';
  end if;
  insert into public.reports (reporter, reported, conversation_id, message_id, reason)
  values (auth.uid(), who, cid, mid, left(coalesce(reason, 'Other'), 300));
end; $$;

-- 15. Push notifications ----------------------------------------------------------------------
create extension if not exists pg_net with schema extensions;

-- The parameter names (endpoint, p256dh, auth) match what the app sends, so they stay as they are.
-- "use_column" tells Postgres that a bare name inside the SQL means the table column, which keeps
-- "on conflict (endpoint)" unambiguous even though a parameter has the same name.
create or replace function public.save_push_subscription(endpoint text, p256dh text, auth text)
returns void language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth)
  values (save_push_subscription.endpoint, auth.uid(),
          save_push_subscription.p256dh, save_push_subscription.auth)
  on conflict (endpoint) do update
    set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth;
end; $$;

create or replace function public.remove_push_subscription(endpoint text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.push_subscriptions p
   where p.endpoint = remove_push_subscription.endpoint and p.user_id = auth.uid();
end; $$;

-- Every new message (or ringing call) pings the send-push function. A failure here never blocks sending.
create or replace function public.notify_push()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare cfg record;
begin
  if new.kind = 'system' then return new; end if;
  if new.kind = 'call' and coalesce(new.call_status, '') <> 'ringing' then return new; end if;
  -- No pings for the general group (too many people).
  if exists (select 1 from public.conversations where id = new.conversation_id and direct_key = 'general') then return new; end if;
  select url, secret into cfg from public.push_config where id = 1;
  if cfg.url is null or cfg.secret is null then return new; end if;
  begin
    perform net.http_post(
      url := cfg.url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', cfg.secret),
      body := jsonb_build_object('message_id', new.id),
      timeout_milliseconds := 3000
    );
  exception when others then null;
  end;
  return new;
end; $$;
drop trigger if exists messages_notify_push on public.messages;
create trigger messages_notify_push after insert on public.messages
  for each row execute function public.notify_push();

-- To switch pings on, fill in the function address and secret ONCE (replace both values), then run:
--   insert into public.push_config (id, url, secret)
--   values (1, 'https://YOUR-PROJECT.supabase.co/functions/v1/send-push', 'YOUR-SECRET')
--   on conflict (id) do update set url = excluded.url, secret = excluded.secret;

-- 15b. Reactions, stickers and the general group ---------------------------------------------
-- Same emoji again (or an empty one) removes my reaction.
create or replace function public.react(mid uuid, new_emoji text)
returns void language plpgsql security definer set search_path = public as $$
declare cid uuid; old text;
begin
  select conversation_id into cid from public.messages where id = mid;
  if cid is null or auth.uid() is null or not public.is_member(cid) then raise exception 'not allowed'; end if;
  select emoji into old from public.message_reactions where message_id = mid and user_id = auth.uid();
  if new_emoji is null or new_emoji = '' or new_emoji = old then
    delete from public.message_reactions where message_id = mid and user_id = auth.uid();
  else
    insert into public.message_reactions (message_id, user_id, emoji) values (mid, auth.uid(), new_emoji)
    on conflict (message_id, user_id) do update set emoji = excluded.emoji, created_at = now();
  end if;
end; $$;

create or replace function public.conversation_reactions(cid uuid)
returns table (message_id uuid, user_id uuid, emoji text)
language sql security definer set search_path = public stable as $$
  select r.message_id, r.user_id, r.emoji
  from public.message_reactions r
  where public.is_member(cid)
    and r.message_id in (select m.id from public.messages m where m.conversation_id = cid order by m.created_at desc limit 200);
$$;

-- The general group is NOT open to everyone: people ask to join and an admin of the group says yes or no.
-- (An older version added every new account automatically; that function is removed.)
drop function if exists public.join_general();

create table if not exists public.join_requests (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  status          text not null default 'pending',
  created_at      timestamptz not null default now(),
  decided_by      uuid references public.profiles (id) on delete set null,
  primary key (conversation_id, user_id)
);
alter table public.join_requests enable row level security;

-- Where am I with the general group? 'member', 'pending', 'declined' or 'none'.
create or replace function public.general_status()
returns text language plpgsql stable security definer set search_path = public as $$
declare cid uuid; st text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select id into cid from public.conversations where direct_key = 'general';
  if cid is null then return 'none'; end if;
  if exists (select 1 from public.conversation_members m where m.conversation_id = cid and m.user_id = auth.uid()) then return 'member'; end if;
  select r.status into st from public.join_requests r where r.conversation_id = cid and r.user_id = auth.uid();
  return coalesce(st, 'none');
end; $$;

-- Ask to join. Nothing happens until an admin approves. A declined request cannot be sent again.
create or replace function public.request_general()
returns text language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select id into cid from public.conversations where direct_key = 'general';
  if cid is null then
    insert into public.conversations (kind, title, direct_key) values ('group', 'Kinspirit General', 'general')
    on conflict (direct_key) do nothing returning id into cid;
    if cid is null then select id into cid from public.conversations where direct_key = 'general'; end if;
  end if;
  if exists (select 1 from public.conversation_members m where m.conversation_id = cid and m.user_id = auth.uid()) then return 'member'; end if;
  insert into public.join_requests (conversation_id, user_id) values (cid, auth.uid()) on conflict do nothing;
  return (select r.status from public.join_requests r where r.conversation_id = cid and r.user_id = auth.uid());
end; $$;

-- Waiting requests for a group I am an admin of (empty for everyone else).
create or replace function public.join_requests_for(cid uuid)
returns table (user_id uuid, username text, avatar_url text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.user_id, p.username, p.avatar_url, r.created_at
    from public.join_requests r
    join public.profiles p on p.id = r.user_id
   where r.conversation_id = cid and r.status = 'pending'
     and exists (select 1 from public.conversation_members m where m.conversation_id = cid and m.user_id = auth.uid() and m.role = 'admin')
   order by r.created_at;
$$;

create or replace function public.review_join_request(cid uuid, uid uuid, approve boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null
     or not exists (select 1 from public.conversation_members m where m.conversation_id = cid and m.user_id = auth.uid() and m.role = 'admin') then
    raise exception 'only an admin can do this';
  end if;
  update public.join_requests r set status = case when approve then 'approved' else 'declined' end, decided_by = auth.uid()
   where r.conversation_id = cid and r.user_id = uid and r.status = 'pending';
  if not found then return; end if;
  if approve then
    insert into public.conversation_members (conversation_id, user_id) values (cid, uid) on conflict do nothing;
  end if;
end; $$;

-- Owner only (run in the SQL Editor, never from the app): make someone an admin of the general group.
--   select public.make_general_admin('your_username');
create or replace function public.make_general_admin(uname text)
returns text language plpgsql security definer set search_path = public as $$
declare cid uuid; uid uuid;
begin
  select id into uid from public.profiles where username = lower(btrim(uname));
  if uid is null then return 'no such username'; end if;
  select id into cid from public.conversations where direct_key = 'general';
  if cid is null then
    insert into public.conversations (kind, title, direct_key) values ('group', 'Kinspirit General', 'general') returning id into cid;
  end if;
  insert into public.conversation_members (conversation_id, user_id, role) values (cid, uid, 'admin')
  on conflict (conversation_id, user_id) do update set role = 'admin';
  return 'done';
end; $$;
revoke all on function public.make_general_admin(text) from public, anon, authenticated;

-- Contact sync: which of these phone numbers (+2348031234567 form) belong to people on Kinspirit?
-- Returns only username and photo, never a number. At most 500 per call and 3000 a day per person.
create or replace function public.match_phones(nums text[])
returns table (id uuid, username text, avatar_url text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare used integer; cnt integer := coalesce(array_length(nums, 1), 0);
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if cnt = 0 then return; end if;
  if cnt > 500 then raise exception 'too many numbers at once'; end if;
  select coalesce(sum(l.n), 0) into used from public.phone_lookups l
   where l.user_id = auth.uid() and l.at > now() - interval '1 day';
  if used + cnt > 3000 then raise exception 'slow down'; end if;
  insert into public.phone_lookups (user_id, n) values (auth.uid(), cnt);
  return query
    select p.id, p.username, p.avatar_url
    from public.profiles p
    where p.phone = any (nums) and p.discoverable and p.id <> auth.uid()
      and not public.is_blocked_between(auth.uid(), p.id)
    order by p.username
    limit 500;
end; $$;

create or replace function public.set_discoverable(on_off boolean)
returns void language sql security definer set search_path = public as $$
  update public.profiles set discoverable = on_off where id = auth.uid();
$$;

create or replace function public.my_discoverable()
returns boolean language sql security definer set search_path = public stable as $$
  select coalesce((select discoverable from public.profiles where id = auth.uid()), true);
$$;

-- To make yourself admin of the general group (can delete others' messages), run once with your username:
--   update public.conversation_members set role = 'admin'
--   where conversation_id = (select id from public.conversations where direct_key = 'general')
--     and user_id = (select id from public.profiles where username = 'YOUR_USERNAME');

-- 15c. Message ticks (sent / delivered / read) and profile links -----------------------------
-- Delivered: this person's app has fetched everything up to now (called from the app every few seconds, and only
-- writes when something new arrived). Read: they opened the chat (mark_read).
create or replace function public.mark_delivered()
returns void language sql security definer set search_path = public as $$
  update public.conversation_members cm set last_delivered_at = now()
  from public.conversations c
  where cm.user_id = auth.uid() and c.id = cm.conversation_id and cm.last_delivered_at < c.last_message_at;
$$;

-- For my messages in this chat: until when has EVERYONE else received / read them? (Empty for the general group.)
create or replace function public.chat_receipts(cid uuid)
returns table (delivered_at timestamptz, read_at timestamptz)
language sql security definer set search_path = public stable as $$
  select min(m.last_delivered_at), min(m.last_read_at)
  from public.conversation_members m
  where public.is_member(cid) and m.conversation_id = cid and m.user_id <> auth.uid()
    and not exists (select 1 from public.conversations c where c.id = cid and c.direct_key = 'general');
$$;

-- Typing indicator: one tiny row per person per chat, refreshed while they type. Closed table: only the functions below touch it.
create table if not exists public.typing_status (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  at              timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
alter table public.typing_status enable row level security;
revoke all on public.typing_status from anon, authenticated;

-- "I am typing" (on = true) or "I stopped / sent" (on = false).
create or replace function public.set_typing(cid uuid, is_on boolean default true)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(cid) then return; end if;
  if is_on then
    insert into public.typing_status (conversation_id, user_id, at) values (cid, auth.uid(), now())
    on conflict (conversation_id, user_id) do update set at = now();
  else
    delete from public.typing_status where conversation_id = cid and user_id = auth.uid();
  end if;
end;
$$;

-- Who else is typing in this chat right now (last 6 seconds). Not shown in the big general group.
create or replace function public.who_typing(cid uuid)
returns table (username text)
language sql security definer set search_path = public stable as $$
  select p.username::text
  from public.typing_status t
  join public.profiles p on p.id = t.user_id
  where public.is_member(cid) and t.conversation_id = cid
    and t.user_id <> auth.uid() and t.at > now() - interval '6 seconds'
    and not public.is_blocked_between(auth.uid(), t.user_id)
    and not exists (select 1 from public.conversations c where c.id = cid and c.direct_key = 'general')
  order by t.at desc
  limit 3;
$$;

-- Open someone's profile from a link like kinspirit.vercel.app/u/username.
create or replace function public.profile_by_username(u text)
returns table (id uuid, username text, avatar_url text)
language sql security definer set search_path = public stable as $$
  select p.id, p.username, p.avatar_url from public.profiles p
  where p.username = lower(btrim(u)) and not public.is_blocked_between(auth.uid(), p.id)
  limit 1;
$$;

-- Live updates: let Supabase announce new and changed messages to the app at once.
-- (Safe to re-run. Only people who may read a message are told about it.)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.messages;
    exception when duplicate_object then null;
    end;
  end if;
end $$;

-- Group rules (set by admins): who may send messages, and who may add people.
alter table public.conversations add column if not exists only_admins_send boolean not null default false;
alter table public.conversations add column if not exists only_admins_add  boolean not null default false;

-- Can I send in this chat? Members of one-to-one chats and groups without the rule: yes. Otherwise admins only.
create or replace function public.can_send(cid uuid)
returns boolean
language sql security definer set search_path = public stable as $$
  select exists (
    select 1 from public.conversation_members m
    join public.conversations c on c.id = m.conversation_id
    where m.conversation_id = cid and m.user_id = auth.uid()
      and (c.kind <> 'group' or not c.only_admins_send or m.role = 'admin')
  );
$$;

drop policy if exists "members send messages" on public.messages;
create policy "members send messages"
  on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and kind <> 'system' and public.can_send(conversation_id));

create or replace function public.group_rules(cid uuid)
returns table (only_admins_send boolean, only_admins_add boolean, my_role text)
language sql security definer set search_path = public stable as $$
  select c.only_admins_send, c.only_admins_add, m.role
  from public.conversations c
  join public.conversation_members m on m.conversation_id = c.id and m.user_id = auth.uid()
  where c.id = cid and c.kind = 'group';
$$;

create or replace function public.set_group_rules(cid uuid, admins_send boolean, admins_add boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.conversation_members x
                 where x.conversation_id = cid and x.user_id = auth.uid() and x.role = 'admin') then
    raise exception 'only admins can change group rules';
  end if;
  update public.conversations
  set only_admins_send = coalesce(admins_send, false), only_admins_add = coalesce(admins_add, false)
  where id = cid and kind = 'group';
end;
$$;

-- 15b. Meeting functions -------------------------------------------------------------------
-- Tell the send-push function about a meeting event ('meeting_invite' or 'meeting_reminder').
-- A failure here never blocks anything.
create or replace function public.ping_meeting(kind text, mid uuid)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare cfg record;
begin
  select url, secret into cfg from public.push_config where id = 1;
  if cfg.url is null or cfg.secret is null then return; end if;
  begin
    perform net.http_post(
      url := cfg.url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', cfg.secret),
      body := jsonb_build_object('kind', kind, 'meeting_id', mid),
      timeout_milliseconds := 3000
    );
  exception when others then null;
  end;
end;
$$;
revoke all on function public.ping_meeting(text, uuid) from public, anon, authenticated;

-- Runs every minute: a meeting that starts within 10 minutes gets one reminder.
create or replace function public.send_meeting_reminders()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare r record; n int := 0;
begin
  for r in
    update public.meetings m set reminded_at = now()
     where m.cancelled_at is null and m.reminded_at is null
       and m.starts_at > now() - interval '5 minutes' and m.starts_at <= now() + interval '10 minutes'
       and m.created_at < m.starts_at - interval '11 minutes' -- not for meetings made on the spot
    returning m.id
  loop
    perform public.ping_meeting('meeting_reminder', r.id);
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.send_meeting_reminders() from public, anon, authenticated;

-- Check every minute. (Needs the pg_cron extension; if it cannot be switched on here, enable it under
-- Database -> Extensions and run this block again. Without it, invitations still notify but reminders do not.)
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('kinspirit-meeting-reminders', '* * * * *', 'select public.send_meeting_reminders()');
exception when others then
  raise notice 'Meeting reminders are not scheduled: %', sqlerrm;
end $$;

create or replace function public.create_meeting(t text, starts timestamptz, mins int, invitees uuid[] default '{}')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare me uuid := auth.uid(); mid uuid; u uuid; title text := btrim(coalesce(t, ''));
begin
  if me is null then raise exception 'not signed in'; end if;
  if char_length(title) < 1 or char_length(title) > 80 then raise exception 'meeting_title'; end if;
  if mins is null or mins < 5 or mins > 480 then raise exception 'meeting_length'; end if;
  if starts is null or starts < now() - interval '5 minutes' or starts > now() + interval '365 days' then
    raise exception 'meeting_time';
  end if;
  if (select count(*) from public.meetings x where x.host_id = me and x.cancelled_at is null and x.starts_at > now() - interval '1 day') >= 30 then
    raise exception 'meeting_too_many';
  end if;
  if coalesce(array_length(invitees, 1), 0) > 149 then raise exception 'meeting_too_big'; end if;
  insert into public.meetings (host_id, title, starts_at, duration_min) values (me, title, starts, mins) returning id into mid;
  foreach u in array coalesce(invitees, '{}') loop
    if u <> me and exists (select 1 from public.profiles p where p.id = u) and not public.is_blocked_between(me, u) then
      insert into public.meeting_invites (meeting_id, user_id) values (mid, u) on conflict do nothing;
    end if;
  end loop;
  if exists (select 1 from public.meeting_invites i where i.meeting_id = mid) then
    perform public.ping_meeting('meeting_invite', mid);
  end if;
  return mid;
end;
$$;

-- The meetings I host or am invited to: coming up, running, or just finished.
create or replace function public.my_meetings()
returns table (id uuid, title text, starts_at timestamptz, duration_min int, host_id uuid, host_username text,
               is_host boolean, invited int, state text)
language sql
security definer
set search_path = public
stable
as $$
  select m.id, m.title, m.starts_at, m.duration_min, m.host_id, p.username, m.host_id = auth.uid(),
         (select count(*)::int from public.meeting_invites i where i.meeting_id = m.id),
         public.meeting_state(m.id)
  from public.meetings m
  join public.profiles p on p.id = m.host_id
  where (m.host_id = auth.uid() or exists (select 1 from public.meeting_invites i where i.meeting_id = m.id and i.user_id = auth.uid()))
    and m.starts_at + make_interval(mins => m.duration_min) > now() - interval '3 hours'
    and (m.cancelled_at is null or m.cancelled_at > now() - interval '3 days')
  order by m.starts_at;
$$;

-- Details for one meeting, for anyone who holds its link (the id is a long random code).
create or replace function public.meeting_details(mid uuid)
returns table (id uuid, title text, starts_at timestamptz, duration_min int, host_id uuid, host_username text,
               is_host boolean, state text)
language sql
security definer
set search_path = public
stable
as $$
  select m.id, m.title, m.starts_at, m.duration_min, m.host_id, p.username, m.host_id = auth.uid(), public.meeting_state(m.id)
  from public.meetings m join public.profiles p on p.id = m.host_id
  where m.id = mid and auth.uid() is not null;
$$;

create or replace function public.cancel_meeting(mid uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.meetings set cancelled_at = now() where id = mid and host_id = auth.uid() and cancelled_at is null;
$$;

-- 15c. Meeting chat ---------------------------------------------------------------------------
-- Messages written during a meeting. Only people who may be in the meeting can read or write them.
create table if not exists public.meeting_messages (
  id         uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings (id) on delete cascade,
  sender_id  uuid not null references public.profiles (id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists meeting_messages_idx on public.meeting_messages (meeting_id, created_at);
alter table public.meeting_messages enable row level security;

create or replace function public.meeting_can_chat(mid uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.meetings m
    where m.id = mid and m.cancelled_at is null and auth.uid() is not null
      and (m.host_id = auth.uid()
           or exists (select 1 from public.meeting_invites i where i.meeting_id = m.id and i.user_id = auth.uid())
           or public.meeting_state(m.id) = 'open')
  );
$$;

create or replace function public.send_meeting_message(mid uuid, msg text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare me uuid := auth.uid(); b text := btrim(coalesce(msg, '')); nid uuid;
begin
  if me is null or not public.meeting_can_chat(mid) then raise exception 'meeting_chat_closed'; end if;
  if char_length(b) < 1 or char_length(b) > 1000 then raise exception 'meeting_chat_empty'; end if;
  if (select count(*) from public.meeting_messages x where x.sender_id = me and x.created_at > now() - interval '1 minute') >= 20 then
    raise exception 'meeting_chat_slow';
  end if;
  insert into public.meeting_messages (meeting_id, sender_id, body) values (mid, me, b) returning id into nid;
  return nid;
end;
$$;

-- The latest messages (oldest first). Pass the time of the last one you have to get only newer ones.
create or replace function public.meeting_messages_since(mid uuid, since timestamptz default null)
returns table (id uuid, sender_id uuid, username text, avatar_url text, body text, created_at timestamptz)
language sql
security definer
set search_path = public
stable
as $$
  select x.id, x.sender_id, p.username, p.avatar_url, x.body, x.created_at
  from (
    select m.* from public.meeting_messages m
    where m.meeting_id = mid and public.meeting_can_chat(mid) and (since is null or m.created_at >= since)
    order by m.created_at desc limit 200
  ) x
  join public.profiles p on p.id = x.sender_id
  order by x.created_at;
$$;

-- 15d. Workspaces ---------------------------------------------------------------------------------
-- An organisation (church, school, team) with its own people, roles and channels. Every workspace starts
-- with an Announcements channel (only admins post) and a General channel. Channels are ordinary group
-- chats, so everything that works in a group works in a channel. Closed tables: the app uses the functions.
create table if not exists public.workspaces (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 1 and 60),
  created_by uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  role         text not null default 'member' check (role in ('owner', 'admin', 'member')),
  joined_at    timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index if not exists workspace_members_user_idx on public.workspace_members (user_id);
create table if not exists public.workspace_channels (
  workspace_id    uuid not null references public.workspaces (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  kind            text not null default 'channel' check (kind in ('announcements', 'general', 'channel')),
  primary key (workspace_id, conversation_id)
);
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_channels enable row level security;

-- My role in a workspace (null when I am not in it).
create or replace function public.ws_role(wid uuid)
returns text language sql security definer set search_path = public stable as $$
  select role from public.workspace_members where workspace_id = wid and user_id = auth.uid();
$$;

-- Makes a channel (a group chat) holding everyone in the workspace; workspace admins are its admins.
create or replace function public.ws_new_channel(wid uuid, ctitle text, ckind text)
returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  insert into public.conversations (kind, title, created_by, only_admins_send)
  values ('group', left(ctitle, 60), auth.uid(), ckind = 'announcements') returning id into cid;
  insert into public.conversation_members (conversation_id, user_id, role)
  select cid, wm.user_id, case when wm.role in ('owner', 'admin') then 'admin' else 'member' end
  from public.workspace_members wm where wm.workspace_id = wid;
  insert into public.workspace_channels (workspace_id, conversation_id, kind) values (wid, cid, ckind);
  perform public.group_note(cid, auth.uid(), 'created this channel');
  return cid;
end;
$$;

create or replace function public.create_workspace(wname text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  t  text := btrim(coalesce(wname, ''));
  wid uuid;
begin
  if me is null then raise exception 'not signed in'; end if;
  if char_length(t) < 1 or char_length(t) > 40 then raise exception 'workspace name must be 1 to 40 characters'; end if;
  if (select count(*) from public.workspaces w where w.created_by = me) >= 5 then raise exception 'too many workspaces'; end if;
  insert into public.workspaces (name, created_by) values (t, me) returning id into wid;
  insert into public.workspace_members (workspace_id, user_id, role) values (wid, me, 'owner');
  perform public.ws_new_channel(wid, t || ' · Announcements', 'announcements');
  perform public.ws_new_channel(wid, t || ' · General', 'general');
  return wid;
end;
$$;

create or replace function public.my_workspaces()
returns table (id uuid, name text, my_role text, members int)
language sql security definer set search_path = public stable as $$
  select w.id, w.name, m.role, (select count(*)::int from public.workspace_members x where x.workspace_id = w.id)
  from public.workspaces w join public.workspace_members m on m.workspace_id = w.id and m.user_id = auth.uid()
  order by w.name;
$$;

-- One workspace with its people and channels (members only).
create or replace function public.workspace_details(wid uuid)
returns jsonb language plpgsql security definer set search_path = public stable as $$
begin
  if public.ws_role(wid) is null then raise exception 'not allowed'; end if;
  return (
    select jsonb_build_object(
      'id', w.id, 'name', w.name, 'my_role', public.ws_role(wid),
      'members', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url, 'role', wm.role)
                        order by case wm.role when 'owner' then 0 when 'admin' then 1 else 2 end, p.username), '[]'::jsonb)
                  from public.workspace_members wm join public.profiles p on p.id = wm.user_id where wm.workspace_id = w.id),
      'channels', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'kind', wc.kind)
                        order by case wc.kind when 'announcements' then 0 when 'general' then 1 else 2 end, c.title), '[]'::jsonb)
                   from public.workspace_channels wc join public.conversations c on c.id = wc.conversation_id where wc.workspace_id = w.id)
    ) from public.workspaces w where w.id = wid);
end;
$$;

create or replace function public.add_workspace_members(wid uuid, member_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
declare added uuid[]; ch record;
begin
  if public.ws_role(wid) not in ('owner', 'admin') then raise exception 'not allowed'; end if;
  if (select count(*) from public.workspace_members where workspace_id = wid) >= 2000 then raise exception 'workspace is full'; end if;
  with ins as (
    insert into public.workspace_members (workspace_id, user_id)
    select wid, p.id from public.profiles p where p.id = any (coalesce(member_ids, '{}'::uuid[]))
    limit 200
    on conflict do nothing
    returning user_id
  )
  select coalesce(array_agg(user_id), '{}'::uuid[]) into added from ins;
  if cardinality(added) = 0 then return; end if;
  for ch in select conversation_id from public.workspace_channels where workspace_id = wid loop
    insert into public.conversation_members (conversation_id, user_id)
    select ch.conversation_id, u from unnest(added) u on conflict do nothing;
    perform public.group_note(ch.conversation_id, auth.uid(), 'added ' || public.names_of(added));
  end loop;
end;
$$;

create or replace function public.remove_workspace_member(wid uuid, who uuid)
returns void language plpgsql security definer set search_path = public as $$
declare mine text := public.ws_role(wid); theirs text; ch record;
begin
  if mine not in ('owner', 'admin') then raise exception 'not allowed'; end if;
  select role into theirs from public.workspace_members where workspace_id = wid and user_id = who;
  if theirs is null then return; end if;
  if theirs = 'owner' or (theirs = 'admin' and mine <> 'owner') then raise exception 'not allowed'; end if;
  delete from public.workspace_members where workspace_id = wid and user_id = who;
  for ch in select conversation_id from public.workspace_channels where workspace_id = wid loop
    delete from public.conversation_members where conversation_id = ch.conversation_id and user_id = who;
    perform public.group_note(ch.conversation_id, auth.uid(), 'removed ' || public.names_of(array[who]));
  end loop;
end;
$$;

-- Owner only: make someone an admin of the workspace (and of all its channels), or take it back.
create or replace function public.set_workspace_role(wid uuid, who uuid, make_admin boolean)
returns void language plpgsql security definer set search_path = public as $$
declare r text := case when make_admin then 'admin' else 'member' end;
begin
  if public.ws_role(wid) <> 'owner' then raise exception 'not allowed'; end if;
  update public.workspace_members set role = r where workspace_id = wid and user_id = who and role <> 'owner' and role <> r;
  if not found then return; end if;
  update public.conversation_members set role = r
  where user_id = who and conversation_id in (select conversation_id from public.workspace_channels where workspace_id = wid);
  perform public.group_note(wc.conversation_id, auth.uid(),
    case when make_admin then 'made ' || public.names_of(array[who]) || ' an admin' else 'removed ' || public.names_of(array[who]) || ' as admin' end)
  from public.workspace_channels wc where wc.workspace_id = wid;
end;
$$;

create or replace function public.leave_workspace(wid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare ch record;
begin
  if public.ws_role(wid) is null then return; end if;
  if public.ws_role(wid) = 'owner' then raise exception 'the owner cannot leave'; end if;
  for ch in select conversation_id from public.workspace_channels where workspace_id = wid loop
    perform public.group_note(ch.conversation_id, auth.uid(), 'left');
    delete from public.conversation_members where conversation_id = ch.conversation_id and user_id = auth.uid();
  end loop;
  delete from public.workspace_members where workspace_id = wid and user_id = auth.uid();
end;
$$;

-- Owner only. The channels stay as ordinary group chats, so no conversation is lost.
create or replace function public.delete_workspace(wid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.ws_role(wid) <> 'owner' then raise exception 'not allowed'; end if;
  delete from public.workspaces where id = wid;
end;
$$;

create or replace function public.create_workspace_channel(wid uuid, cname text)
returns uuid language plpgsql security definer set search_path = public as $$
declare t text := btrim(coalesce(cname, '')); wname text;
begin
  if public.ws_role(wid) not in ('owner', 'admin') then raise exception 'not allowed'; end if;
  if char_length(t) < 1 or char_length(t) > 30 then raise exception 'channel name must be 1 to 30 characters'; end if;
  if (select count(*) from public.workspace_channels where workspace_id = wid) >= 20 then raise exception 'too many channels'; end if;
  select name into wname from public.workspaces where id = wid;
  return public.ws_new_channel(wid, wname || ' · ' || t, 'channel');
end;
$$;

-- 15e. Group invite links ----------------------------------------------------------------------------
-- An admin can make a link (kinspirit.vercel.app/g/<code>) for a group. Anyone who opens it and has (or makes)
-- an account can join. The code is kept in a closed table, so only admins ever see it. A new code stops the
-- old link working; "turn off" removes the link. The general group is excluded: it has its own approval.
create table if not exists public.group_invites (
  conversation_id uuid primary key references public.conversations (id) on delete cascade,
  code            text not null unique,
  created_by      uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now()
);
alter table public.group_invites enable row level security;

create or replace function public.is_group_admin(cid uuid)
returns boolean language sql security definer set search_path = public stable as $$
  select exists (select 1 from public.conversation_members m
                 join public.conversations c on c.id = m.conversation_id
                 where m.conversation_id = cid and m.user_id = auth.uid() and m.role = 'admin' and c.kind = 'group');
$$;

-- The current link code, or null when there is none. Admins only.
create or replace function public.group_invite_get(cid uuid)
returns text language plpgsql security definer set search_path = public stable as $$
begin
  if not public.is_group_admin(cid) then raise exception 'not allowed'; end if;
  return (select code from public.group_invites where conversation_id = cid);
end;
$$;

-- Makes the link (or a brand new one when fresh = true, which stops the old link working).
create or replace function public.group_invite_make(cid uuid, fresh boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not public.is_group_admin(cid) then raise exception 'not allowed'; end if;
  if exists (select 1 from public.conversations where id = cid and direct_key = 'general') then raise exception 'no_link_general'; end if;
  select code into c from public.group_invites where conversation_id = cid;
  if c is not null and not coalesce(fresh, false) then return c; end if;
  c := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12) || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  insert into public.group_invites (conversation_id, code, created_by) values (cid, c, auth.uid())
  on conflict (conversation_id) do update set code = excluded.code, created_by = excluded.created_by, created_at = now();
  return c;
end;
$$;

create or replace function public.group_invite_off(cid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_group_admin(cid) then raise exception 'not allowed'; end if;
  delete from public.group_invites where conversation_id = cid;
end;
$$;

-- What a link points to, so the person can see the group before joining.
create or replace function public.group_invite_preview(link_code text)
returns table (conversation_id uuid, title text, members int, already boolean)
language sql security definer set search_path = public stable as $$
  select c.id, c.title, (select count(*)::int from public.conversation_members m where m.conversation_id = c.id),
         exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.user_id = auth.uid())
  from public.group_invites i join public.conversations c on c.id = i.conversation_id
  where i.code = left(coalesce(link_code, ''), 64) and auth.uid() is not null;
$$;

create or replace function public.join_group_by_code(link_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select i.conversation_id into cid from public.group_invites i where i.code = left(coalesce(link_code, ''), 64);
  if cid is null then raise exception 'invalid_link'; end if;
  if exists (select 1 from public.conversation_members m where m.conversation_id = cid and m.user_id = auth.uid()) then return cid; end if;
  if (select count(*) from public.conversation_members m where m.conversation_id = cid) >= 2000 then raise exception 'group is full'; end if;
  insert into public.conversation_members (conversation_id, user_id) values (cid, auth.uid()) on conflict do nothing;
  perform public.group_note(cid, auth.uid(), 'joined using the invite link');
  return cid;
end;
$$;

-- 15f. Group description and photo, pinned messages, pinned chats ------------------------------------
-- (The new columns on conversations and conversation_members are added just before my_conversations above.)
create table if not exists public.pinned_messages (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  message_id      uuid not null references public.messages (id) on delete cascade,
  pinned_by       uuid references public.profiles (id) on delete set null,
  pinned_at       timestamptz not null default now(),
  primary key (conversation_id, message_id)
);
alter table public.pinned_messages enable row level security;

-- A group's description and photo (members only).
create or replace function public.group_info(cid uuid)
returns table (description text, cover_url text, created_at timestamptz)
language plpgsql security definer set search_path = public stable as $$
begin
  if auth.uid() is null or not public.is_member(cid) then raise exception 'not allowed'; end if;
  return query select c.description, c.cover_url, c.created_at from public.conversations c where c.id = cid;
end;
$$;

-- Admins only.
create or replace function public.set_group_description(cid uuid, new_description text)
returns void language plpgsql security definer set search_path = public as $$
declare d text := nullif(btrim(coalesce(new_description, '')), '');
begin
  if not public.is_group_admin(cid) then raise exception 'not allowed'; end if;
  if d is not null and char_length(d) > 500 then raise exception 'description too long'; end if;
  update public.conversations set description = d where id = cid and description is distinct from d;
  if found then perform public.group_note(cid, auth.uid(), case when d is null then 'removed the group description' else 'changed the group description' end); end if;
end;
$$;

-- Admins only. The photo is uploaded to the public avatars bucket first; only such addresses are accepted.
create or replace function public.set_group_cover(cid uuid, new_url text)
returns void language plpgsql security definer set search_path = public as $$
declare u text := nullif(btrim(coalesce(new_url, '')), '');
begin
  if not public.is_group_admin(cid) then raise exception 'not allowed'; end if;
  if u is not null and (char_length(u) > 500 or u !~ '^https://[A-Za-z0-9.-]+/storage/v1/object/public/avatars/') then raise exception 'bad photo address'; end if;
  update public.conversations set cover_url = u where id = cid and cover_url is distinct from u;
  if found then perform public.group_note(cid, auth.uid(), case when u is null then 'removed the group photo' else 'changed the group photo' end); end if;
end;
$$;

-- Pin a chat to the top of my list (up to 3). Only I see it.
create or replace function public.pin_chat(cid uuid, pin boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_member(cid) then raise exception 'not allowed'; end if;
  if pin and (select count(*) from public.conversation_members where user_id = auth.uid() and pinned_at is not null and conversation_id <> cid) >= 3 then
    raise exception 'too many pinned chats';
  end if;
  update public.conversation_members set pinned_at = case when pin then now() else null end
  where conversation_id = cid and user_id = auth.uid();
end;
$$;

-- Pin a message to the top of its chat (up to 3; the oldest pin makes room). In groups only admins pin.
create or replace function public.pin_message(mid uuid, pin boolean)
returns void language plpgsql security definer set search_path = public as $$
declare cid uuid; k text; ck text;
begin
  select m.conversation_id, m.kind into cid, k from public.messages m where m.id = mid and m.deleted_at is null;
  if cid is null or auth.uid() is null or not public.is_member(cid) then raise exception 'not allowed'; end if;
  select c.kind into ck from public.conversations c where c.id = cid;
  if ck = 'group' and not public.is_group_admin(cid) then raise exception 'not allowed'; end if;
  if not pin then
    delete from public.pinned_messages where message_id = mid;
    return;
  end if;
  if k in ('system', 'call') then raise exception 'cannot pin that'; end if;
  insert into public.pinned_messages (conversation_id, message_id, pinned_by) values (cid, mid, auth.uid())
  on conflict (conversation_id, message_id) do update set pinned_at = now(), pinned_by = auth.uid();
  delete from public.pinned_messages p where p.conversation_id = cid and p.message_id in (
    select message_id from public.pinned_messages where conversation_id = cid order by pinned_at desc offset 3);
  if ck = 'group' then perform public.group_note(cid, auth.uid(), 'pinned a message'); end if;
end;
$$;

-- The messages pinned in a chat, newest pin first.
create or replace function public.pinned_messages_for(cid uuid)
returns setof public.messages
language sql security definer set search_path = public stable as $$
  select m.* from public.pinned_messages p join public.messages m on m.id = p.message_id
  where p.conversation_id = cid and m.deleted_at is null and public.is_member(cid)
  order by p.pinned_at desc;
$$;

-- 15g. Communities and their sub-groups ---------------------------------------------------------------
-- A community is a home for several related groups (a church with its youth, choir and prayer groups).
-- It always has an Announcements group (only admins post) that every community member is in. Other
-- sub-groups are opt-in: members see the list and join the ones they want. Closed tables: the app uses
-- the functions below.
create table if not exists public.communities (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 60),
  description text check (description is null or char_length(description) <= 500),
  created_by  uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now()
);
create table if not exists public.community_members (
  community_id uuid not null references public.communities (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  role         text not null default 'member' check (role in ('owner', 'admin', 'member')),
  joined_at    timestamptz not null default now(),
  primary key (community_id, user_id)
);
create index if not exists community_members_user_idx on public.community_members (user_id);
create table if not exists public.community_groups (
  community_id    uuid not null references public.communities (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  kind            text not null default 'group' check (kind in ('announcements', 'group')),
  primary key (community_id, conversation_id)
);
alter table public.communities enable row level security;
alter table public.community_members enable row level security;
alter table public.community_groups enable row level security;

create or replace function public.comm_role(cid uuid)
returns text language sql security definer set search_path = public stable as $$
  select role from public.community_members where community_id = cid and user_id = auth.uid();
$$;

create or replace function public.create_community(cname text, cdesc text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  t  text := btrim(coalesce(cname, ''));
  d  text := nullif(btrim(coalesce(cdesc, '')), '');
  cid uuid; gid uuid;
begin
  if me is null then raise exception 'not signed in'; end if;
  if char_length(t) < 1 or char_length(t) > 60 then raise exception 'community name must be 1 to 60 characters'; end if;
  if d is not null and char_length(d) > 500 then raise exception 'description too long'; end if;
  if (select count(*) from public.communities c where c.created_by = me) >= 5 then raise exception 'too many communities'; end if;
  insert into public.communities (name, description, created_by) values (t, d, me) returning id into cid;
  insert into public.community_members (community_id, user_id, role) values (cid, me, 'owner');
  insert into public.conversations (kind, title, created_by, only_admins_send)
  values ('group', left(t || ' · Announcements', 60), me, true) returning id into gid;
  insert into public.conversation_members (conversation_id, user_id, role) values (gid, me, 'admin');
  insert into public.community_groups (community_id, conversation_id, kind) values (cid, gid, 'announcements');
  perform public.group_note(gid, me, 'created this community');
  return cid;
end;
$$;

create or replace function public.my_communities()
returns table (id uuid, name text, description text, my_role text, members int, groups int)
language sql security definer set search_path = public stable as $$
  select c.id, c.name, c.description, m.role,
         (select count(*)::int from public.community_members x where x.community_id = c.id),
         (select count(*)::int from public.community_groups g where g.community_id = c.id)
  from public.communities c join public.community_members m on m.community_id = c.id and m.user_id = auth.uid()
  order by c.name;
$$;

-- One community with its people and groups (members only). Each group says whether I am in it.
create or replace function public.community_details(cid uuid)
returns jsonb language plpgsql security definer set search_path = public stable as $$
begin
  if public.comm_role(cid) is null then raise exception 'not allowed'; end if;
  return (
    select jsonb_build_object(
      'id', c.id, 'name', c.name, 'description', c.description, 'my_role', public.comm_role(cid),
      'members', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url, 'role', cm.role)
                        order by case cm.role when 'owner' then 0 when 'admin' then 1 else 2 end, p.username), '[]'::jsonb)
                  from public.community_members cm join public.profiles p on p.id = cm.user_id where cm.community_id = c.id),
      'groups', (select coalesce(jsonb_agg(jsonb_build_object(
                        'id', v.id, 'title', v.title, 'kind', v.kind, 'cover_url', v.cover_url, 'members', v.members, 'joined', v.joined)
                        order by case v.kind when 'announcements' then 0 else 1 end, v.title), '[]'::jsonb)
                 from (select g.conversation_id as id, cv.title, g.kind, cv.cover_url,
                              (select count(*)::int from public.conversation_members x where x.conversation_id = g.conversation_id) as members,
                              exists (select 1 from public.conversation_members x where x.conversation_id = g.conversation_id and x.user_id = auth.uid()) as joined
                       from public.community_groups g join public.conversations cv on cv.id = g.conversation_id
                       where g.community_id = c.id) v)
    ) from public.communities c where c.id = cid);
end;
$$;

create or replace function public.add_community_members(cid uuid, member_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
declare added uuid[]; gid uuid;
begin
  if public.comm_role(cid) not in ('owner', 'admin') then raise exception 'not allowed'; end if;
  if (select count(*) from public.community_members where community_id = cid) >= 2000 then raise exception 'community is full'; end if;
  with ins as (
    insert into public.community_members (community_id, user_id)
    select cid, p.id from public.profiles p where p.id = any (coalesce(member_ids, '{}'::uuid[]))
    limit 200
    on conflict do nothing
    returning user_id
  )
  select coalesce(array_agg(user_id), '{}'::uuid[]) into added from ins;
  if cardinality(added) = 0 then return; end if;
  select conversation_id into gid from public.community_groups where community_id = cid and kind = 'announcements';
  insert into public.conversation_members (conversation_id, user_id)
  select gid, u from unnest(added) u on conflict do nothing;
  perform public.group_note(gid, auth.uid(), 'added ' || public.names_of(added));
end;
$$;

create or replace function public.remove_community_member(cid uuid, who uuid)
returns void language plpgsql security definer set search_path = public as $$
declare mine text := public.comm_role(cid); theirs text; gid uuid;
begin
  if mine not in ('owner', 'admin') then raise exception 'not allowed'; end if;
  select role into theirs from public.community_members where community_id = cid and user_id = who;
  if theirs is null then return; end if;
  if theirs = 'owner' or (theirs = 'admin' and mine <> 'owner') then raise exception 'not allowed'; end if;
  delete from public.community_members where community_id = cid and user_id = who;
  select conversation_id into gid from public.community_groups where community_id = cid and kind = 'announcements';
  perform public.group_note(gid, auth.uid(), 'removed ' || public.names_of(array[who]));
  delete from public.conversation_members
  where user_id = who and conversation_id in (select conversation_id from public.community_groups where community_id = cid);
end;
$$;

-- Owner only: make someone an admin of the community (and of its groups they are in), or take it back.
create or replace function public.set_community_role(cid uuid, who uuid, make_admin boolean)
returns void language plpgsql security definer set search_path = public as $$
declare r text := case when make_admin then 'admin' else 'member' end; gid uuid;
begin
  if public.comm_role(cid) <> 'owner' then raise exception 'not allowed'; end if;
  update public.community_members set role = r where community_id = cid and user_id = who and role <> 'owner' and role <> r;
  if not found then return; end if;
  update public.conversation_members set role = r
  where user_id = who and conversation_id in (select conversation_id from public.community_groups where community_id = cid);
  select conversation_id into gid from public.community_groups where community_id = cid and kind = 'announcements';
  perform public.group_note(gid, auth.uid(),
    case when make_admin then 'made ' || public.names_of(array[who]) || ' an admin' else 'removed ' || public.names_of(array[who]) || ' as admin' end);
end;
$$;

create or replace function public.leave_community(cid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare gid uuid;
begin
  if public.comm_role(cid) is null then return; end if;
  if public.comm_role(cid) = 'owner' then raise exception 'the owner cannot leave'; end if;
  select conversation_id into gid from public.community_groups where community_id = cid and kind = 'announcements';
  perform public.group_note(gid, auth.uid(), 'left');
  delete from public.conversation_members
  where user_id = auth.uid() and conversation_id in (select conversation_id from public.community_groups where community_id = cid);
  delete from public.community_members where community_id = cid and user_id = auth.uid();
end;
$$;

-- Owner only. The groups stay as ordinary group chats, so no conversation is lost.
create or replace function public.delete_community(cid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.comm_role(cid) <> 'owner' then raise exception 'not allowed'; end if;
  delete from public.communities where id = cid;
end;
$$;

-- Community admins add a sub-group. They are its first admin; other members join it themselves.
create or replace function public.create_community_group(cid uuid, gname text)
returns uuid language plpgsql security definer set search_path = public as $$
declare t text := btrim(coalesce(gname, '')); cname text; gid uuid;
begin
  if public.comm_role(cid) not in ('owner', 'admin') then raise exception 'not allowed'; end if;
  if char_length(t) < 1 or char_length(t) > 30 then raise exception 'group name must be 1 to 30 characters'; end if;
  if (select count(*) from public.community_groups where community_id = cid) >= 31 then raise exception 'too many groups'; end if;
  select name into cname from public.communities where id = cid;
  insert into public.conversations (kind, title, created_by) values ('group', left(cname || ' · ' || t, 60), auth.uid()) returning id into gid;
  insert into public.conversation_members (conversation_id, user_id, role) values (gid, auth.uid(), 'admin');
  insert into public.community_groups (community_id, conversation_id, kind) values (cid, gid, 'group');
  perform public.group_note(gid, auth.uid(), 'created this group');
  return gid;
end;
$$;

-- Any community member may join any sub-group of their community.
create or replace function public.join_community_group(cid uuid, gid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.comm_role(cid) is null then raise exception 'not allowed'; end if;
  if not exists (select 1 from public.community_groups where community_id = cid and conversation_id = gid) then raise exception 'not allowed'; end if;
  if exists (select 1 from public.conversation_members where conversation_id = gid and user_id = auth.uid()) then return; end if;
  if (select count(*) from public.conversation_members where conversation_id = gid) >= 2000 then raise exception 'group is full'; end if;
  insert into public.conversation_members (conversation_id, user_id, role)
  values (gid, auth.uid(), case when public.comm_role(cid) in ('owner', 'admin') then 'admin' else 'member' end);
  perform public.group_note(gid, auth.uid(), 'joined');
end;
$$;

-- 15h. "Someone added you" notices ----------------------------------------------------------------------
-- Adding a contact is one-sided. The person added is told once (push + a list in Contacts) and can add
-- back. One notice per pair for good, so adding and removing again cannot be used to nag someone.
create table if not exists public.contact_notices (
  owner      uuid not null references public.profiles (id) on delete cascade,
  contact_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  seen_at    timestamptz,
  primary key (owner, contact_id)
);
create index if not exists contact_notices_target_idx on public.contact_notices (contact_id, created_at desc);
alter table public.contact_notices enable row level security;

create or replace function public.notify_contact_added()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare fresh boolean := false; cfg record;
begin
  insert into public.contact_notices (owner, contact_id) values (new.owner, new.contact_id) on conflict do nothing;
  get diagnostics fresh = row_count;
  if not fresh then return new; end if;
  if exists (select 1 from public.blocks b where (b.blocker = new.contact_id and b.blocked = new.owner)
                                              or (b.blocker = new.owner and b.blocked = new.contact_id)) then
    return new;
  end if;
  select url, secret into cfg from public.push_config where id = 1;
  if cfg.url is null or cfg.secret is null then return new; end if;
  begin
    perform net.http_post(
      url := cfg.url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', cfg.secret),
      body := jsonb_build_object('kind', 'contact_added', 'owner', new.owner, 'contact_id', new.contact_id),
      timeout_milliseconds := 3000
    );
  exception when others then null;
  end;
  return new;
end; $$;
drop trigger if exists contacts_notify_added on public.contacts;
create trigger contacts_notify_added after insert on public.contacts
  for each row execute function public.notify_contact_added();

-- People who added me and whom I have not added back (newest first).
create or replace function public.added_me()
returns table (id uuid, username text, avatar_url text, added_at timestamptz, seen boolean)
language sql security definer set search_path = public stable as $$
  select p.id, p.username, p.avatar_url, n.created_at, (n.seen_at is not null)
  from public.contact_notices n
  join public.profiles p on p.id = n.owner
  join public.contacts c on c.owner = n.owner and c.contact_id = n.contact_id
  where n.contact_id = auth.uid()
    and not exists (select 1 from public.contacts mine where mine.owner = auth.uid() and mine.contact_id = n.owner)
    and not exists (select 1 from public.blocks b where (b.blocker = auth.uid() and b.blocked = n.owner) or (b.blocker = n.owner and b.blocked = auth.uid()))
  order by n.created_at desc
  limit 50;
$$;

create or replace function public.mark_added_seen()
returns void language sql security definer set search_path = public as $$
  update public.contact_notices set seen_at = now() where contact_id = auth.uid() and seen_at is null;
$$;

-- 15i. Who is online ----------------------------------------------------------------------------------
-- Each open app says "I am here" every 45 seconds (ping_presence). Someone counts as online for 90 seconds
-- after their last ping. Three choices in Settings: available, busy (shown as busy) and invisible (shown as
-- offline, with no "last seen"). Only people who share a chat with me can see anyone's status. The columns
-- cannot be read or written directly: only through the functions below.
alter table public.profiles add column if not exists presence text not null default 'available';
do $$ begin
  alter table public.profiles add constraint profiles_presence_check check (presence in ('available', 'busy', 'invisible'));
exception when duplicate_object then null; end $$;
alter table public.profiles add column if not exists last_seen timestamptz;

create or replace function public.ping_presence()
returns void language sql security definer set search_path = public as $$
  update public.profiles set last_seen = now()
  where id = auth.uid() and (last_seen is null or last_seen < now() - interval '20 seconds');
$$;

create or replace function public.set_presence(new_state text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if new_state is null or new_state not in ('available', 'busy', 'invisible') then raise exception 'bad status'; end if;
  update public.profiles set presence = new_state, last_seen = now() where id = auth.uid();
end;
$$;

create or replace function public.my_presence()
returns text language sql security definer set search_path = public stable as $$
  select presence from public.profiles where id = auth.uid();
$$;

-- "online", "busy" or "offline" for each person I share a chat with (and me). last_seen is null for
-- people who chose invisible, and for people who have never opened the app.
create or replace function public.presence_of(ids uuid[])
returns table (id uuid, state text, last_seen timestamptz)
language sql security definer set search_path = public stable as $$
  select p.id,
         case when p.presence = 'invisible' or p.last_seen is null or p.last_seen < now() - interval '90 seconds' then 'offline'
              when p.presence = 'busy' then 'busy'
              else 'online' end,
         case when p.presence = 'invisible' and p.id <> auth.uid() then null else p.last_seen end
  from public.profiles p
  where p.id = any (coalesce(ids, '{}'::uuid[]))
    and (p.id = auth.uid()
         or exists (select 1 from public.conversation_members a
                    join public.conversation_members b on b.conversation_id = a.conversation_id
                    where a.user_id = auth.uid() and b.user_id = p.id))
  limit 2000;
$$;

-- How many people in a chat are online right now (busy people count; invisible ones do not).
create or replace function public.group_online_count(cid uuid)
returns table (online int, total int)
language sql security definer set search_path = public stable as $$
  select (count(*) filter (where p.presence <> 'invisible' and p.last_seen >= now() - interval '90 seconds'))::int,
         count(*)::int
  from public.conversation_members m
  join public.profiles p on p.id = m.user_id
  where m.conversation_id = cid and public.is_member(cid);
$$;

-- 16. Function access (one place, for every function) -----------------------------------------
-- Only signed-in users may run these.
do $$
declare f text;
begin
  foreach f in array array[
    'username_available(text)', 'username_locked_until()',
    'meeting_state(uuid)', 'meeting_can_chat(uuid)', 'send_meeting_message(uuid, text)', 'meeting_messages_since(uuid, timestamptz)', 'create_meeting(text, timestamptz, int, uuid[])', 'my_meetings()', 'meeting_details(uuid)', 'cancel_meeting(uuid)', 'is_member(uuid)',
    'search_profiles(text)', 'my_contacts()', 'add_contact(uuid)', 'remove_contact(uuid)',
    'start_direct_chat(uuid)', 'my_conversations()', 'mark_read(uuid)',
    'create_group(text, uuid[])', 'group_members(uuid)', 'add_group_members(uuid, uuid[])',
    'remove_group_member(uuid, uuid)', 'set_group_admin(uuid, uuid, boolean)', 'rename_group(uuid, text)',
    'leave_group(uuid)', 'audio_saved(uuid)', 'call_info(uuid)',
    'start_call(uuid)', 'invite_to_call(uuid, uuid)', 'incoming_calls()', 'answer_call(uuid)', 'decline_call(uuid)', 'end_call(uuid, boolean)',
    'edit_message(uuid, text)', 'delete_message(uuid)',
    'block_user(uuid)', 'unblock_user(uuid)', 'my_blocks()', 'report_user(uuid, text, uuid, uuid)',
    'save_push_subscription(text, text, text)', 'remove_push_subscription(text)',
    'react(uuid, text)', 'conversation_reactions(uuid)', 'general_status()', 'request_general()',
    'join_requests_for(uuid)', 'review_join_request(uuid, uuid, boolean)',
    'match_phones(text[])', 'set_discoverable(boolean)', 'my_discoverable()',
    'mark_delivered()', 'chat_receipts(uuid)', 'profile_by_username(text)',
    'set_typing(uuid, boolean)', 'who_typing(uuid)', 'delete_my_account()',
    'can_send(uuid)', 'group_rules(uuid)', 'set_group_rules(uuid, boolean, boolean)',
    'create_workspace(text)', 'my_workspaces()', 'workspace_details(uuid)', 'add_workspace_members(uuid, uuid[])', 'remove_workspace_member(uuid, uuid)',
    'set_workspace_role(uuid, uuid, boolean)', 'leave_workspace(uuid)', 'delete_workspace(uuid)', 'create_workspace_channel(uuid, text)',
    'group_info(uuid)', 'set_group_description(uuid, text)', 'set_group_cover(uuid, text)', 'pin_chat(uuid, boolean)', 'pin_message(uuid, boolean)', 'pinned_messages_for(uuid)',
    'group_invite_get(uuid)', 'group_invite_make(uuid, boolean)', 'group_invite_off(uuid)', 'group_invite_preview(text)', 'join_group_by_code(text)',
    'create_community(text, text)', 'my_communities()', 'community_details(uuid)', 'add_community_members(uuid, uuid[])', 'remove_community_member(uuid, uuid)',
    'set_community_role(uuid, uuid, boolean)', 'leave_community(uuid)', 'delete_community(uuid)', 'create_community_group(uuid, text)', 'join_community_group(uuid, uuid)',
    'added_me()', 'mark_added_seen()',
    'ping_presence()', 'set_presence(text)', 'my_presence()', 'presence_of(uuid[])', 'group_online_count(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- The Edge Functions (send-push, cleanup-files) use the server key. New projects do not hand out table
-- access automatically, so grant exactly what they need.
grant usage on schema public to service_role;
grant select on public.messages, public.conversations, public.conversation_members,
                public.profiles, public.blocks to service_role;
grant update on public.messages to service_role;
grant select, delete on public.push_subscriptions to service_role;

-- Internal only: the app can never call these directly.
revoke all on function public.is_blocked_between(uuid, uuid) from public, anon, authenticated;
revoke all on function public.touch_conversation()           from public, anon, authenticated;
revoke all on function public.messages_guard()               from public, anon, authenticated;
revoke all on function public.group_note(uuid, uuid, text)   from public, anon, authenticated;
revoke all on function public.names_of(uuid[])               from public, anon, authenticated;
revoke all on function public.ws_role(uuid)                  from public, anon, authenticated;
revoke all on function public.comm_role(uuid)                from public, anon, authenticated;
revoke all on function public.is_group_admin(uuid)           from public, anon, authenticated;
revoke all on function public.ws_new_channel(uuid, text, text) from public, anon, authenticated;
revoke all on function public.notify_push()                  from public, anon, authenticated;
revoke all on function public.notify_contact_added()        from public, anon, authenticated;

-- 17. Call links ------------------------------------------------------------------------------
create table if not exists public.call_links (
  conversation_id uuid primary key references public.conversations (id) on delete cascade,
  code            text not null unique,
  created_by      uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null
);
alter table public.call_links enable row level security; -- closed table: the app only uses the functions below
revoke all on public.call_links from anon, authenticated;

-- Members of the chat make (or re-use) the link for this call.
create or replace function public.call_link_make(cid uuid, fresh boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if auth.uid() is null or not public.is_member(cid) then raise exception 'link_members_only'; end if;
  select code into c from public.call_links where conversation_id = cid and expires_at > now();
  if c is not null and not coalesce(fresh, false) then
    update public.call_links set expires_at = now() + interval '12 hours' where conversation_id = cid;
    return c;
  end if;
  c := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12) || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  insert into public.call_links (conversation_id, code, created_by, expires_at)
  values (cid, c, auth.uid(), now() + interval '12 hours')
  on conflict (conversation_id) do update
    set code = excluded.code, created_by = excluded.created_by, created_at = now(), expires_at = excluded.expires_at;
  return c;
end;
$$;

-- What a link points to, so the person sees whose call it is before joining.
create or replace function public.call_link_preview(link_code text)
returns table (title text, by text, kind text)
language sql security definer set search_path = public stable as $$
  select case when c.kind = 'group' then coalesce(c.title, 'Group call') else 'Call with @' || coalesce(p.username, 'a friend') end,
         p.username, c.kind
  from public.call_links l
  join public.conversations c on c.id = l.conversation_id
  left join public.profiles p on p.id = l.created_by
  where l.code = left(coalesce(link_code, ''), 64) and l.expires_at > now() and auth.uid() is not null;
$$;

-- Joining by link. People who are not in the chat get a call pass only (they do not join the chat itself).
create or replace function public.join_call_by_link(link_code text)
returns table (conversation_id uuid, title text, kind text, guest boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare me uuid := auth.uid(); l record; k text; t text; member boolean; iid uuid;
begin
  if me is null then raise exception 'not allowed'; end if;
  select * into l from public.call_links where code = left(coalesce(link_code, ''), 64) and expires_at > now();
  if not found then raise exception 'link_expired'; end if;
  if l.created_by is not null and l.created_by <> me and public.is_blocked_between(me, l.created_by) then
    raise exception 'cannot join this call right now';
  end if;
  select c.kind, case when c.kind = 'group' then coalesce(c.title, 'Group call') else 'Call' end into k, t
    from public.conversations c where c.id = l.conversation_id;
  member := exists (select 1 from public.conversation_members m where m.conversation_id = l.conversation_id and m.user_id = me);
  if not member then
    select i.id into iid from public.call_invites i
     where i.conversation_id = l.conversation_id and i.user_id = me and i.created_at > now() - interval '12 hours'
     order by i.created_at desc limit 1;
    if iid is null then
      insert into public.call_invites (conversation_id, user_id, invited_by, status)
      values (l.conversation_id, me, coalesce(l.created_by, me), 'answered');
    else
      update public.call_invites set status = 'answered', created_at = now() where id = iid;
    end if;
  end if;
  return query select l.conversation_id, t, k, not member;
end;
$$;


-- 18. Admin side (step 80) --------------------------------------------------------------------
-- Step 80: the admin side. Reports queue, warn / suspend / ban, a log of every action, and basic numbers.
-- Safe to run more than once. After running it, make yourself the owner (see the bottom of this file).

-- 0. Tidy-up for step 79: only signed-in people may call the call-link functions.
revoke all on function public.call_link_make(uuid, boolean) from public;
revoke all on function public.call_link_preview(text)       from public;
revoke all on function public.join_call_by_link(text)       from public;
grant execute on function public.call_link_make(uuid, boolean) to authenticated;
grant execute on function public.call_link_preview(text)       to authenticated;
grant execute on function public.join_call_by_link(text)       to authenticated;

-- 1. Who is an admin. Closed table: nobody can read or change it from the app.
create table if not exists public.admins (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  role       text not null check (role in ('owner', 'moderator')),
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;

-- 2. Reports get a status, so the queue can be worked through.
alter table public.reports add column if not exists status     text not null default 'open';
alter table public.reports add column if not exists handled_by uuid references public.profiles (id) on delete set null;
alter table public.reports add column if not exists handled_at timestamptz;
alter table public.reports add column if not exists note       text;
alter table public.reports drop constraint if exists reports_status_chk;
alter table public.reports add constraint reports_status_chk check (status in ('open', 'dismissed', 'actioned'));
create index if not exists reports_status_idx   on public.reports (status, created_at desc);
create index if not exists reports_reported_idx on public.reports (reported);

-- 3. Everything done to a person is written down here (warnings, suspensions, bans, lifting them).
create table if not exists public.sanctions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (kind in ('warning', 'suspension', 'ban', 'lifted')),
  reason     text not null,
  until      timestamptz,
  by_admin   uuid references public.profiles (id) on delete set null,
  report_id  uuid references public.reports (id) on delete set null,
  seen_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists sanctions_user_idx on public.sanctions (user_id, created_at desc);
alter table public.sanctions enable row level security;
revoke all on public.sanctions from anon, authenticated;

-- A person's own standing. These columns are not readable or editable from the app (column rights are limited).
alter table public.profiles add column if not exists suspended_until timestamptz;
alter table public.profiles add column if not exists banned_at       timestamptz;

-- 4. Internal helpers (the app can never call these directly).
create or replace function public._admin_check()
returns text language plpgsql security definer set search_path = public stable as $$
declare r text;
begin
  select role into r from public.admins where user_id = auth.uid();
  if r is null then raise exception 'not_admin'; end if;
  return r;
end;
$$;

create or replace function public.is_restricted()
returns boolean language sql security definer set search_path = public stable as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and (p.banned_at is not null or p.suspended_until > now())
  );
$$;

create or replace function public._state_of(uid uuid)
returns text language sql security definer set search_path = public stable as $$
  select case when p.banned_at is not null then 'banned'
              when p.suspended_until > now() then 'suspended'
              else 'ok' end
  from public.profiles p where p.id = uid;
$$;

-- Suspended or banned people cannot post anywhere (this is the rule messages are checked against).
create or replace function public.can_send(cid uuid)
returns boolean
language sql security definer set search_path = public stable as $$
  select not public.is_restricted() and exists (
    select 1 from public.conversation_members m
    join public.conversations c on c.id = m.conversation_id
    where m.conversation_id = cid and m.user_id = auth.uid()
      and (c.kind <> 'group' or not c.only_admins_send or m.role = 'admin')
  );
$$;

-- 5. What the app shows the person themselves.
create or replace function public.my_status()
returns jsonb language plpgsql security definer set search_path = public stable as $$
declare me uuid := auth.uid(); p record; s record;
begin
  if me is null then return jsonb_build_object('state', 'ok'); end if;
  select banned_at, suspended_until into p from public.profiles where id = me;
  if p.banned_at is not null then
    select reason into s from public.sanctions where user_id = me and kind = 'ban' order by created_at desc limit 1;
    return jsonb_build_object('state', 'banned', 'reason', s.reason);
  end if;
  if p.suspended_until > now() then
    select reason into s from public.sanctions where user_id = me and kind = 'suspension' order by created_at desc limit 1;
    return jsonb_build_object('state', 'suspended', 'reason', s.reason, 'until', p.suspended_until);
  end if;
  select id, reason into s from public.sanctions where user_id = me and kind = 'warning' and seen_at is null order by created_at limit 1;
  if found then return jsonb_build_object('state', 'warned', 'reason', s.reason, 'id', s.id); end if;
  return jsonb_build_object('state', 'ok');
end;
$$;

create or replace function public.ack_warning(wid uuid)
returns void language sql security definer set search_path = public as $$
  update public.sanctions set seen_at = now() where id = wid and user_id = auth.uid() and kind = 'warning';
$$;

-- 6. Admin functions. Each one checks the caller is an admin, on the server.
create or replace function public.admin_role()
returns text language sql security definer set search_path = public stable as $$
  select role from public.admins where user_id = auth.uid();
$$;

create or replace function public.admin_stats()
returns jsonb language plpgsql security definer set search_path = public stable as $$
begin
  perform public._admin_check();
  return jsonb_build_object(
    'users',        (select count(*) from public.profiles),
    'new_7d',       (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'active_24h',   (select count(*) from public.profiles where last_seen > now() - interval '24 hours'),
    'messages_24h', (select count(*) from public.messages where created_at > now() - interval '24 hours'),
    'groups',       (select count(*) from public.conversations where kind = 'group'),
    'open_reports', (select count(*) from public.reports where status = 'open'),
    'suspended',    (select count(*) from public.profiles where suspended_until > now() and banned_at is null),
    'banned',       (select count(*) from public.profiles where banned_at is not null)
  );
end;
$$;

-- The reports queue. Shows only the message that was reported (not the rest of the chat).
create or replace function public.admin_reports(p_status text default 'open', lim int default 30, before timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public stable as $$
declare out jsonb;
begin
  perform public._admin_check();
  select coalesce(jsonb_agg(x order by (x->>'created_at') desc), '[]'::jsonb) into out from (
    select jsonb_build_object(
      'id', r.id, 'created_at', r.created_at, 'status', r.status, 'reason', r.reason, 'note', r.note, 'handled_at', r.handled_at,
      'reporter', jsonb_build_object('id', rp.id, 'username', rp.username),
      'reported', jsonb_build_object(
        'id', rd.id, 'username', rd.username, 'avatar_url', rd.avatar_url, 'joined', rd.created_at, 'state', public._state_of(rd.id),
        'open_reports', (select count(*) from public.reports o where o.reported = rd.id and o.status = 'open'),
        'past_actions', (select count(*) from public.sanctions s where s.user_id = rd.id and s.kind <> 'lifted')),
      'message', case when m.id is null then null else jsonb_build_object(
        'id', m.id, 'kind', m.kind, 'body', left(m.body, 500), 'created_at', m.created_at,
        'deleted', m.deleted_at is not null, 'by', su.username, 'by_reported', m.sender_id = r.reported) end,
      'chat', case when c.id is null then null else jsonb_build_object('id', c.id, 'kind', c.kind, 'title', c.title) end
    ) as x
    from public.reports r
    join public.profiles rp on rp.id = r.reporter
    join public.profiles rd on rd.id = r.reported
    left join public.messages m on m.id = r.message_id
    left join public.profiles su on su.id = m.sender_id
    left join public.conversations c on c.id = r.conversation_id
    where r.status = p_status and (before is null or r.created_at < before)
    order by r.created_at desc
    limit least(greatest(lim, 1), 100)
  ) q;
  return out;
end;
$$;

create or replace function public.admin_find_users(q text)
returns jsonb language plpgsql security definer set search_path = public stable as $$
declare t text := lower(regexp_replace(coalesce(q, ''), '^@', ''));
begin
  perform public._admin_check();
  if length(t) < 2 then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'joined', p.created_at,
             'state', public._state_of(p.id),
             'open_reports', (select count(*) from public.reports o where o.reported = p.id and o.status = 'open'))
           order by (p.username = t) desc, p.username)
    from (select * from public.profiles where username like t || '%' or username like '%' || t || '%' order by username limit 20) p
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_user(uid uuid)
returns jsonb language plpgsql security definer set search_path = public stable as $$
declare p record;
begin
  perform public._admin_check();
  select id, username, avatar_url, created_at, bio into p from public.profiles where id = uid;
  if not found then return null; end if;
  return jsonb_build_object(
    'id', p.id, 'username', p.username, 'avatar_url', p.avatar_url, 'joined', p.created_at, 'bio', p.bio,
    'state', public._state_of(p.id),
    'is_admin', exists (select 1 from public.admins a where a.user_id = p.id),
    'reports_against', (select count(*) from public.reports where reported = p.id),
    'reports_open', (select count(*) from public.reports where reported = p.id and status = 'open'),
    'reports_filed', (select count(*) from public.reports where reporter = p.id),
    'groups', (select count(*) from public.conversation_members m join public.conversations c on c.id = m.conversation_id where m.user_id = p.id and c.kind = 'group'),
    'history', coalesce((select jsonb_agg(jsonb_build_object('kind', s.kind, 'reason', s.reason, 'until', s.until, 'at', s.created_at, 'by', a.username) order by s.created_at desc)
                from (select * from public.sanctions where user_id = p.id order by created_at desc limit 20) s left join public.profiles a on a.id = s.by_admin), '[]'::jsonb),
    'recent_reports', coalesce((select jsonb_agg(jsonb_build_object('reason', r.reason, 'status', r.status, 'at', r.created_at) order by r.created_at desc)
                from (select * from public.reports where reported = p.id order by created_at desc limit 10) r), '[]'::jsonb)
  );
end;
$$;

-- warn / suspend / ban / lift / dismiss. Moderators can warn, suspend and dismiss; only owners can ban or lift.
-- Returns what the server (Edge Function) must do to the login itself: block it for that many hours, or unblock it.
create or replace function public.admin_apply(target uuid, act text, reason text default null, hours int default null, rid uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare role text; why text := left(btrim(coalesce(reason, '')), 500); until_at timestamptz; me uuid := auth.uid();
begin
  role := public._admin_check();
  if act not in ('warn', 'suspend', 'ban', 'lift', 'dismiss') then raise exception 'bad_action'; end if;

  if act = 'dismiss' then
    update public.reports set status = 'dismissed', handled_by = me, handled_at = now(), note = nullif(why, '')
     where id = rid and status = 'open';
    return jsonb_build_object('ok', true, 'auth', null);
  end if;

  if target is null or target = me then raise exception 'bad_target'; end if;
  if exists (select 1 from public.admins where user_id = target) then raise exception 'target_is_admin'; end if;
  if not exists (select 1 from public.profiles where id = target) then raise exception 'bad_target'; end if;
  if length(why) < 3 then raise exception 'reason_needed'; end if;
  if act in ('ban', 'lift') and role <> 'owner' then raise exception 'owner_only'; end if;

  if act = 'warn' then
    insert into public.sanctions (user_id, kind, reason, by_admin, report_id) values (target, 'warning', why, me, rid);
  elsif act = 'suspend' then
    if hours is null or hours < 1 or hours > 720 then raise exception 'bad_hours'; end if;
    until_at := now() + make_interval(hours => hours);
    update public.profiles set suspended_until = until_at where id = target;
    insert into public.sanctions (user_id, kind, reason, until, by_admin, report_id) values (target, 'suspension', why, until_at, me, rid);
  elsif act = 'ban' then
    update public.profiles set banned_at = now() where id = target;
    insert into public.sanctions (user_id, kind, reason, by_admin, report_id) values (target, 'ban', why, me, rid);
  elsif act = 'lift' then
    update public.profiles set banned_at = null, suspended_until = null where id = target;
    insert into public.sanctions (user_id, kind, reason, by_admin) values (target, 'lifted', why, me);
  end if;

  if act <> 'lift' then
    update public.reports set status = 'actioned', handled_by = me, handled_at = now(), note = why
     where reported = target and status = 'open';
  end if;

  return jsonb_build_object('ok', true,
    'auth', case act when 'ban' then 'ban' when 'suspend' then 'suspend' when 'lift' then 'lift' else null end,
    'hours', case act when 'suspend' then hours else null end);
end;
$$;

-- The log of what admins did, newest first.
create or replace function public.admin_log(lim int default 50)
returns jsonb language plpgsql security definer set search_path = public stable as $$
begin
  perform public._admin_check();
  return coalesce((
    select jsonb_agg(e order by (e->>'at') desc) from (
      select jsonb_build_object('kind', s.kind, 'reason', s.reason, 'until', s.until, 'at', s.created_at, 'user', u.username, 'by', a.username) as e
        from public.sanctions s join public.profiles u on u.id = s.user_id left join public.profiles a on a.id = s.by_admin
      union all
      select jsonb_build_object('kind', 'dismissed', 'reason', r.note, 'until', null, 'at', r.handled_at, 'user', u.username, 'by', a.username)
        from public.reports r join public.profiles u on u.id = r.reported left join public.profiles a on a.id = r.handled_by
       where r.status = 'dismissed' and r.handled_at is not null
      order by 1 desc limit least(greatest(lim, 1), 200)
    ) q
  ), '[]'::jsonb);
end;
$$;

-- 7. Function access.
revoke all on function public._admin_check()   from public, anon, authenticated;
revoke all on function public.is_restricted()  from public, anon, authenticated;
revoke all on function public._state_of(uuid)  from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'my_status()', 'ack_warning(uuid)', 'admin_role()', 'admin_stats()', 'admin_reports(text, int, timestamptz)',
    'admin_find_users(text)', 'admin_user(uuid)', 'admin_apply(uuid, text, text, int, uuid)', 'admin_log(int)'
  ] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- The login itself is blocked by the "admin-action" Edge Function (it needs the server key). Nothing to do here.

-- 8. MAKE YOURSELF THE OWNER. Replace YOUR_USERNAME with your Kinspirit username, then run just this line:
-- insert into public.admins (user_id, role) select id, 'owner' from public.profiles where username = 'YOUR_USERNAME' on conflict (user_id) do update set role = 'owner';
-- Add a helper who can warn, suspend and dismiss (but not ban):
-- insert into public.admins (user_id, role) select id, 'moderator' from public.profiles where username = 'THEIR_USERNAME' on conflict (user_id) do update set role = 'moderator';

-- ===== STEP 91 (also in supabase/step-91.sql) =====
-- STEP 91: waitlist, LiveKit minutes meter, "all users" list for the admin side.
-- Run this whole file once in the Supabase SQL Editor (New query, paste, Run). It is safe to run again.

-- ============ 1. WAITLIST ============
create table if not exists public.waitlist (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name       text not null,
  email      text not null,
  phone      text,
  country    text,
  device     text not null default 'other' check (device in ('android', 'iphone', 'both', 'other')),
  source     text
);
create unique index if not exists waitlist_email_uniq on public.waitlist (lower(email));
alter table public.waitlist enable row level security;   -- no policies: nobody reads the table directly

create or replace function public.join_waitlist(p_name text, p_email text, p_phone text, p_country text, p_device text, p_source text default null)
returns text language plpgsql security definer set search_path = public as $$
declare n text := btrim(coalesce(p_name, '')); e text := lower(btrim(coalesce(p_email, '')));
begin
  if length(n) < 2 or length(n) > 80 then raise exception 'bad_name'; end if;
  if e !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' or length(e) > 200 then raise exception 'bad_email'; end if;
  insert into public.waitlist (name, email, phone, country, device, source)
  values (n, e, nullif(left(btrim(coalesce(p_phone, '')), 30), ''), nullif(left(btrim(coalesce(p_country, '')), 60), ''),
          case when p_device in ('android', 'iphone', 'both') then p_device else 'other' end,
          nullif(left(btrim(coalesce(p_source, '')), 40), ''))
  on conflict (lower(email)) do nothing;
  if not found then return 'already'; end if;
  return 'ok';
end;
$$;

create or replace function public.waitlist_count()
returns int language sql security definer set search_path = public stable as $$
  select count(*)::int from public.waitlist;
$$;

create or replace function public.admin_waitlist(p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql security definer set search_path = public stable as $$
begin
  perform public._admin_check();
  return jsonb_build_object(
    'total', (select count(*) from public.waitlist),
    'android', (select count(*) from public.waitlist where device in ('android', 'both')),
    'iphone', (select count(*) from public.waitlist where device in ('iphone', 'both')),
    'last_7d', (select count(*) from public.waitlist where created_at > now() - interval '7 days'),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'email', w.email, 'phone', w.phone,
               'country', w.country, 'device', w.device, 'at', w.created_at) order by w.created_at desc)
      from (select * from public.waitlist order by created_at desc limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0))) w
    ), '[]'::jsonb)
  );
end;
$$;

-- ============ 2. ALL USERS, NEWEST FIRST (the admin Users tab opens with this) ============
create or replace function public.admin_list_users(p_q text default null, p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql security definer set search_path = public stable as $$
declare t text := lower(regexp_replace(btrim(coalesce(p_q, '')), '^@', ''));
begin
  perform public._admin_check();
  return jsonb_build_object(
    'total', (select count(*) from public.profiles where t = '' or username like '%' || t || '%'),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'joined', p.created_at,
               'state', public._state_of(p.id),
               'open_reports', (select count(*) from public.reports o where o.reported = p.id and o.status = 'open'))
             order by p.created_at desc)
      from (select * from public.profiles where t = '' or username like '%' || t || '%'
            order by created_at desc limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0))) p
    ), '[]'::jsonb)
  );
end;
$$;

-- ============ 3. LIVEKIT MINUTES ============
create table if not exists public.livekit_usage (
  day     date primary key,
  seconds bigint not null default 0,
  joins   int not null default 0
);
create table if not exists public.livekit_events (
  id      text primary key,
  created timestamptz not null default now()
);
create table if not exists public.livekit_settings (
  id             int primary key default 1 check (id = 1),
  monthly_limit  int not null default 5000,
  offset_minutes int not null default 0,   -- minutes already used before counting began (this month only)
  offset_month   text,                     -- 'YYYY-MM' the offset belongs to
  tracking_since timestamptz
);
insert into public.livekit_settings (id) values (1) on conflict do nothing;
alter table public.livekit_usage enable row level security;
alter table public.livekit_events enable row level security;
alter table public.livekit_settings enable row level security;

-- Called only by the livekit-webhook Edge Function (service key). Adds one person's time in a call, once per event.
create or replace function public.livekit_record(p_event_id text, p_seconds int, p_day date)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.livekit_events (id) values (p_event_id) on conflict do nothing;
  if not found then return; end if;
  delete from public.livekit_events where created < now() - interval '3 days';
  insert into public.livekit_usage (day, seconds, joins) values (p_day, greatest(p_seconds, 0), 1)
  on conflict (day) do update set seconds = public.livekit_usage.seconds + greatest(p_seconds, 0), joins = public.livekit_usage.joins + 1;
  update public.livekit_settings set tracking_since = coalesce(tracking_since, now()) where id = 1;
end;
$$;

create or replace function public.admin_livekit_usage()
returns jsonb language plpgsql security definer set search_path = public stable as $$
declare
  s public.livekit_settings; m0 date := date_trunc('month', now() at time zone 'utc')::date;
  tracked numeric; used numeric; ym text := to_char(now() at time zone 'utc', 'YYYY-MM');
begin
  perform public._admin_check();
  select * into s from public.livekit_settings where id = 1;
  select coalesce(sum(seconds), 0) / 60.0 into tracked from public.livekit_usage where day >= m0;
  used := tracked + case when s.offset_month = ym then s.offset_minutes else 0 end;
  return jsonb_build_object(
    'limit', s.monthly_limit, 'used', round(used, 1), 'tracked', round(tracked, 1),
    'left', greatest(0, round(s.monthly_limit - used, 1)),
    'since', s.tracking_since,
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'minutes', round(seconds / 60.0, 1), 'joins', joins) order by day)
                      from public.livekit_usage where day >= m0), '[]'::jsonb),
    'resets_on', (m0 + interval '1 month')::date
  );
end;
$$;

-- Owner only: set the plan's monthly minutes, and (optionally) how many minutes the LiveKit dashboard says are already used this month.
create or replace function public.admin_livekit_set(p_limit int, p_used_so_far numeric default null)
returns void language plpgsql security definer set search_path = public as $$
declare m0 date := date_trunc('month', now() at time zone 'utc')::date; tracked numeric; ym text := to_char(now() at time zone 'utc', 'YYYY-MM');
begin
  if public._admin_check() <> 'owner' then raise exception 'not_owner'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 100000000 then raise exception 'bad_limit'; end if;
  update public.livekit_settings set monthly_limit = p_limit where id = 1;
  if p_used_so_far is not null then
    select coalesce(sum(seconds), 0) / 60.0 into tracked from public.livekit_usage where day >= m0;
    update public.livekit_settings set offset_minutes = greatest(0, round(p_used_so_far - tracked)), offset_month = ym where id = 1;
  end if;
end;
$$;

-- ============ 4. WHO MAY CALL WHAT ============
revoke all on function public.livekit_record(text, int, date) from public, anon, authenticated;
grant execute on function public.livekit_record(text, int, date) to service_role;
revoke all on function public.join_waitlist(text, text, text, text, text, text) from public;
grant execute on function public.join_waitlist(text, text, text, text, text, text) to anon, authenticated;
revoke all on function public.waitlist_count() from public;
grant execute on function public.waitlist_count() to anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['admin_waitlist(int, int)', 'admin_list_users(text, int, int)', 'admin_livekit_usage()', 'admin_livekit_set(int, numeric)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;


-- ===== STEP 97 (also in supabase/step-97.sql) =====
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
