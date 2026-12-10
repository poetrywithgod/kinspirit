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
