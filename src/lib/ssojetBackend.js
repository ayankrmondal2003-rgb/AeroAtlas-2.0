// SSOJet backend: sign-in, sign-up and single sign-on through SSOJet's hosted page, handled by
// the server in server/app.js. The browser never sees a token: the session is an encrypted,
// httpOnly cookie, and every workspace call goes through /api where the server checks the role.
import { parseSnapshot, validateSnapshot } from './missionSnapshot.js';
import { ConflictError } from '../workspace/missionRepository.js';

async function call(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(path, { method, credentials: 'same-origin', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw Error('Cloud workspace unreachable: check the connection. Local saves still work.');
  }
  const json = await res.json().catch(() => ({}));
  if (res.status === 409) throw new ConflictError(json.error);
  if (!res.ok) throw Error(json.error || `Server error (${res.status})`);
  return json;
}

const here = () => `${location.pathname}${location.search}`;

/** Full-page redirect to SSOJet. With an email, SSOJet routes the user to their school's own sign-in. */
export function ssojetLoginUrl({ email = '', returnTo = here() } = {}) {
  const q = new URLSearchParams({ returnTo });
  if (email) q.set('login_hint', email.trim());
  return `/auth/login?${q}`;
}

export class HttpMissionRepository {
  constructor(workspaceId) { this.base = `/api/ws/${encodeURIComponent(workspaceId)}/missions`; this.kind = 'cloud'; }
  async list({ includeArchived = false } = {}) { return (await call(`${this.base}${includeArchived ? '?archived=1' : ''}`)).missions; }
  async get(id) {
    try {
      const r = await call(`${this.base}/${encodeURIComponent(id)}`);
      return { id: r.id, title: r.title, revision: r.revision, archived: r.archived, createdBy: r.createdBy, snapshot: parseSnapshot(r.snapshot) };
    } catch (e) { if (/not found/i.test(e.message)) return null; throw e; }
  }
  async save(snapshot, { id = null, revision = null } = {}) {
    const v = validateSnapshot(snapshot);
    if (!v.ok) throw Error(`Cannot save: ${v.errors.join('; ')}`);
    return id
      ? call(`${this.base}/${encodeURIComponent(id)}`, { method: 'PUT', body: { snapshot, revision } })
      : call(this.base, { method: 'POST', body: { snapshot } });
  }
  async duplicate(id) {
    const row = await this.get(id);
    if (!row) throw Error('Mission not found');
    return this.save({ ...row.snapshot, title: `${row.snapshot.title} (copy)`.slice(0, 120) });
  }
  async archive(id, archived = true) { await call(`${this.base}/${encodeURIComponent(id)}/archive`, { method: 'POST', body: { archived } }); }
}

export async function createSsojetBackend() {
  let me = null;
  const load = async () => {
    try { me = await call('/api/me'); } catch (e) {
      if (/sign in/i.test(e.message)) { me = null; return; }
      throw e;
    }
  };
  await load();

  return {
    name: 'ssojet',
    label: 'SSOJet',
    redirects: true, // sign-in leaves the page and comes back
    currentUser: () => (me ? { id: me.user.id, email: me.user.email, name: me.user.name } : null),
    /** Leaves the page for SSOJet; never resolves. */
    signIn(email) {
      location.assign(ssojetLoginUrl({ email }));
      return new Promise(() => {});
    },
    /** POST so another site can't sign people out; the server answers with a redirect back. */
    async signOut() {
      const f = document.createElement('form');
      f.method = 'post';
      f.action = '/auth/logout';
      const r = document.createElement('input');
      r.type = 'hidden'; r.name = 'returnTo'; r.value = here();
      f.append(r);
      document.body.append(f);
      f.submit();
      await new Promise(() => {});
    },
    async memberships() { if (!me) await load(); return me?.memberships ?? []; },
    missions(workspaceId) { return new HttpMissionRepository(workspaceId); },
    members(workspaceId) { return call(`/api/ws/${encodeURIComponent(workspaceId)}/members`).then((r) => r.members); },
    invite(workspaceId, email, role) { return call(`/api/ws/${encodeURIComponent(workspaceId)}/invitations`, { method: 'POST', body: { email, role } }); },
  };
}
