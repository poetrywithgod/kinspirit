-- Kinspirit step 107: the Library (documents on a person's profile and in each chat).
-- Run once in the Supabase SQL Editor. Safe to run again.

create table if not exists public.library_items (
  id              uuid primary key default gen_random_uuid(),
  owner           uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name            text not null check (char_length(name) between 1 and 200),
  mime            text not null default '',
  size            bigint not null default 0 check (size >= 0),
  path            text not null unique,
  is_public       boolean not null default false,
  -- set when the document was added to (or posted in) a chat: its members can read it
  conversation_id uuid references public.conversations (id) on delete set null,
  message_id      uuid references public.messages (id) on delete set null,
  created_at      timestamptz not null default now(),
  removed_at      timestamptz
);
create unique index if not exists library_items_once on public.library_items (owner, message_id);
create index if not exists library_items_owner on public.library_items (owner, created_at desc);
create index if not exists library_items_chat on public.library_items (conversation_id, created_at desc);

alter table public.library_items enable row level security;

drop policy if exists "library add" on public.library_items;
create policy "library add" on public.library_items for insert to authenticated
  with check (
    owner = auth.uid()
    and split_part(path, '/', 1) = auth.uid()::text
    and (conversation_id is null or public.is_member(conversation_id))
    and (
      message_id is null
      or exists (
        select 1 from public.messages m
         where m.id = library_items.message_id and m.sender_id = auth.uid() and m.conversation_id = library_items.conversation_id
      )
    )
  );

drop policy if exists "library change own" on public.library_items;
create policy "library change own" on public.library_items for update to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());

drop policy if exists "library remove own" on public.library_items;
create policy "library remove own" on public.library_items for delete to authenticated
  using (owner = auth.uid());

revoke all on public.library_items from anon;
revoke update on public.library_items from authenticated;
grant select, insert, delete on public.library_items to authenticated;
grant update (name, is_public, removed_at) on public.library_items to authenticated;

-- Storage: a private bucket, 25 MB a file. Files live under the owner's own folder.
insert into storage.buckets (id, name, public, file_size_limit)
values ('library', 'library', false, 26214400)
on conflict (id) do update set file_size_limit = 26214400, public = false;

drop policy if exists "library files add" on storage.objects;
create policy "library files add" on storage.objects for insert to authenticated
  with check (bucket_id = 'library' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "library files remove" on storage.objects;
create policy "library files remove" on storage.objects for delete to authenticated
  using (bucket_id = 'library' and (storage.foldername(name))[1] = auth.uid()::text);

-- Who may read. These run with the database's own rights: the app is not allowed to call is_blocked_between().
create or replace function public.library_can_read(who uuid, shared boolean, cid uuid)
returns boolean language sql security definer set search_path = public stable as $$
  select who = auth.uid()
      or (not public.is_blocked_between(auth.uid(), who) and (shared or (cid is not null and public.is_member(cid))));
$$;

create or replace function public.library_file_readable(file_path text)
returns boolean language sql security definer set search_path = public stable as $$
  select exists (
    select 1 from public.library_items li
     where li.path = file_path and li.removed_at is null
       and public.library_can_read(li.owner, li.is_public, li.conversation_id)
  );
$$;

revoke all on function public.library_can_read(uuid, boolean, uuid) from public, anon;
revoke all on function public.library_file_readable(text) from public, anon;
grant execute on function public.library_can_read(uuid, boolean, uuid) to authenticated;
grant execute on function public.library_file_readable(text) to authenticated;

drop policy if exists "library read" on public.library_items;
create policy "library read" on public.library_items for select to authenticated
  using (owner = auth.uid() or (removed_at is null and public.library_can_read(owner, is_public, conversation_id)));

drop policy if exists "library files read" on storage.objects;
create policy "library files read" on storage.objects for select to authenticated
  using (
    bucket_id = 'library'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.library_file_readable(name))
  );

-- 100 MB per person, counted from the stored file, not from what the phone says.
create or replace function public.library_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  real_size bigint;
  used bigint;
begin
  select (o.metadata ->> 'size')::bigint into real_size from storage.objects o where o.bucket_id = 'library' and o.name = new.path;
  if real_size is not null then new.size := real_size; end if;
  select coalesce(sum(size), 0) into used from public.library_items where owner = new.owner and removed_at is null;
  if used + new.size > 104857600 then raise exception 'library full'; end if;
  new.created_at := now();
  new.removed_at := null;
  return new;
end; $$;
drop trigger if exists library_guard_trg on public.library_items;
create trigger library_guard_trg before insert on public.library_items
  for each row execute function public.library_guard();

-- A removed item stays removed.
create or replace function public.library_keep_removed()
returns trigger language plpgsql as $$
begin
  if old.removed_at is not null then new.removed_at := old.removed_at; end if;
  return new;
end; $$;
drop trigger if exists library_keep_removed_trg on public.library_items;
create trigger library_keep_removed_trg before update on public.library_items
  for each row execute function public.library_keep_removed();

-- "Delete for everyone" on a message also takes its document out of the library.
create or replace function public.library_on_message_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    update public.library_items set removed_at = now() where message_id = new.id and removed_at is null;
  end if;
  return new;
end; $$;
drop trigger if exists library_on_message_delete_trg on public.messages;
create trigger library_on_message_delete_trg after update of deleted_at on public.messages
  for each row execute function public.library_on_message_delete();
