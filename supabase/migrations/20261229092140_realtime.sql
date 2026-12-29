-- Publish the synced tables to Supabase Realtime. Row-Level Security still applies to the
-- change events: a user only receives events for rows they are allowed to select.
alter publication supabase_realtime add table public.lists, public.list_members, public.list_items;
