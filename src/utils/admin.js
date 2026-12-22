import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase/config';
import { ROLE_ORDER, roleFromProfile } from './roles';

// Admin controls talk to Firestore directly (they need a connection). What each
// role may do is enforced by firestore.rules, not by this file:
//   Curator+  see people, flagged records and counts; clear flags; delete records
//   Admin     also change roles, suspend/reinstate accounts and read the audit log

export const ROLE_INFO = {
  COLLECTOR: 'Records observations and adds identifications.',
  IDENTIFIER: 'Also sets verification status; their agreement can make a record research grade.',
  CURATOR: 'Also moderates: clears flags, deletes any record, sees everyone in Admin.',
  ADMIN: 'Also changes roles, suspends accounts and reads the audit log.',
};

const toDate = (v) => (v?.toDate ? v.toDate() : v instanceof Date ? v : v ? new Date(v) : null);

export const displayNameOf = (u) => u.displayName || u.email || `${u.id.slice(0, 8)}…`;

/** Live list of user profiles, admins first, then by name. */
export const watchUsers = (onData, onError) =>
  onSnapshot(
    collection(db, 'users'),
    (snap) =>
      onData(
        snap.docs
          .map((d) => {
            const data = d.data();
            return {
              ...data,
              id: d.id,
              role: roleFromProfile(data),
              suspended: data.suspended === true,
              joinedAt: toDate(data.joinedAt),
            };
          })
          .sort(
            (a, b) =>
              ROLE_ORDER.indexOf(b.role) - ROLE_ORDER.indexOf(a.role) ||
              displayNameOf(a).localeCompare(displayNameOf(b)),
          ),
      ),
    onError,
  );

/**
 * Write an admin change and its audit entry together. The rules refuse the
 * change unless the entry exists in the same write and names this admin and
 * this user.
 */
const adminWrite = async (admin, target, change, entry) => {
  const logRef = doc(collection(db, 'adminLog'));
  const batch = writeBatch(db);
  batch.set(logRef, {
    actorUid: admin.id,
    actorName: admin.displayName || admin.email || admin.id,
    targetUid: target.id,
    targetName: displayNameOf(target),
    at: serverTimestamp(),
    ...entry,
  });
  batch.update(doc(db, 'users', target.id), {
    ...change,
    adminUpdatedAt: serverTimestamp(),
    lastAdminLog: logRef.id,
  });
  await batch.commit();
};

export const changeRole = (admin, target, role) => {
  if (!ROLE_ORDER.includes(role)) throw new Error(`Unknown role ${role}`);
  return adminWrite(admin, target, { role }, { action: 'role', before: target.role, after: role });
};

export const setSuspended = (admin, target, suspended, reason = '') => {
  const why = reason.trim() || null;
  return adminWrite(
    admin,
    target,
    { suspended, suspendedReason: suspended ? why : null },
    {
      action: suspended ? 'suspend' : 'unsuspend',
      before: target.suspended ? 'suspended' : 'active',
      after: suspended ? 'suspended' : 'active',
      ...(why ? { reason: why } : {}),
    },
  );
};

/** Latest audit entries, newest first (admins only). */
export const watchAdminLog = (onData, onError, max = 100) =>
  onSnapshot(
    query(collection(db, 'adminLog'), orderBy('at', 'desc'), limit(max)),
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data(), at: toDate(d.data().at) }))),
    onError,
  );

/** Live list of records an identifier has flagged. */
export const watchFlagged = (onData, onError) =>
  onSnapshot(
    query(collection(db, 'observations'), where('status', '==', 'FLAGGED'), limit(200)),
    (snap) =>
      onData(
        snap.docs
          .map((d) => ({ remoteId: d.id, ...d.data(), updatedAt: toDate(d.data().updatedAt) }))
          .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)),
      ),
    onError,
  );

export const clearFlag = (remoteId) =>
  updateDoc(doc(db, 'observations', remoteId), { status: 'UNVERIFIED', updatedAt: serverTimestamp() });

export const deleteRecord = (remoteId) => deleteDoc(doc(db, 'observations', remoteId));

const count = async (q) => (await getCountFromServer(q)).data().count;

/** Totals for the overview: people by role and records by status. */
export const loadOverview = async () => {
  const users = collection(db, 'users');
  const obs = collection(db, 'observations');
  const [people, suspended, records, flagged, research, ...byRole] = await Promise.all([
    count(users),
    count(query(users, where('suspended', '==', true))),
    count(obs),
    count(query(obs, where('status', '==', 'FLAGGED'))),
    count(query(obs, where('status', '==', 'RESEARCH_GRADE'))),
    ...ROLE_ORDER.slice(1).map((r) => count(query(users, where('role', '==', r)))),
  ]);
  const elevated = Object.fromEntries(ROLE_ORDER.slice(1).map((r, i) => [r, byRole[i]]));
  return {
    people,
    suspended,
    records,
    flagged,
    research,
    byRole: { COLLECTOR: people - Object.values(elevated).reduce((a, b) => a + b, 0), ...elevated },
  };
};
