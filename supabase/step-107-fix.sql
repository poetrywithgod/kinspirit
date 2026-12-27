-- Kinspirit step 107 fix: photos and files could not be sent after step-107.sql.
-- The library rules called is_blocked_between(), which the app is not allowed to run. Because every rule on
-- storage is checked together, that error also stopped chat files. Run once; safe to run again.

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
