// Firebase backend: Firebase Authentication (email + password) and Cloud Firestore.
// Access control lives in firebase/firestore.rules; the browser is never trusted.
import { FirestoreMissionRepository, firestorePaths } from '../workspace/firestoreMissionRepository.js';

const AUTH_ERRORS = {
  'auth/invalid-credential': 'Wrong email or password.',
  'auth/invalid-email': 'That email address is not valid.',
  'auth/user-disabled': 'This account has been disabled.',
  'auth/too-many-requests': 'Too many attempts. Wait a little and try again.',
  'auth/network-request-failed': 'Network error: check the connection and try again.',
};
const friendly = (e) => Error(AUTH_ERRORS[e?.code] || e?.message || 'Sign-in failed');

export async function createFirebaseBackend(config) {
  const [{ initializeApp }, auth, fs] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/firestore')]);
  const app = initializeApp(config, 'aeroatlas');
  const a = auth.getAuth(app);
  // memory cache only: signing out leaves no private workspace data on the device
  const db = fs.initializeFirestore(app, { ignoreUndefinedProperties: true, localCache: fs.memoryLocalCache() });
  if (import.meta.env?.VITE_FIREBASE_EMULATOR === '1') {
    // local development against `npm run emulators` (demo project, no real data)
    auth.connectAuthEmulator(a, 'http://127.0.0.1:9099', { disableWarnings: true });
    fs.connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
  await a.authStateReady();
  const user = () => (a.currentUser ? { id: a.currentUser.uid, email: a.currentUser.email } : null);
  const P = firestorePaths;

  return {
    name: 'firebase',
    label: 'Firebase',
    currentUser: user,
    async signIn(email, password) {
      try { await auth.signInWithEmailAndPassword(a, email, password); } catch (e) { throw friendly(e); }
      return user();
    },
    async signOut() { await auth.signOut(a); },
    async memberships() {
      const me = a.currentUser;
      if (!me) return [];
      const snap = await fs.getDocs(fs.query(fs.collectionGroup(db, 'members'), fs.where('uid', '==', me.uid)));
      const rows = await Promise.all(snap.docs.map(async (m) => {
        const wsId = m.ref.parent.parent.id;
        const [ws, sub] = await Promise.all([fs.getDoc(fs.doc(db, P.workspace(wsId))), fs.getDoc(fs.doc(db, P.subscription(wsId)))]);
        const s = sub.exists() ? sub.data() : null;
        return {
          id: wsId, name: ws.exists() ? ws.data().name : wsId, role: m.data().role,
          subscription: s ? { plan: s.plan, status: s.status, periodEnd: s.periodEnd?.toDate?.().toISOString() ?? null, seats: s.seats ?? null, isDemo: s.isDemo !== false } : null,
        };
      }));
      return rows.sort((x, y) => x.name.localeCompare(y.name));
    },
    missions(workspaceId) { return new FirestoreMissionRepository(fs, db, workspaceId, () => a.currentUser?.uid ?? null); },
  };
}
