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
