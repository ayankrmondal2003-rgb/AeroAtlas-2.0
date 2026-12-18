// Cloud backend selection. The app runs in guest/local mode unless one is configured.
//
//   VITE_BACKEND=firebase | supabase | ssojet   (optional; picks one explicitly)
//   Firebase: VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID, VITE_FIREBASE_APP_ID
//   Supabase: VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY
//   SSOJet:   no browser values at all; its secrets live on the server (server/app.js, docs/SSOJET.md)
// Without VITE_BACKEND, Firebase wins when both are configured. All these browser values are
// public by design; never put an admin/service-role key in a VITE_ variable.
//
// Every backend returns the same adapter:
//   { name, label, currentUser(), signIn(email, password), signOut(), memberships(), missions(workspaceId) }
// memberships() → [{ id, name, role, subscription: { plan, status, periodEnd, seats, isDemo } | null }]
// missions(id)  → repository with list/get/save/duplicate/archive (see workspace/missionRepository.js)

let pending = null;

const env = () => import.meta.env || {};

export function firebaseConfig() {
  const e = env();
  if (!e.VITE_FIREBASE_API_KEY || !e.VITE_FIREBASE_PROJECT_ID) return null;
  return {
    apiKey: e.VITE_FIREBASE_API_KEY,
    authDomain: e.VITE_FIREBASE_AUTH_DOMAIN || `${e.VITE_FIREBASE_PROJECT_ID}.firebaseapp.com`,
    projectId: e.VITE_FIREBASE_PROJECT_ID,
    appId: e.VITE_FIREBASE_APP_ID,
  };
}

export function backendName() {
  const e = env();
  const wanted = (e.VITE_BACKEND || '').toLowerCase();
  const hasFirebase = !!firebaseConfig();
  const hasSupabase = !!(e.VITE_SUPABASE_URL && e.VITE_SUPABASE_PUBLISHABLE_KEY);
  if (wanted === 'firebase') return hasFirebase ? 'firebase' : null;
  if (wanted === 'supabase') return hasSupabase ? 'supabase' : null;
  if (wanted === 'ssojet') return 'ssojet';
  return hasFirebase ? 'firebase' : hasSupabase ? 'supabase' : null;
}

export const backendConfigured = () => backendName() !== null;

/** Lazily loads the configured backend's SDK. Resolves to null in guest mode. */
export function getBackend() {
  const name = backendName();
  if (!name) return Promise.resolve(null);
  pending ||= name === 'firebase'
    ? import('./firebaseBackend.js').then((m) => m.createFirebaseBackend(firebaseConfig()))
    : name === 'ssojet'
      ? import('./ssojetBackend.js').then((m) => m.createSsojetBackend())
      : import('./supabaseBackend.js').then((m) => m.createSupabaseBackend());
  pending.catch(() => { pending = null; }); // a failed load can be retried
  return pending;
}
