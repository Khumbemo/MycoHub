export const ROLE_ORDER = ['COLLECTOR', 'IDENTIFIER', 'CURATOR', 'ADMIN'];

/**
 * The effective role comes from the user's profile (users/{uid}.role), which
 * security rules let only an admin change. Anything missing or unknown is a COLLECTOR.
 */
export const roleFromProfile = (profile) => {
  const role = profile?.role;
  return typeof role === 'string' && ROLE_ORDER.includes(role) ? role : 'COLLECTOR';
};

export const roleAtLeast = (role, required) => !!role && ROLE_ORDER.indexOf(role) >= ROLE_ORDER.indexOf(required);
