-- SharedLists initial schema. Apply on Supabase Cloud (SQL editor) or via `supabase db push`.
-- Principles: RLS enabled on every table, fail closed, soft delete only (no DELETE policies).

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Server clock is the source of truth for updated_at (clients cannot forge it).
create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.lists (
  id uuid primary key,
  name text not null check (char_length(name) between 1 and 120),
  owner_id uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.list_members (
  list_id uuid not null references public.lists (id),
  user_id uuid not null references public.profiles (id),
  role text not null check (role in ('owner', 'editor', 'viewer')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (list_id, user_id)
);

create table public.list_items (
  id uuid primary key,
  list_id uuid not null references public.lists (id),
  name text not null check (char_length(name) between 1 and 200),
  checked boolean not null default false,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index list_members_user_idx on public.list_members (user_id);
create index lists_updated_idx on public.lists (updated_at);
create index list_members_updated_idx on public.list_members (updated_at);
create index list_items_list_updated_idx on public.list_items (list_id, updated_at);

-- ---------------------------------------------------------------------------
-- updated_at triggers (insert too, so a client cannot backdate a row and make
-- other devices miss it when pulling by updated_at cursor)
-- ---------------------------------------------------------------------------

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger lists_set_updated_at
  before update on public.lists
  for each row execute function public.set_updated_at();
create trigger list_members_set_updated_at
  before update on public.list_members
  for each row execute function public.set_updated_at();
create trigger list_items_set_updated_at
  before update on public.list_items
  for each row execute function public.set_updated_at();

create trigger lists_set_updated_at_insert
  before insert on public.lists
  for each row execute function public.set_updated_at();
create trigger list_members_set_updated_at_insert
  before insert on public.list_members
  for each row execute function public.set_updated_at();
create trigger list_items_set_updated_at_insert
  before insert on public.list_items
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Security definer helpers (avoid recursive RLS on list_members)
-- ---------------------------------------------------------------------------

create function public.list_role(p_list_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
  from public.list_members m
  join public.lists l on l.id = m.list_id
  where m.list_id = p_list_id
    and m.user_id = (select auth.uid())
    and m.deleted_at is null
    and l.deleted_at is null;
$$;

revoke all on function public.list_role(uuid) from public;
grant execute on function public.list_role(uuid) to authenticated;

-- Creates the profile when a user signs up.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, lower(new.email));
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- The list creator automatically becomes its owner member.
create function public.handle_new_list()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.list_members (list_id, user_id, role)
  values (new.id, new.owner_id, 'owner');
  return new;
end;
$$;

revoke all on function public.handle_new_list() from public;

create trigger on_list_created
  after insert on public.lists
  for each row execute function public.handle_new_list();

-- Invite an already-registered user by email. Owner only.
-- Unknown email and permission failures raise the same generic error.
create function public.add_member_by_email(p_list_id uuid, p_email text, p_role text)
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
end;
$$;

revoke all on function public.add_member_by_email(uuid, text, text) from public;
grant execute on function public.add_member_by_email(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Row-Level Security (fail closed: no policy = no access)
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.lists enable row level security;
alter table public.list_members enable row level security;
alter table public.list_items enable row level security;

-- profiles: own profile, or people sharing a list with me. Insert only via trigger.
create policy "profiles_select_self_or_comember" on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1
      from public.list_members mine
      join public.list_members theirs on theirs.list_id = mine.list_id
      where mine.user_id = (select auth.uid()) and mine.deleted_at is null
        and theirs.user_id = profiles.id and theirs.deleted_at is null
    )
  );

create policy "profiles_update_self" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- lists: members read; anyone creates their own; only the owner renames/soft-deletes.
create policy "lists_select_member" on public.lists
  for select to authenticated
  using (owner_id = (select auth.uid()) or public.list_role(id) is not null);

create policy "lists_insert_as_owner" on public.lists
  for insert to authenticated
  with check (owner_id = (select auth.uid()));

create policy "lists_update_owner" on public.lists
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- list_members: members read the roster (incl. tombstones, so removed users sync it);
-- the owner manages other members. Adding goes through add_member_by_email.
create policy "list_members_select_member" on public.list_members
  for select to authenticated
  using (user_id = (select auth.uid()) or public.list_role(list_id) is not null);

create policy "list_members_update_owner" on public.list_members
  for update to authenticated
  using (public.list_role(list_id) = 'owner' and user_id <> (select auth.uid()))
  with check (public.list_role(list_id) = 'owner' and user_id <> (select auth.uid()));

-- list_items: members read; owner/editor write; viewers are read-only.
create policy "list_items_select_member" on public.list_items
  for select to authenticated
  using (public.list_role(list_id) is not null);

create policy "list_items_insert_editor" on public.list_items
  for insert to authenticated
  with check (
    public.list_role(list_id) in ('owner', 'editor')
    and created_by = (select auth.uid())
  );

create policy "list_items_update_editor" on public.list_items
  for update to authenticated
  using (public.list_role(list_id) in ('owner', 'editor'))
  with check (public.list_role(list_id) in ('owner', 'editor'));
