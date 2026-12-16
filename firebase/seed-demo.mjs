#!/usr/bin/env node
// Seed the competition demo in Firestore with the Admin SDK (bypasses security rules, so it
// runs on YOUR machine only, never in the browser):
//   one institutional workspace, an owner/instructor, a student member, an optional viewer,
//   a demo subscription (no payment collected) and the saved-mission counter.
//
// 1. Firebase console → Authentication → Users → Add user: create TEST accounts and copy their UIDs.
// 2. Project settings → Service accounts → Generate new private key. Save the JSON OUTSIDE this
//    repository (never commit it) and point GOOGLE_APPLICATION_CREDENTIALS at it.
// 3. node firebase/seed-demo.mjs --project <project-id> --instructor <UID> --student <UID> [--viewer <UID>]
//
// With FIRESTORE_EMULATOR_HOST set it seeds the local emulator instead (no credentials needed).
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const { project, instructor, student, viewer } = args;
const name = args.name || 'HIT Planetary Mission Lab (demo)';
const plan = args.plan || 'institutional';
if (!project || !instructor || !student) {
  console.error('usage: node firebase/seed-demo.mjs --project <id> --instructor <UID> --student <UID> [--viewer <UID>] [--name "..."] [--plan explorer|pro|institutional]');
  process.exit(1);
}
if (!['explorer', 'pro', 'institutional'].includes(plan)) { console.error('plan must be explorer, pro or institutional'); process.exit(1); }

initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId: project } : { credential: applicationDefault(), projectId: project });
const db = getFirestore();
const ws = db.collection('workspaces').doc();
const batch = db.batch();
batch.set(ws, { name, createdBy: instructor, createdAt: FieldValue.serverTimestamp() });
batch.set(ws.collection('members').doc(instructor), { uid: instructor, role: 'owner' });
batch.set(ws.collection('members').doc(student), { uid: student, role: 'member' });
if (viewer) batch.set(ws.collection('members').doc(viewer), { uid: viewer, role: 'viewer' });
batch.set(ws.collection('meta').doc('usage'), { missions: 0 });
batch.set(db.collection('subscriptions').doc(ws.id), {
  plan, status: 'trialing', isDemo: true, seats: 60,
  periodEnd: Timestamp.fromMillis(Date.now() + 30 * 864e5),
});
batch.set(db.collection('users').doc(instructor), { displayName: 'Demo instructor' }, { merge: true });
batch.set(db.collection('users').doc(student), { displayName: 'Demo student' }, { merge: true });
await batch.commit();
console.log(`Seeded workspace "${name}" (${ws.id}) on the ${plan} demo plan in project ${project}.`);
