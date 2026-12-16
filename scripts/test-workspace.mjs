import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { can, ROLES } from '../src/workspace/permissions.js';
import { PLANS, hasFeature, missionQuotaLeft, planOf } from '../src/workspace/entitlements.js';

test('roles: viewer reads only, members edit own, nobody manages billing from the browser', () => {
  assert.deepEqual(ROLES, ['owner', 'instructor', 'member', 'viewer']);
  assert.equal(can('viewer', 'read'), true);
  assert.equal(can('viewer', 'create'), false);
  assert.equal(can('viewer', 'edit', { ownsMission: true }), false);
  assert.equal(can('member', 'edit', { ownsMission: true }), true);
  assert.equal(can('member', 'edit', { ownsMission: false }), false);
  assert.equal(can('instructor', 'edit'), true);
  assert.equal(can('member', 'manageMembers'), false);
  for (const r of ROLES) assert.equal(can(r, 'manageBilling'), false);
  assert.equal(can('admin', 'read'), false, 'unknown role gets nothing');
});

test('entitlements: plan → features', () => {
  assert.equal(hasFeature('explorer', 'marsExplore'), true);
  assert.equal(hasFeature('explorer', 'moon'), false);
  assert.equal(hasFeature('pro', 'solarShield'), true);
  assert.equal(hasFeature('pro', 'workspace'), false);
  assert.equal(hasFeature('institutional', 'workspace'), true);
  assert.equal(planOf('made-up').id, 'explorer', 'unknown plan falls back to the free tier');
  assert.throws(() => hasFeature('pro', 'teleport'));
  assert.equal(missionQuotaLeft('explorer', 2), 1);
  assert.equal(missionQuotaLeft('explorer', 9), 0);
  assert(Object.values(PLANS).every((p) => p.features.includes('marsExplore')));
});

test('schema: RLS on every table and no browser writes to subscriptions or ownership', () => {
  const sql = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  for (const t of ['profiles', 'workspaces', 'workspace_members', 'missions', 'subscriptions', 'usage_events'])
    assert.match(sql, new RegExp(`alter table public\\.${t} enable row level security`), `${t} has RLS`);
  assert.doesNotMatch(sql, /grant (insert|update|delete)[^;]*on public\.subscriptions/i);
  assert.doesNotMatch(sql, /grant (insert|update|delete)[^;]*on public\.workspaces/i);
  assert.doesNotMatch(sql, /grant update \([^)]*(workspace_id|created_by)[^)]*\) on public\.missions/i);
  assert.match(sql, /user_id <> \(select auth\.uid\(\)\)/, 'owners cannot change their own membership row');
  assert.match(sql, /security definer set search_path = ''/);
  assert.match(sql, /revoke all on schema private/);
});
