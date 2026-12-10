-- Step 79: call links. Any call can have a link; anyone who opens it (and is signed in) can join that call.
-- Safe to run more than once. A link works for 12 hours after it was last copied, and "new link" stops the old one.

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
