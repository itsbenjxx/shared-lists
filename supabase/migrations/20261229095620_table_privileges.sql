-- Table privileges for the Data API roles.
--
-- Row-Level Security decides WHICH rows a role may touch, but the role first needs
-- table privileges at all. Supabase projects no longer give anon/authenticated
-- access to new tables automatically: without this file every request fails with
-- 403 (permission denied) before RLS is evaluated.
--
-- Principles: start from nothing, allow only what the app does, per column when the
-- rest must stay immutable. anon gets nothing. No DELETE (soft delete only) and no
-- TRUNCATE (it bypasses RLS). list_members has no INSERT: members are added only by
-- the add_member_by_email function.

revoke all on public.profiles, public.lists, public.list_members, public.list_items
  from anon, authenticated;

-- profiles: readable under RLS; only display_name is editable (email drives invitations).
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;

-- lists: create (id, name, owner), rename and soft-delete.
grant select on public.lists to authenticated;
grant insert (id, name, owner_id) on public.lists to authenticated;
grant update (name, deleted_at) on public.lists to authenticated;

-- list_members: read the roster; the owner changes roles and soft-removes members.
grant select on public.list_members to authenticated;
grant update (role, deleted_at) on public.list_members to authenticated;

-- list_items: add, edit, check and soft-delete (list_id and created_by stay immutable).
grant select on public.list_items to authenticated;
grant insert (id, list_id, name, checked, created_by) on public.list_items to authenticated;
grant update (name, checked, deleted_at) on public.list_items to authenticated;
