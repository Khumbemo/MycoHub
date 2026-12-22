#!/usr/bin/env node
// Assign a MycoHub role to a user from the command line. Use it once to make
// the first ADMIN; after that, admins manage roles in the app (Admin page).
//
//   GOOGLE_APPLICATION_CREDENTIALS=service-account.json \
//     node scripts/set-role.mjs <uid-or-email> <COLLECTOR|IDENTIFIER|CURATOR|ADMIN>
//
// Get the service-account key from Firebase console → Project settings →
// Service accounts → Generate new private key. Keep it out of git.
// The role is stored on the user's profile (users/{uid}.role), which is what
// the security rules read; the app picks the change up immediately.
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const ROLES = ['COLLECTOR', 'IDENTIFIER', 'CURATOR', 'ADMIN'];
const [who, role] = process.argv.slice(2);

if (!who || !ROLES.includes(role)) {
  console.error(`Usage: node scripts/set-role.mjs <uid-or-email> <${ROLES.join('|')}>`);
  process.exit(1);
}

const projectId = process.env.FIREBASE_PROJECT_ID || 'mycohub-mutha';
initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { credential: applicationDefault(), projectId });

const auth = getAuth();
const user = who.includes('@') ? await auth.getUserByEmail(who) : await auth.getUser(who);

const db = getFirestore();
const ref = db.doc(`users/${user.uid}`);
const existing = await ref.get();
const before = existing.get('role') ?? 'COLLECTOR';
const logRef = db.collection('adminLog').doc();
const batch = db.batch();
batch.set(logRef, {
  action: 'role',
  actorUid: 'set-role-script',
  actorName: 'scripts/set-role.mjs',
  targetUid: user.uid,
  targetName: user.email ?? user.displayName ?? user.uid,
  before,
  after: role,
  at: FieldValue.serverTimestamp(),
});
const change = { role, adminUpdatedAt: FieldValue.serverTimestamp(), lastAdminLog: logRef.id };
if (existing.exists) batch.update(ref, change);
// A user who has never opened the app has no profile yet: create one.
else
  batch.set(ref, {
    id: user.uid,
    email: user.email ?? '',
    displayName: user.displayName ?? '',
    joinedAt: FieldValue.serverTimestamp(),
    ...change,
  });
await batch.commit();

console.log(`Set role ${role} for ${user.email ?? user.uid} (was ${before})`);
