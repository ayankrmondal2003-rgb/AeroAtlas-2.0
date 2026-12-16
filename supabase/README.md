# AeroAtlas 2.0 cloud workspace (optional)

Without these steps the app runs in guest mode: plans are saved in the browser only and the
WORKSPACE tab says so. Nothing is faked as cloud collaboration.

1. Create a Supabase project (Auth with email + password enabled).
2. Create a migration with the CLI and paste `schema.sql` into it:
   ```
   supabase migration new aeroatlas_workspace
   supabase db push
   ```
3. Create two **test** users in Authentication → Users (instructor + student), put their ids
   into `seed-demo.sql` and run it in the SQL editor. This creates one institutional demo
   workspace with a demo subscription (no payment collected).
4. Build with the public browser values (never a service-role key):
   ```
   VITE_SUPABASE_URL=https://<project>.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=<publishable / anon key>
   ```
   Put them in `.env.local` for `npm run dev`, or in the Render environment for deploys.

## What the database enforces

- Row-level security on every table; `anon` has no access.
- Members read only workspaces they belong to; a guessed mission id from another workspace returns nothing.
- Viewers read only. Members edit/archive only their own missions. Owners/instructors edit all.
- Only owners manage membership, and nobody can change or delete their own membership row (no self-promotion).
- `subscriptions` and `workspaces` have no browser write grants; plan changes happen with the service role only.
- `workspace_id`, `created_by` and `created_at` on missions are immutable; `revision` is bumped by a trigger, giving optimistic concurrency (a stale save gets a conflict message instead of overwriting).
- Saved-mission quota per plan is checked in the database on insert.

## Acceptance checks to run on the real project (not automated here)

- Two members see the same mission from two browsers.
- An outsider account gets no row for a guessed mission id.
- A viewer's update returns zero rows.
- `update workspace_members set role='owner'` by a member affects zero rows.
- `update subscriptions ...` from the browser fails.
- Sign out clears the cached workspace list in the MISSION OPS dialog.
