-- Clients pull incrementally by updated_at. A newly invited member would never receive the
-- list, its items, the roster or the co-members' profiles, because those rows are older than
-- the member's cursor. Touching them on invitation makes the invitee's next pull fetch them
-- (and other members receive the new roster/profile). Fine for shopping-list sized data.

create or replace function public.add_member_by_email(p_list_id uuid, p_email text, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if (select auth.uid()) is null
     or public.list_role(p_list_id) is distinct from 'owner'
     or p_role not in ('editor', 'viewer') then
    raise exception 'invite_failed';
  end if;

  select id into v_user_id from public.profiles where email = lower(trim(p_email));
  if v_user_id is null or v_user_id = (select auth.uid()) then
    raise exception 'invite_failed';
  end if;

  insert into public.list_members (list_id, user_id, role)
  values (p_list_id, v_user_id, p_role)
  on conflict (list_id, user_id)
  do update set role = excluded.role, deleted_at = null;

  update public.lists set updated_at = now() where id = p_list_id;
  update public.list_members set updated_at = now() where list_id = p_list_id;
  update public.list_items set updated_at = now() where list_id = p_list_id;
  update public.profiles set updated_at = now()
    where id in (select user_id from public.list_members where list_id = p_list_id);
end;
$$;

revoke all on function public.add_member_by_email(uuid, text, text) from public;
grant execute on function public.add_member_by_email(uuid, text, text) to authenticated;
