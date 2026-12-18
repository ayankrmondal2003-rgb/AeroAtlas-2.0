// SSOJet server: roles, access control and mission storage, with SSOJet itself replaced by fakes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, appRole, membershipsFromClaims } from '../server/app.js';
import { createSnapshot } from '../src/lib/missionSnapshot.js';

class MemoryKV {
  constructor() { this.m = new Map(); }
  async get(k, type) { const v = this.m.get(k); return v == null ? null : type === 'json' ? JSON.parse(v) : v; }
  async put(k, v) { this.m.set(k, v); }
}

const USERS = {
  teacher: { sub: 'u-teacher', email: 'teacher@demo.school', name: 'Ms Rao' },
  student: { sub: 'u-student', email: 'student@demo.school', name: 'Riya' },
  other: { sub: 'u-other', email: 'other@demo.school', name: 'Arjun' },
  viewer: { sub: 'u-viewer', email: 'parent@demo.school', name: 'Parent' },
  owner: { sub: 'u-owner', email: 'head@demo.school', name: 'Principal' },
  outsider: { sub: 'u-out', email: 'x@elsewhere.org', name: 'Outsider' },
};
const ROLE = { 'u-teacher': 'instructor', 'u-student': 'member', 'u-other': 'member', 'u-viewer': 'viewer', 'u-owner': 'owner' };
const WS = 'demo-school';
const sub = (plan = 'institutional') => ({ plan, status: 'active', periodEnd: null, seats: null, isDemo: true });

function harness({ plan = 'institutional', directory = null } = {}) {
  const env = { AA_MISSIONS: new MemoryKV() };
  const app = createApp({
    // the cookie "x-test-user" stands in for SSOJet's encrypted session cookie
    auth: async (c, next) => {
      const who = c.req.header('x-test-user');
      const user = who ? USERS[who] : null;
      c.set('ssojet', { user, isAuthenticated: !!user, session: null });
      await next();
    },
    memberships: async (_env, user) => (ROLE[user.sub] ? [{ id: WS, name: 'Demo School', role: ROLE[user.sub], subscription: sub(plan) }] : []),
    directory: () => directory,
  });
  const call = async (who, method, path, body) => {
    const res = await app.request(path, { method, headers: { 'content-type': 'application/json', ...(who ? { 'x-test-user': who } : {}) }, body: body ? JSON.stringify(body) : undefined }, env);
    return { status: res.status, json: await res.json() };
  };
  return { call, env };
}
const plan = (title = 'Jezero walk') => createSnapshot({ title, body: 'mars', regionId: 'jezero', waypoints: [{ x: 0, z: 0 }, { x: 1, z: 1 }], verdict: { status: 'READY' } });

test('SSOJet role names map to Aero Atlas roles, least privilege by default', () => {
  assert.equal(appRole(['Admin']), 'owner');
  assert.equal(appRole(['System Owner']), 'owner', 'SSOJet default role names work too');
  assert.equal(appRole(['teacher', 'student']), 'instructor', 'highest role wins');
  assert.equal(appRole(['student']), 'member');
  assert.equal(appRole([]), 'viewer', 'an active member with no role can only look');
  assert.equal(appRole(['superuser']), 'viewer', 'unknown names grant nothing');
});

test('token-claim fallback reads tenants and roles in the shapes SSOJet may use', () => {
  const env = { AA_TENANT_PLAN: 'institutional' };
  const a = membershipsFromClaims({ sub: 'x', tenants: [{ id: 't1', name: 'Demo School', roles: [{ name: 'teacher' }] }] }, env);
  assert.deepEqual(a.map((m) => [m.id, m.name, m.role, m.subscription.plan]), [['t1', 'Demo School', 'instructor', 'institutional']]);
  const b = membershipsFromClaims({ sub: 'x', tenant_id: 't2', roles: ['student'] }, {});
  assert.deepEqual(b.map((m) => [m.id, m.role, m.subscription.plan]), [['t2', 'member', 'explorer']]);
  assert.deepEqual(membershipsFromClaims({ sub: 'x' }, env), [], 'no tenant, no workspace');
});

test('signed out: every API call is refused', async () => {
  const { call } = harness();
  assert.equal((await call(null, 'GET', '/api/me')).status, 401);
  assert.equal((await call(null, 'GET', `/api/ws/${WS}/missions`)).status, 401);
});

test('/api/me returns the user and their school, never tokens', async () => {
  const { call } = harness();
  const r = await call('teacher', 'GET', '/api/me');
  assert.equal(r.status, 200);
  assert.equal(r.json.user.email, 'teacher@demo.school');
  assert.equal(r.json.memberships[0].role, 'instructor');
  assert.ok(!JSON.stringify(r.json).match(/accessToken|idToken|refreshToken|secret/i));
});

test('access control: viewer reads, member edits own, instructor edits all, outsider sees nothing', async () => {
  const { call } = harness();
  const made = await call('student', 'POST', `/api/ws/${WS}/missions`, { snapshot: plan('Riya walk') });
  assert.equal(made.status, 201);
  const id = made.json.id;

  assert.equal((await call('viewer', 'POST', `/api/ws/${WS}/missions`, { snapshot: plan() })).status, 403, 'viewer cannot create');
  assert.equal((await call('viewer', 'GET', `/api/ws/${WS}/missions`)).json.missions.length, 1, 'viewer can read');
  assert.equal((await call('other', 'PUT', `/api/ws/${WS}/missions/${id}`, { snapshot: plan('hijack'), revision: 1 })).status, 403, 'member cannot edit someone else’s');
  assert.equal((await call('other', 'POST', `/api/ws/${WS}/missions/${id}/archive`, {})).status, 403);

  const upd = await call('student', 'PUT', `/api/ws/${WS}/missions/${id}`, { snapshot: plan('Riya walk v2'), revision: 1 });
  assert.deepEqual([upd.status, upd.json.revision], [200, 2], 'author can edit');
  const stale = await call('teacher', 'PUT', `/api/ws/${WS}/missions/${id}`, { snapshot: plan('stale'), revision: 1 });
  assert.equal(stale.status, 409, 'old revision is a conflict');
  assert.equal((await call('teacher', 'PUT', `/api/ws/${WS}/missions/${id}`, { snapshot: plan('Checked by teacher'), revision: 2 })).status, 200, 'instructor can edit anyone’s');

  assert.equal((await call('outsider', 'GET', `/api/ws/${WS}/missions`)).status, 404, 'non-members do not learn the workspace exists');
  assert.equal((await call('outsider', 'GET', `/api/ws/${WS}/missions/${id}`)).status, 404);

  const got = await call('viewer', 'GET', `/api/ws/${WS}/missions/${id}`);
  assert.deepEqual([got.json.title, got.json.revision, got.json.createdBy], ['Checked by teacher', 3, 'u-student']);

  assert.equal((await call('teacher', 'POST', `/api/ws/${WS}/missions/${id}/archive`, {})).status, 200);
  assert.equal((await call('viewer', 'GET', `/api/ws/${WS}/missions`)).json.missions.length, 0, 'archived missions are hidden by default');
});

test('bad input is refused', async () => {
  const { call } = harness();
  assert.equal((await call('student', 'POST', `/api/ws/${WS}/missions`, { snapshot: { title: 'x' } })).status, 400);
  assert.equal((await call('student', 'POST', `/api/ws/${WS}/missions`, {})).status, 400);
  assert.equal((await call('student', 'GET', `/api/ws/${WS}/missions/..%2Fetc`)).status, 404);
});

test('plan quota is enforced on the server', async () => {
  const { call } = harness({ plan: 'explorer' }); // Explorer: 3 saved missions
  for (let i = 0; i < 3; i++) assert.equal((await call('student', 'POST', `/api/ws/${WS}/missions`, { snapshot: plan(`m${i}`) })).status, 201);
  const r = await call('student', 'POST', `/api/ws/${WS}/missions`, { snapshot: plan('one too many') });
  assert.equal(r.status, 403);
  assert.match(r.json.error, /quota/);
});

test('members and invitations: role-gated, and the invite link never reaches the browser', async () => {
  const invites = [];
  const directory = {
    listMembers: async () => [{ id: 'u-student', email: 'student@demo.school', firstName: 'Riya', status: 'active', roles: [{ id: 'r2', name: 'student' }] }],
    listRoles: async () => [{ id: 'r1', name: 'teacher', isActive: true }, { id: 'r2', name: 'student', isActive: true }],
    inviteMember: async (ws, p) => { invites.push([ws, p]); return { id: 'i1', tenantId: ws, email: p.invitee.email, roleIds: p.roleIds, emailSent: true, invitationUrl: 'https://secret.example/accept?t=abc' }; },
  };
  const { call } = harness({ directory });
  assert.equal((await call('student', 'GET', `/api/ws/${WS}/members`)).status, 403);
  const list = await call('teacher', 'GET', `/api/ws/${WS}/members`);
  assert.deepEqual(list.json.members.map((m) => [m.email, m.role]), [['student@demo.school', 'member']]);

  assert.equal((await call('teacher', 'POST', `/api/ws/${WS}/invitations`, { email: 'new@demo.school', role: 'member' })).status, 403, 'only the owner invites');
  assert.equal((await call('owner', 'POST', `/api/ws/${WS}/invitations`, { email: 'not-an-email', role: 'member' })).status, 400);
  assert.equal((await call('owner', 'POST', `/api/ws/${WS}/invitations`, { email: 'boss@demo.school', role: 'owner' })).status, 400, 'nobody is invited as owner');
  const ok = await call('owner', 'POST', `/api/ws/${WS}/invitations`, { email: 'New@Demo.School', role: 'instructor' });
  assert.equal(ok.status, 201);
  assert.deepEqual(invites[0][1].roleIds, ['r1'], 'instructor maps to the SSOJet "teacher" role');
  assert.equal(invites[0][1].invitee.email, 'new@demo.school');
  assert.ok(!JSON.stringify(ok.json).includes('secret.example'));
});

test('without SSOJet configured the server answers 503 instead of crashing', async () => {
  const app = createApp();
  const res = await app.request('/api/me', {}, {});
  assert.equal(res.status, 503);
});
