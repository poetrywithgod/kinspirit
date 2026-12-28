-- STEP 110: host mute and lock reach everyone, even when the call's message channel is not working.
-- Run once in the Supabase SQL Editor (New query, paste, Run). Safe to run again.

create table if not exists public.call_commands (
  id         bigint generated always as identity primary key,
  cid        uuid not null,
  sender     uuid not null,
  target     uuid,            -- one person, or null for everyone
  kind       text not null check (kind in ('mute', 'mute_all', 'lock', 'unlock')),
  created_at timestamptz not null default now()
);
create index if not exists call_commands_cid_idx on public.call_commands (cid, id);
alter table public.call_commands enable row level security;   -- closed: the app only uses the functions below
revoke all on public.call_commands from anon, authenticated;

-- A host (group admin or meeting host) gives a command.
create or replace function public.call_command(cid uuid, kind text, target uuid default null)
returns void language plpgsql security definer set search_path = public as $$
#variable_conflict use_variable
begin
  if auth.uid() is null or not exists (select 1 from public.call_info(cid) i where i.role = 'host') then
    raise exception 'not allowed';
  end if;
  if kind = 'mute' and target is null then raise exception 'choose a person'; end if;
  delete from public.call_commands c where c.created_at < now() - interval '1 hour';
  insert into public.call_commands (cid, sender, target, kind) values (cid, auth.uid(), target, kind);
end;
$$;

-- Each phone in the call asks what is new for it. after_id below 0 = "just tell me where we are now".
create or replace function public.call_commands_since(cid uuid, after_id bigint)
returns table (id bigint, kind text)
language plpgsql security definer set search_path = public stable as $$
#variable_conflict use_column
begin
  if auth.uid() is null or not exists (select 1 from public.call_info($1)) then return; end if;
  if after_id < 0 then
    return query select coalesce(max(c.id), 0), 'start'::text from public.call_commands c where c.cid = $1;
    return;
  end if;
  return query select c.id, c.kind from public.call_commands c
    where c.cid = $1 and c.id > after_id and c.created_at > now() - interval '2 minutes'
      and c.sender <> auth.uid() and (c.target is null or c.target = auth.uid())
    order by c.id;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['call_command(uuid, text, uuid)', 'call_commands_since(uuid, bigint)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
