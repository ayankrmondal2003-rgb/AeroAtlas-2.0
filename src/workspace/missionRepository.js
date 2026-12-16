// Mission plan storage. Guests save locally (this browser only); signed-in users can
// explicitly upload a plan into a workspace. Local history is never uploaded automatically.
// Planned routes live here; recorded EVA Journal tracks stay in their own IndexedDB store.
import { parseSnapshot, validateSnapshot } from '../lib/missionSnapshot.js';

const LOCAL_KEY = 'aeroatlas-plans-v1';
const uid = () => (globalThis.crypto?.randomUUID?.() || `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

export class ConflictError extends Error {
  constructor(msg = 'Someone else saved this mission since you opened it. Reload it to see their changes, or save yours as a copy.') { super(msg); this.name = 'ConflictError'; }
}

export class LocalMissionRepository {
  constructor(storage = globalThis.localStorage) { this.storage = storage; this.kind = 'local'; }
  #read() {
    try { const j = JSON.parse(this.storage?.getItem(LOCAL_KEY) || '[]'); return Array.isArray(j) ? j : []; } catch { return []; }
  }
  #write(rows) {
    if (!this.storage) throw Error('Local storage is unavailable in this browser');
    this.storage.setItem(LOCAL_KEY, JSON.stringify(rows));
  }
  async list({ includeArchived = false } = {}) {
    return this.#read().filter((r) => includeArchived || !r.archived)
      .map(({ id, title, revision, archived, updatedAt, snapshot }) => ({ id, title, revision, archived, updatedAt, body: snapshot.body, status: snapshot.verdict?.status }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  async get(id) {
    const row = this.#read().find((r) => r.id === id);
    if (!row) return null;
    return { ...row, snapshot: parseSnapshot(row.snapshot) };
  }
  /** Create (no id) or update with optimistic concurrency on `revision`. */
  async save(snapshot, { id = null, revision = null } = {}) {
    const v = validateSnapshot(snapshot);
    if (!v.ok) throw Error(`Cannot save: ${v.errors.join('; ')}`);
    const rows = this.#read();
    const now = new Date().toISOString();
    if (!id) {
      const row = { id: uid(), title: snapshot.title, revision: 1, archived: false, createdAt: now, updatedAt: now, snapshot };
      rows.push(row); this.#write(rows);
      return { id: row.id, revision: 1 };
    }
    const row = rows.find((r) => r.id === id);
    if (!row) throw Error('Mission not found');
    if (revision !== null && row.revision !== revision) throw new ConflictError();
    Object.assign(row, { title: snapshot.title, snapshot, revision: row.revision + 1, updatedAt: now });
    this.#write(rows);
    return { id, revision: row.revision };
  }
  async duplicate(id) {
    const row = await this.get(id);
    if (!row) throw Error('Mission not found');
    return this.save({ ...row.snapshot, title: `${row.snapshot.title} (copy)`.slice(0, 120) });
  }
  async archive(id, archived = true) {
    const rows = this.#read();
    const row = rows.find((r) => r.id === id);
    if (!row) throw Error('Mission not found');
    row.archived = archived; row.updatedAt = new Date().toISOString(); row.revision += 1;
    this.#write(rows);
  }
}

/** Workspace missions in Supabase. Row-level security decides who sees and edits what. */
export class CloudMissionRepository {
  constructor(supabase, workspaceId) { this.sb = supabase; this.workspaceId = workspaceId; this.kind = 'cloud'; }
  async list({ includeArchived = false } = {}) {
    let q = this.sb.from('missions').select('id,title,revision,archived,updated_at,created_by,snapshot->>body,snapshot->verdict->>status')
      .eq('workspace_id', this.workspaceId).order('updated_at', { ascending: false });
    if (!includeArchived) q = q.eq('archived', false);
    const { data, error } = await q;
    if (error) throw Error(error.message);
    return data.map((r) => ({ id: r.id, title: r.title, revision: r.revision, archived: r.archived, updatedAt: r.updated_at, createdBy: r.created_by, body: r.body, status: r.status }));
  }
  async get(id) {
    const { data, error } = await this.sb.from('missions').select('*').eq('id', id).maybeSingle();
    if (error) throw Error(error.message);
    if (!data) return null;
    return { id: data.id, title: data.title, revision: data.revision, archived: data.archived, createdBy: data.created_by, snapshot: parseSnapshot(data.snapshot) };
  }
  async save(snapshot, { id = null, revision = null } = {}) {
    const v = validateSnapshot(snapshot);
    if (!v.ok) throw Error(`Cannot save: ${v.errors.join('; ')}`);
    if (!id) {
      const { data, error } = await this.sb.from('missions').insert({ workspace_id: this.workspaceId, title: snapshot.title, snapshot }).select('id,revision').single();
      if (error) throw Error(error.message);
      return data;
    }
    // revision is bumped by a trigger; matching on the old revision gives optimistic concurrency
    const { data, error } = await this.sb.from('missions').update({ title: snapshot.title, snapshot })
      .eq('id', id).eq('revision', revision).select('id,revision');
    if (error) throw Error(error.message);
    if (!data.length) throw new ConflictError();
    return data[0];
  }
  async duplicate(id) {
    const row = await this.get(id);
    if (!row) throw Error('Mission not found');
    return this.save({ ...row.snapshot, title: `${row.snapshot.title} (copy)`.slice(0, 120) });
  }
  async archive(id, archived = true) {
    const { data, error } = await this.sb.from('missions').update({ archived }).eq('id', id).select('id');
    if (error) throw Error(error.message);
    if (!data.length) throw Error('Not permitted or not found');
  }
}
