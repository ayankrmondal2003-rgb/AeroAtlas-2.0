// Workspace roles. Mirrors the row-level-security rules in supabase/schema.sql so the UI
// can hide actions a role cannot take. UI hiding is NOT authorisation: the database decides.

export const ROLES = Object.freeze(['owner', 'instructor', 'member', 'viewer']);

/**
 * @param {string} role
 * @param {'read'|'create'|'edit'|'archive'|'manageMembers'|'manageBilling'|'manageTraining'} action
 * @param {{ownsMission?: boolean}} [ctx]
 */
export function can(role, action, ctx = {}) {
  if (!ROLES.includes(role)) return false;
  switch (action) {
    case 'read': return true;
    case 'create': return role !== 'viewer';
    case 'edit':
    case 'archive': return role === 'owner' || role === 'instructor' || (role === 'member' && !!ctx.ownsMission);
    case 'manageTraining': return role === 'owner' || role === 'instructor';
    case 'manageMembers': return role === 'owner';
    case 'manageBilling': return false; // server-managed only; no browser writes to subscriptions
    default: return false;
  }
}
