// Optional cloud backend. Without VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY the app
// stays in guest/local mode and nothing here loads. Browser keys are public by design;
// never put a service-role / secret key in a VITE_ variable.
let clientPromise = null;

export function cloudConfigured() {
  const env = import.meta.env || {};
  return !!(env.VITE_SUPABASE_URL && env.VITE_SUPABASE_PUBLISHABLE_KEY);
}

export function getSupabase() {
  if (!cloudConfigured()) return Promise.resolve(null);
  clientPromise ||= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true },
    }));
  return clientPromise;
}

/** Memberships of the signed-in user, with workspace name and server-managed plan. */
export async function loadMemberships(sb) {
  const { data, error } = await sb.from('workspace_members')
    .select('role, workspace:workspaces(id, name, subscription:subscriptions(plan, status, period_end, is_demo, seats))');
  if (error) throw Error(error.message);
  return data.map((m) => ({
    role: m.role, id: m.workspace.id, name: m.workspace.name,
    subscription: Array.isArray(m.workspace.subscription) ? m.workspace.subscription[0] || null : m.workspace.subscription,
  }));
}
