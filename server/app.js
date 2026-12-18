// Aero Atlas server: SSOJet sign-in and the workspace API, run as Cloudflare Pages Functions
// (functions/auth and functions/api). Web Standards only, so it also runs in Node for tests.
//
//   /auth/login, /auth/callback, /auth/logout (POST), /auth/session   mounted by @ssojet/hono
//   GET  /api/me                                   who is signed in + their schools and roles
//   GET  /api/ws/:ws/missions                      list (any member)
//   POST /api/ws/:ws/missions                      create (member and above, within the plan quota)
//   GET  /api/ws/:ws/missions/:id                  read (any member)
//   PUT  /api/ws/:ws/missions/:id                  update (owner/instructor, or the member who made it)
//   POST /api/ws/:ws/missions/:id/archive          archive or restore (same rule as update)
//   GET  /api/ws/:ws/members                       members and roles (owner/instructor)
//   POST /api/ws/:ws/invitations                   invite by email with a role (owner)
//
// Every decision is made here, on the server, from the SSOJet session. The browser only hides
// buttons. Secrets (client secret, session key, management secret) live in Cloudflare
// environment variables or .dev.vars, never in VITE_ variables.
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { ssojet } from '@ssojet/hono';
import { SSOJetManagement } from '@ssojet/server-js';
import { can, ROLES } from '../src/workspace/permissions.js';
import { PLANS, planOf } from '../src/workspace/entitlements.js';
import { validateSnapshot } from '../src/lib/missionSnapshot.js';

// ------------------------------------------------------------------ roles
const RANK = { viewer: 0, member: 1, instructor: 2, owner: 3 };
// SSOJet role names → Aero Atlas roles. Unknown names give nothing (least privilege).
const ALIAS = {
  owner: 'owner', admin: 'owner', sys_owner: 'owner', sys_admin: 'owner', 'system owner': 'owner', 'system admin': 'owner',
  instructor: 'instructor', teacher: 'instructor',
  member: 'member', student: 'member',
  viewer: 'viewer', guest: 'viewer', read: 'viewer',
};

/** The highest Aero Atlas role among SSOJet role names; a member with no known role is a viewer. */
export function appRole(names = []) {
  let best = 'viewer';
  for (const n of names) {
    const r = ALIAS[String(n ?? '').trim().toLowerCase()];
    if (r && RANK[r] > RANK[best]) best = r;
  }
  return best;
}

const subscription = (meta, env) => {
  const plan = PLANS[meta?.plan] ? meta.plan : PLANS[env?.AA_TENANT_PLAN] ? env.AA_TENANT_PLAN : 'explorer';
  return { plan, status: 'active', periodEnd: null, seats: null, isDemo: true };
};

// ------------------------------------------------------------------ directory (who belongs where)
const mgmtCache = new Map();
function management(env) {
  const key = env.SSOJET_MGMT_CLIENT_ID;
  if (!mgmtCache.has(key)) {
    mgmtCache.set(key, new SSOJetManagement({
      clientId: env.SSOJET_MGMT_CLIENT_ID, clientSecret: env.SSOJET_MGMT_CLIENT_SECRET,
      ...(env.SSOJET_MGMT_API_URL ? { apiUrl: env.SSOJET_MGMT_API_URL } : {}),
    }));
  }
  return mgmtCache.get(key);
}
const hasManagement = (env) => !!(env?.SSOJET_MGMT_CLIENT_ID && env?.SSOJET_MGMT_CLIENT_SECRET);

/**
 * Memberships from the token alone, used only when no management client is configured.
 * A token is a snapshot from sign-in, so a role change shows up at the next sign-in.
 */
export function membershipsFromClaims(claims = {}, env = {}) {
  const out = [];
  const add = (id, name, roles, meta) => {
    if (!id || out.some((m) => m.id === String(id))) return;
    out.push({ id: String(id), name: String(name || id), role: appRole(Array.isArray(roles) ? roles.map((r) => r?.name ?? r) : [roles]), subscription: subscription(meta, env) });
  };
  if (Array.isArray(claims.tenants)) {
    for (const t of claims.tenants) {
      if (typeof t === 'string') add(t, t, claims.roles ?? []);
      else if (t) add(t.id ?? t.tenant_id, t.display_name ?? t.displayName ?? t.name, t.roles ?? [], t.metadata);
    }
  }
  if (claims.tenant_id) add(claims.tenant_id, claims.tenant_name ?? claims.tenant_id, claims.roles ?? []);
  return out;
}

/** The signed-in user's schools (SSOJet tenants) with their Aero Atlas role and plan. */
export async function membershipsFor(env, user) {
  if (!hasManagement(env)) return membershipsFromClaims(user, env);
  const mg = management(env);
  const tenants = await mg.listUserTenants(user.sub);
  const rows = await Promise.all(tenants.map(async (t) => {
    const roles = await mg.getMemberRoles(t.id, user.sub);
    if (!roles) return null; // invited but not yet active
    return { id: t.id, name: t.displayName || t.name, role: appRole(roles.map((r) => r.name)), subscription: subscription(t.metadata, env) };
  }));
  return rows.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
}

// ------------------------------------------------------------------ mission store (Workers KV)
//   m:<ws>:<id>  full record      i:<ws>  index of summaries (one key, so a list is one read)
export class KvMissionStore {
  constructor(kv) { this.kv = kv; }
  async index(ws) { return (await this.kv.get(`i:${ws}`, 'json')) || []; }
  get(ws, id) { return this.kv.get(`m:${ws}:${id}`, 'json'); }
  async put(ws, rec) {
    await this.kv.put(`m:${ws}:${rec.id}`, JSON.stringify(rec));
    const idx = (await this.index(ws)).filter((r) => r.id !== rec.id);
    idx.push(summary(rec));
    await this.kv.put(`i:${ws}`, JSON.stringify(idx));
  }
}
const summary = (r) => ({ id: r.id, title: r.title, revision: r.revision, archived: r.archived, updatedAt: r.updatedAt, createdBy: r.createdBy, body: r.snapshot.body, status: r.snapshot.verdict?.status });

// ------------------------------------------------------------------ app
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const err = (c, status, message) => c.json({ error: message }, status);

/**
 * @param {object} [deps]
 * @param {import('hono').MiddlewareHandler} [deps.auth]  replaces the SSOJet middleware (tests)
 * @param {(env:any, user:any) => Promise<any[]>} [deps.memberships]  replaces the SSOJet directory (tests)
 * @param {(env:any) => any} [deps.directory]  replaces the management client for members/invites (tests)
 */
export function createApp(deps = {}) {
  const app = new Hono();
  const auth = deps.auth ?? ssojet({ logout: { allowGet: false } });
  const memberships = deps.memberships ?? membershipsFor;
  const directory = deps.directory ?? ((env) => (hasManagement(env) ? management(env) : null));

  app.use('*', async (c, next) => {
    if (!deps.auth && !c.env?.SSOJET_DOMAIN) return err(c, 503, 'SSOJet sign-in is not configured on this server');
    return auth(c, next);
  });
  app.onError((e, c) => {
    console.error('aero-atlas api', e);
    return err(c, 500, 'Server error. Local saves still work.');
  });

  const api = new Hono();
  api.use('*', bodyLimit({ maxSize: 300 * 1024, onError: (c) => err(c, 413, 'Mission too large') }));
  api.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    if (!c.var.ssojet?.isAuthenticated) return err(c, 401, 'Sign in first.');
    await next();
  });
  const me = (c) => c.var.ssojet.user;
  const mine = async (c) => {
    const ws = c.req.param('ws');
    if (!ID.test(ws ?? '')) return null;
    const list = await memberships(c.env, me(c));
    return list.find((m) => m.id === ws) || null;
  };
  const store = (c) => {
    if (!c.env?.AA_MISSIONS) throw Error('AA_MISSIONS KV binding missing');
    return new KvMissionStore(c.env.AA_MISSIONS);
  };
  const snapshotFrom = async (c) => {
    const body = await c.req.json().catch(() => null);
    const s = body?.snapshot;
    if (!s || typeof s !== 'object') return { error: 'snapshot missing' };
    const v = validateSnapshot(s);
    return v.ok ? { snapshot: s, body } : { error: `Cannot save: ${v.errors.join('; ')}` };
  };

  api.get('/me', async (c) => {
    const u = me(c);
    return c.json({ user: { id: u.sub, email: u.email ?? null, name: u.name ?? u.email ?? null }, memberships: await memberships(c.env, u), directory: hasManagement(c.env) ? 'management-api' : 'token-claims' });
  });

  api.get('/ws/:ws/missions', async (c) => {
    const m = await mine(c); if (!m) return err(c, 404, 'Workspace not found');
    const all = c.req.query('archived') === '1';
    const rows = (await store(c).index(m.id)).filter((r) => all || !r.archived).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return c.json({ missions: rows, role: m.role });
  });

  api.post('/ws/:ws/missions', async (c) => {
    const m = await mine(c); if (!m) return err(c, 404, 'Workspace not found');
    if (!can(m.role, 'create')) return err(c, 403, `Not permitted: a ${m.role} cannot save missions here.`);
    const { snapshot, error } = await snapshotFrom(c); if (error) return err(c, 400, error);
    const s = store(c);
    const used = (await s.index(m.id)).length;
    const limit = planOf(m.subscription?.plan).limits.savedMissions;
    if (used >= limit) return err(c, 403, `Saved-mission quota used up (${used}/${limit}) on the ${planOf(m.subscription?.plan).name} plan.`);
    const now = new Date().toISOString();
    const rec = { id: crypto.randomUUID(), title: snapshot.title, snapshot, revision: 1, archived: false, createdBy: me(c).sub, createdAt: now, updatedAt: now };
    await s.put(m.id, rec);
    return c.json({ id: rec.id, revision: 1 }, 201);
  });

  api.get('/ws/:ws/missions/:id', async (c) => {
    const m = await mine(c); if (!m) return err(c, 404, 'Workspace not found');
    const id = c.req.param('id'); if (!ID.test(id)) return err(c, 404, 'Mission not found');
    const rec = await store(c).get(m.id, id);
    return rec ? c.json(rec) : err(c, 404, 'Mission not found');
  });

  const change = (fn) => async (c) => {
    const m = await mine(c); if (!m) return err(c, 404, 'Workspace not found');
    const id = c.req.param('id'); if (!ID.test(id)) return err(c, 404, 'Mission not found');
    const s = store(c);
    const rec = await s.get(m.id, id);
    if (!rec) return err(c, 404, 'Mission not found');
    return fn(c, m, s, rec);
  };

  api.put('/ws/:ws/missions/:id', change(async (c, m, s, rec) => {
    if (!can(m.role, 'edit', { ownsMission: rec.createdBy === me(c).sub })) return err(c, 403, `Not permitted: a ${m.role} can only edit missions they made.`);
    const { snapshot, body, error } = await snapshotFrom(c); if (error) return err(c, 400, error);
    if (body.revision != null && body.revision !== rec.revision) return err(c, 409, 'Someone else saved this mission since you opened it. Reload it to see their changes, or save yours as a copy.');
    Object.assign(rec, { title: snapshot.title, snapshot, revision: rec.revision + 1, updatedAt: new Date().toISOString() });
    await s.put(m.id, rec);
    return c.json({ id: rec.id, revision: rec.revision });
  }));

  api.post('/ws/:ws/missions/:id/archive', change(async (c, m, s, rec) => {
    if (!can(m.role, 'archive', { ownsMission: rec.createdBy === me(c).sub })) return err(c, 403, `Not permitted: a ${m.role} can only archive missions they made.`);
    const body = await c.req.json().catch(() => ({}));
    Object.assign(rec, { archived: body?.archived !== false, revision: rec.revision + 1, updatedAt: new Date().toISOString() });
    await s.put(m.id, rec);
    return c.json({ id: rec.id, revision: rec.revision });
  }));

  api.get('/ws/:ws/members', async (c) => {
    const m = await mine(c); if (!m) return err(c, 404, 'Workspace not found');
    if (!can(m.role, 'manageTraining')) return err(c, 403, 'Only owners and instructors can see the member list.');
    const dir = directory(c.env); if (!dir) return err(c, 501, 'Member management needs the SSOJet management API keys on the server.');
    const rows = await dir.listMembers(m.id);
    return c.json({ members: rows.map((r) => ({ id: r.id, email: r.email ?? null, name: [r.firstName, r.lastName].filter(Boolean).join(' ') || null, status: r.status, role: appRole((r.roles || []).map((x) => x.name)), lastLoginAt: r.lastLoginAt ?? null })) });
  });

  api.post('/ws/:ws/invitations', async (c) => {
    const m = await mine(c); if (!m) return err(c, 404, 'Workspace not found');
    if (!can(m.role, 'manageMembers')) return err(c, 403, 'Only the workspace owner can invite people.');
    const dir = directory(c.env); if (!dir) return err(c, 501, 'Invitations need the SSOJet management API keys on the server.');
    const body = await c.req.json().catch(() => ({}));
    const email = String(body?.email ?? '').trim().toLowerCase();
    const role = String(body?.role ?? 'member');
    if (!EMAIL.test(email)) return err(c, 400, 'That email address is not valid.');
    if (!ROLES.includes(role) || role === 'owner') return err(c, 400, 'Role must be instructor, member or viewer.');
    const ssoRoles = await dir.listRoles({ limit: 50 });
    const match = ssoRoles.find((r) => r.isActive !== false && ALIAS[r.name.toLowerCase()] === role);
    if (!match) return err(c, 400, `No SSOJet role maps to "${role}". Create one named ${role} in the SSOJet dashboard.`);
    const u = me(c);
    const inv = await dir.inviteMember(m.id, { invitee: { email }, inviter: { email: u.email ?? 'no-reply@aero-atlas.pages.dev', firstName: u.name ?? undefined }, roleIds: [match.id], sendEmail: true });
    // never return inv.invitationUrl: it is a secret meant only for the invitee's inbox
    return c.json({ email: inv.email, role, emailSent: inv.emailSent, expiresAt: inv.expiresAt ?? null }, 201);
  });

  app.route('/api', api);
  app.notFound((c) => err(c, 404, 'Not found'));
  return app;
}

let shared;
/** Pages Functions entry: one app per isolate. */
export const onRequest = (ctx) => (shared ||= createApp()).fetch(ctx.request, ctx.env, ctx);
