// Firestore security rules + FirestoreMissionRepository, run against the local emulator:
//   npm run test:firebase
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import * as fs from 'firebase/firestore';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, collectionGroup, getDocs, query, where, writeBatch, increment, serverTimestamp } from 'firebase/firestore';
import { FirestoreMissionRepository } from '../src/workspace/firestoreMissionRepository.js';
import { ConflictError } from '../src/workspace/missionRepository.js';
import { createSnapshot } from '../src/lib/missionSnapshot.js';

let env;
fs.setLogLevel('silent');
const WS = 'ws-lab', WS2 = 'ws-explorer';
const snap = (title = 'Jezero training mission') => createSnapshot({
  title, body: 'mars', regionId: 'jezero-marswalk', waypoints: [{ name: 'LZ', x: 0, z: 0 }, { name: 'S1', x: 1, z: 1 }],
  verdict: { status: 'READY', reasons: [] },
});
const db = (uid) => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).firestore();
const repo = (uid, ws = WS) => new FirestoreMissionRepository(fs, db(uid), ws, () => uid);

before(async () => {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
  env = await initializeTestEnvironment({ projectId: 'demo-aeroatlas', firestore: { rules: readFileSync('firebase/firestore.rules', 'utf8'), host, port: +port } });
});
after(async () => { await env?.cleanup(); });

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, `workspaces/${WS}`), { name: 'Lab', createdBy: 'owner' });
    for (const [uid, role] of [['owner', 'owner'], ['instr', 'instructor'], ['student', 'member'], ['student2', 'member'], ['viewer', 'viewer']])
      await setDoc(doc(d, `workspaces/${WS}/members/${uid}`), { uid, role });
    await setDoc(doc(d, `workspaces/${WS}/meta/usage`), { missions: 0 });
    await setDoc(doc(d, `subscriptions/${WS}`), { plan: 'institutional', status: 'trialing', isDemo: true, seats: 60 });
    await setDoc(doc(d, `workspaces/${WS2}`), { name: 'Free club', createdBy: 'student' });
    await setDoc(doc(d, `workspaces/${WS2}/members/student`), { uid: 'student', role: 'owner' });
    await setDoc(doc(d, `workspaces/${WS2}/meta/usage`), { missions: 3 });
    await setDoc(doc(d, `subscriptions/${WS2}`), { plan: 'explorer', status: 'active', isDemo: true });
  });
});

test('two members share a mission; outsiders and guests cannot read it by guessed id', async () => {
  const { id } = await repo('student').save(snap());
  const other = await repo('instr').get(id);
  assert.equal(other.snapshot.title, 'Jezero training mission');
  assert.equal((await repo('viewer').list()).length, 1);
  await assertFails(getDoc(doc(db('outsider'), `workspaces/${WS}/missions/${id}`)));
  await assertFails(getDoc(doc(db(null), `workspaces/${WS}/missions/${id}`)));
  await assertFails(getDocs(collection(db('outsider'), `workspaces/${WS}/missions`)));
});

test('viewer cannot create or edit', async () => {
  const { id } = await repo('student').save(snap());
  await assert.rejects(repo('viewer').save(snap()), /Not permitted/);
  await assert.rejects(repo('viewer').save(snap('edit'), { id, revision: 1 }), /Not permitted/);
});

test('members edit only their own missions; instructors edit any', async () => {
  const { id } = await repo('student').save(snap());
  await assert.rejects(repo('student2').save(snap('hijack'), { id, revision: 1 }), /Not permitted/);
  const r = await repo('instr').save(snap('instructor edit'), { id, revision: 1 });
  assert.equal(r.revision, 2);
  await repo('student').archive(id);
  assert.equal((await repo('instr').list()).length, 0);
  assert.equal((await repo('instr').list({ includeArchived: true })).length, 1);
});

test('stale revision gives a conflict instead of overwriting', async () => {
  const { id } = await repo('student').save(snap());
  await repo('instr').save(snap('first'), { id, revision: 1 });
  await assert.rejects(repo('student').save(snap('second'), { id, revision: 1 }), ConflictError);
});

test('immutable fields, revision skipping and deletes are refused', async () => {
  const { id } = await repo('student').save(snap());
  const ref = doc(db('student'), `workspaces/${WS}/missions/${id}`);
  await assertFails(updateDoc(ref, { createdBy: 'instr', revision: 2, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(ref, { title: 'x', revision: 5, updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(ref));
  await assertSucceeds(updateDoc(ref, { title: 'ok', revision: 2, updatedAt: serverTimestamp() }));
});

test('creating without incrementing the quota counter is refused; forged creator too', async () => {
  const d = db('student');
  const base = { title: 't', body: 'mars', status: 'READY', snapshot: snap(), revision: 1, archived: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
  await assertFails(setDoc(doc(d, `workspaces/${WS}/missions/m1`), { ...base, createdBy: 'student' }));
  const b = writeBatch(d);
  b.set(doc(d, `workspaces/${WS}/missions/m2`), { ...base, createdBy: 'instr' });
  b.update(doc(d, `workspaces/${WS}/meta/usage`), { missions: increment(1) });
  await assertFails(b.commit());
});

test('plan quota is enforced by the rules (Explorer = 3)', async () => {
  await assert.rejects(repo('student', WS2).save(snap()), /Not permitted/);
});

test('members cannot promote themselves; owners cannot edit their own row; owners manage others', async () => {
  await assertFails(updateDoc(doc(db('student'), `workspaces/${WS}/members/student`), { role: 'owner' }));
  await assertFails(setDoc(doc(db('student'), `workspaces/${WS}/members/newbie`), { uid: 'newbie', role: 'member' }));
  await assertFails(updateDoc(doc(db('owner'), `workspaces/${WS}/members/owner`), { role: 'viewer' }));
  await assertSucceeds(setDoc(doc(db('owner'), `workspaces/${WS}/members/newbie`), { uid: 'newbie', role: 'viewer' }));
  await assertSucceeds(updateDoc(doc(db('owner'), `workspaces/${WS}/members/student2`), { role: 'viewer' }));
});

test('nobody writes subscriptions or workspaces from the browser', async () => {
  await assertFails(updateDoc(doc(db('owner'), `subscriptions/${WS}`), { plan: 'institutional', status: 'active' }));
  await assertFails(setDoc(doc(db('student'), `subscriptions/${WS2}`), { plan: 'institutional', status: 'active' }));
  await assertFails(setDoc(doc(db('student'), 'workspaces/new'), { name: 'x', createdBy: 'student' }));
  await assertSucceeds(getDoc(doc(db('student'), `subscriptions/${WS}`)));
  await assertFails(getDoc(doc(db('outsider'), `subscriptions/${WS}`)));
  await assertFails(updateDoc(doc(db('student'), `workspaces/${WS}/meta/usage`), { missions: 0 }));
});

test('users list only their own memberships', async () => {
  const mine = await assertSucceeds(getDocs(query(collectionGroup(db('student'), 'members'), where('uid', '==', 'student'))));
  assert.deepEqual(mine.docs.map((d) => d.ref.parent.parent.id).sort(), [WS, WS2].sort());
  await assertFails(getDocs(query(collectionGroup(db('student'), 'members'), where('uid', '==', 'instr'))));
});
