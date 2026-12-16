// Workspace missions in Cloud Firestore.
//
// Layout (see firebase/firestore.rules):
//   workspaces/{ws}                     { name, createdBy, createdAt }          admin-only writes
//   workspaces/{ws}/members/{uid}       { uid, role }                           owners manage others
//   workspaces/{ws}/missions/{id}       { title, body, status, snapshot, revision, archived, createdBy, createdAt, updatedAt }
//   workspaces/{ws}/meta/usage          { missions }  created-missions counter used for the plan quota
//   subscriptions/{ws}                  { plan, status, periodEnd, seats, isDemo }  admin-only writes
//
// The Firestore SDK functions are passed in (`fs`) so the same class runs in the browser and
// in the emulator tests.
import { parseSnapshot, validateSnapshot } from '../lib/missionSnapshot.js';
import { ConflictError } from './missionRepository.js';

export const firestorePaths = Object.freeze({
  workspace: (ws) => `workspaces/${ws}`,
  members: (ws) => `workspaces/${ws}/members`,
  missions: (ws) => `workspaces/${ws}/missions`,
  usage: (ws) => `workspaces/${ws}/meta/usage`,
  subscription: (ws) => `subscriptions/${ws}`,
});

const iso = (t) => (t?.toDate ? t.toDate().toISOString() : t ?? null);
function explain(e) {
  if (e instanceof ConflictError) return e;
  if (e?.code === 'permission-denied') return Error('Not permitted: your role or plan does not allow this (or the saved-mission quota is used up).');
  if (e?.code === 'unavailable') return Error('Cloud workspace unreachable: check the connection. Local saves still work.');
  return e instanceof Error ? e : Error(String(e));
}

export class FirestoreMissionRepository {
  constructor(fs, db, workspaceId, uid) { Object.assign(this, { fs, db, workspaceId, uid, kind: 'cloud' }); }

  #col() { return this.fs.collection(this.db, firestorePaths.missions(this.workspaceId)); }
  #ref(id) { return this.fs.doc(this.db, firestorePaths.missions(this.workspaceId), id); }

  async list({ includeArchived = false } = {}) {
    const { fs } = this;
    try {
      const snap = await fs.getDocs(fs.query(this.#col(), fs.orderBy('updatedAt', 'desc'), fs.limit(200)));
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .filter((m) => includeArchived || !m.archived)
        .map((m) => ({ id: m.id, title: m.title, revision: m.revision, archived: m.archived, updatedAt: iso(m.updatedAt), createdBy: m.createdBy, body: m.body, status: m.status }));
    } catch (e) { throw explain(e); }
  }

  async get(id) {
    try {
      const d = await this.fs.getDoc(this.#ref(id));
      if (!d.exists()) return null;
      const m = d.data();
      return { id: d.id, title: m.title, revision: m.revision, archived: m.archived, createdBy: m.createdBy, snapshot: parseSnapshot(m.snapshot) };
    } catch (e) { throw explain(e); }
  }

  async save(snapshot, { id = null, revision = null } = {}) {
    const v = validateSnapshot(snapshot);
    if (!v.ok) throw Error(`Cannot save: ${v.errors.join('; ')}`);
    const { fs, db } = this;
    const fields = { title: snapshot.title, body: snapshot.body, status: snapshot.verdict.status, snapshot: JSON.parse(JSON.stringify(snapshot)) };
    try {
      if (!id) {
        // the mission and the quota counter change together, or not at all
        const ref = fs.doc(this.#col());
        const batch = fs.writeBatch(db);
        batch.set(ref, { ...fields, revision: 1, archived: false, createdBy: this.uid(), createdAt: fs.serverTimestamp(), updatedAt: fs.serverTimestamp() });
        batch.update(fs.doc(db, firestorePaths.usage(this.workspaceId)), { missions: fs.increment(1) });
        await batch.commit();
        return { id: ref.id, revision: 1 };
      }
      return await this.#update(id, revision, fields);
    } catch (e) { throw explain(e); }
  }

  /** Optimistic concurrency: only applies when the stored revision is the one the user opened. */
  #update(id, expected, fields) {
    const { fs, db } = this;
    return fs.runTransaction(db, async (tx) => {
      const ref = this.#ref(id);
      const cur = await tx.get(ref);
      if (!cur.exists()) throw Error('Mission not found or not permitted');
      const rev = cur.data().revision;
      if (expected !== null && rev !== expected) throw new ConflictError();
      tx.update(ref, { ...fields, revision: rev + 1, updatedAt: fs.serverTimestamp() });
      return { id, revision: rev + 1 };
    });
  }

  async duplicate(id) {
    const row = await this.get(id);
    if (!row) throw Error('Mission not found');
    return this.save({ ...row.snapshot, title: `${row.snapshot.title} (copy)`.slice(0, 120) });
  }

  async archive(id, archived = true) {
    try { await this.#update(id, null, { archived }); } catch (e) { throw explain(e); }
  }
}
