-- Demo seed for the competition: one institutional workspace and two test users.
-- 1. Create two users in the Supabase dashboard (Authentication → Users), e.g. an instructor
--    and a student. Use test accounts only.
-- 2. Replace the two UUIDs below with their auth user ids and run this in the SQL editor
--    (it runs as the service role, which is the only way to write subscriptions).

do $$
declare
  instructor uuid := '00000000-0000-0000-0000-000000000001'; -- replace
  student    uuid := '00000000-0000-0000-0000-000000000002'; -- replace
  ws uuid;
begin
  insert into public.profiles (id, display_name) values (instructor, 'Demo instructor'), (student, 'Demo student')
    on conflict (id) do nothing;
  insert into public.workspaces (name, created_by) values ('HIT Planetary Mission Lab (demo)', instructor) returning id into ws;
  insert into public.workspace_members (workspace_id, user_id, role) values (ws, instructor, 'owner'), (ws, student, 'member');
  -- Demo tier: no payment collected.
  insert into public.subscriptions (workspace_id, plan, status, period_end, seats, is_demo)
    values (ws, 'institutional', 'trialing', now() + interval '30 days', 60, true);
end $$;
