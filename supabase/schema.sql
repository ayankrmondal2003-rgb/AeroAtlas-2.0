-- AeroAtlas 2.0 workspace schema (Supabase Postgres).
-- Apply with the Supabase CLI:  supabase migration new aeroatlas_workspace
-- then paste this file into the generated migration and run  supabase db push.
-- Nothing here grants the browser any write access to subscriptions or roles.

create extension if not exists pgcrypto;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ------------------------------------------------------------------ tables
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80)
);

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'instructor', 'member', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index workspace_members_user_idx on public.workspace_members (user_id);

create table public.missions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  created_by uuid not null default auth.uid() references auth.users (id),
  title text not null check (char_length(title) between 1 and 120),
  snapshot jsonb not null check (pg_column_size(snapshot) <= 262144 and snapshot ? 'schemaVersion' and snapshot ? 'body'),
  revision integer not null default 1,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index missions_workspace_idx on public.missions (workspace_id, updated_at desc);

create table public.subscriptions (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  plan text not null default 'explorer' check (plan in ('explorer', 'pro', 'institutional')),
  status text not null default 'active' check (status in ('active', 'trialing', 'expired', 'cancelled')),
  period_end timestamptz,
  seats integer check (seats is null or seats > 0),
  is_demo boolean not null default true
);

create table public.usage_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id),
  event_type text not null check (event_type in ('mission_saved', 'mission_opened', 'report_printed', 'training_run')),
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  unique (workspace_id, idempotency_key)
);

-- ------------------------------------------------------------------ helpers (not exposed)
-- SECURITY DEFINER so membership policies don't recurse into themselves; empty search_path,
-- caller identity always taken from auth.uid().
create function private.member_role(ws uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.workspace_members m where m.workspace_id = ws and m.user_id = (select auth.uid())
$$;
create function private.is_member(ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspace_members m where m.workspace_id = ws and m.user_id = (select auth.uid()))
$$;
create function private.mission_limit(ws uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select case coalesce((select s.plan from public.subscriptions s where s.workspace_id = ws and s.status in ('active', 'trialing')), 'explorer')
    when 'institutional' then 2000 when 'pro' then 100 else 3 end
$$;
revoke all on all functions in schema private from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.member_role(uuid), private.is_member(uuid), private.mission_limit(uuid) to authenticated;

-- ------------------------------------------------------------------ mission triggers
create function private.missions_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.revision := 1;
    if (select count(*) from public.missions m where m.workspace_id = new.workspace_id and not m.archived)
       >= private.mission_limit(new.workspace_id) then
      raise exception 'Saved-mission quota reached for this workspace plan' using errcode = 'P0001';
    end if;
  else
    if new.workspace_id <> old.workspace_id or new.created_by <> old.created_by or new.created_at <> old.created_at then
      raise exception 'workspace_id, created_by and created_at are immutable' using errcode = '42501';
    end if;
    new.revision := old.revision + 1;
    new.updated_at := now();
  end if;
  return new;
end $$;
create trigger missions_guard before insert or update on public.missions
  for each row execute function private.missions_guard();

-- ------------------------------------------------------------------ privileges
revoke all on all tables in schema public from anon, authenticated;
grant select on public.profiles, public.workspaces, public.workspace_members, public.missions, public.subscriptions, public.usage_events to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant insert (id, display_name) on public.profiles to authenticated;
grant insert (workspace_id, title, snapshot) on public.missions to authenticated;
grant update (title, snapshot, archived) on public.missions to authenticated;
grant insert (workspace_id, user_id, role) on public.workspace_members to authenticated;
grant update (role) on public.workspace_members to authenticated;
grant delete on public.workspace_members to authenticated;
grant insert (workspace_id, event_type, idempotency_key) on public.usage_events to authenticated;
-- subscriptions and workspaces: no browser writes at all.

-- ------------------------------------------------------------------ row-level security
alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.missions enable row level security;
alter table public.subscriptions enable row level security;
alter table public.usage_events enable row level security;

create policy profiles_read on public.profiles for select to authenticated
  using (id = (select auth.uid()) or exists (
    select 1 from public.workspace_members a join public.workspace_members b on a.workspace_id = b.workspace_id
    where a.user_id = (select auth.uid()) and b.user_id = profiles.id));
create policy profiles_insert_self on public.profiles for insert to authenticated with check (id = (select auth.uid()));
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy workspaces_read on public.workspaces for select to authenticated using (private.is_member(id));

create policy members_read on public.workspace_members for select to authenticated using (private.is_member(workspace_id));
-- owners manage other people's membership; nobody can change or remove their own row
create policy members_owner_insert on public.workspace_members for insert to authenticated
  with check (private.member_role(workspace_id) = 'owner' and user_id <> (select auth.uid()));
create policy members_owner_update on public.workspace_members for update to authenticated
  using (private.member_role(workspace_id) = 'owner' and user_id <> (select auth.uid()))
  with check (private.member_role(workspace_id) = 'owner' and user_id <> (select auth.uid()));
create policy members_owner_delete on public.workspace_members for delete to authenticated
  using (private.member_role(workspace_id) = 'owner' and user_id <> (select auth.uid()));

create policy missions_read on public.missions for select to authenticated using (private.is_member(workspace_id));
create policy missions_create on public.missions for insert to authenticated
  with check (private.member_role(workspace_id) in ('owner', 'instructor', 'member'));
create policy missions_edit on public.missions for update to authenticated
  using (private.member_role(workspace_id) in ('owner', 'instructor')
         or (private.member_role(workspace_id) = 'member' and created_by = (select auth.uid())))
  with check (private.member_role(workspace_id) in ('owner', 'instructor')
         or (private.member_role(workspace_id) = 'member' and created_by = (select auth.uid())));

create policy subscriptions_read on public.subscriptions for select to authenticated using (private.is_member(workspace_id));

create policy usage_insert on public.usage_events for insert to authenticated
  with check (user_id = (select auth.uid()) and private.is_member(workspace_id));
create policy usage_read on public.usage_events for select to authenticated
  using (private.member_role(workspace_id) in ('owner', 'instructor'));

-- ------------------------------------------------------------------ vetted workspace creation
-- Creates a workspace, its owner membership and an Explorer demo subscription atomically.
create function public.create_workspace(ws_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare ws uuid; me uuid := auth.uid();
begin
  if me is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if char_length(coalesce(ws_name, '')) not between 1 and 120 then raise exception 'invalid name'; end if;
  insert into public.workspaces (name, created_by) values (ws_name, me) returning id into ws;
  insert into public.workspace_members (workspace_id, user_id, role) values (ws, me, 'owner');
  insert into public.subscriptions (workspace_id, plan, is_demo) values (ws, 'explorer', true);
  return ws;
end $$;
revoke all on function public.create_workspace(text) from public, anon;
grant execute on function public.create_workspace(text) to authenticated;
