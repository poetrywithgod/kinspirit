-- Step 78: user bios, and a safer "delete my account".
-- Safe to run more than once.

-- 1. Bio: a short write-up about yourself, shown on your profile (max 300 characters).
alter table public.profiles add column if not exists bio text;
alter table public.profiles drop constraint if exists profiles_bio_len;
alter table public.profiles add constraint profiles_bio_len check (bio is null or char_length(bio) <= 300);
grant select (bio) on public.profiles to authenticated;
grant update (bio) on public.profiles to authenticated;

-- 2. Delete my account.
-- New: a workspace or community I own is handed to its next admin (or oldest member) instead of being
-- destroyed for everyone, and my files no longer block the login from being removed.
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
