/**
 * The owner's verified Google account is always an ADMIN, so the first admin
 * needs no command-line step and can't be locked out by another admin.
 * firestore.rules has the same list (bootstrapAdmin); change both together.
 */
export const BOOTSTRAP_ADMINS = ['khumbemothumtsoe@gmail.com'];

export const isBootstrapAdmin = (firebaseUser) =>
  !!firebaseUser?.email &&
  firebaseUser.emailVerified === true &&
  BOOTSTRAP_ADMINS.includes(firebaseUser.email.toLowerCase());
