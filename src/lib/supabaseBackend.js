// Supabase backend adapter (alternative to Firebase). Same interface as firebaseBackend.js.
import { getSupabase, loadMemberships } from './supabaseClient.js';
import { CloudMissionRepository } from '../workspace/missionRepository.js';

export async function createSupabaseBackend() {
  const sb = await getSupabase();
  let current = (await sb.auth.getUser()).data?.user || null;
  const user = () => (current ? { id: current.id, email: current.email } : null);
  return {
    name: 'supabase',
    label: 'Supabase',
    currentUser: user,
    async signIn(email, password) {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw Error(error.message);
      current = data.user;
      return user();
    },
    async signOut() { await sb.auth.signOut(); current = null; },
    async memberships() {
      return (await loadMemberships(sb)).map((m) => ({
        ...m,
        subscription: m.subscription ? { plan: m.subscription.plan, status: m.subscription.status, periodEnd: m.subscription.period_end ?? null, seats: m.subscription.seats ?? null, isDemo: m.subscription.is_demo !== false } : null,
      }));
    },
    missions(workspaceId) { return new CloudMissionRepository(sb, workspaceId); },
  };
}
