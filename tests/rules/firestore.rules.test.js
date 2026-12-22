import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection,
  collectionGroup,
  doc,
  writeBatch,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';

let env;

const record = (userId, overrides = {}) => ({
  id: 'local-1',
  userId,
  collectorName: 'Jane Doe',
  collectionNumber: 'JD-001',
  timestamp: '2026-10-04T12:00:00.000Z',
  status: 'UNVERIFIED',
  locality: 'Black Rock Forest',
  latitude: 41.378,
  longitude: -74.004,
  scientificName: 'Amanita muscaria',
  identificationConfidence: 'PROBABLE',
  preserved: false,
  dnaExtracted: false,
  mediaUrls: [],
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  ...overrides,
});

const profile = (uid, role = 'COLLECTOR') => ({
  id: uid,
  email: `${uid}@example.org`,
  displayName: uid,
  role,
  joinedAt: new Date(),
});

const asUser = (uid) => env.authenticatedContext(uid).firestore();

/** Roles live on the profile: seed users/{uid} with the role (and any extras), then act as that user. */
const asRole = async (uid, role, extra = {}) => {
  await env.withSecurityRulesDisabled((ctx) =>
    setDoc(doc(ctx.firestore(), `users/${uid}`), { ...profile(uid, role), ...extra }),
  );
  return asUser(uid);
};

/** Seed a stored observation owned by `owner`, bypassing rules. */
const seed = async (id, owner, overrides = {}) => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'observations', id), {
      ...record(owner, overrides),
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });
  });
};

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-mycohub',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
});

describe('users/{uid}', () => {
  it('lets a user create their own COLLECTOR profile', async () => {
    await assertSucceeds(setDoc(doc(asUser('alice'), 'users/alice'), profile('alice')));
  });

  it('blocks creating a profile with an elevated role', async () => {
    await assertFails(setDoc(doc(asUser('alice'), 'users/alice'), profile('alice', 'ADMIN')));
    await assertFails(setDoc(doc(asUser('alice'), 'users/alice'), profile('alice', 'IDENTIFIER')));
  });

  it("blocks writing someone else's profile", async () => {
    await assertFails(setDoc(doc(asUser('mallory'), 'users/alice'), profile('alice')));
  });

  it('blocks changing your own role later', async () => {
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'users/alice'), profile('alice')));
    await assertFails(updateDoc(doc(asUser('alice'), 'users/alice'), { role: 'ADMIN' }));
    await assertSucceeds(updateDoc(doc(asUser('alice'), 'users/alice'), { displayName: 'Dr Alice' }));
  });

  it('blocks extra fields on create', async () => {
    await assertFails(setDoc(doc(asUser('alice'), 'users/alice'), { ...profile('alice'), isAdmin: true }));
  });

  it('only shows a profile to its owner or a curator', async () => {
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'users/alice'), profile('alice')));
    await assertSucceeds(getDoc(doc(asUser('alice'), 'users/alice')));
    await assertFails(getDoc(doc(asUser('bob'), 'users/alice')));
    await assertSucceeds(getDoc(doc(await asRole('carol', 'CURATOR'), 'users/alice')));
  });
});

describe('observations/{id}: create', () => {
  it('lets a signed-in user create their own UNVERIFIED record', async () => {
    await assertSucceeds(setDoc(doc(asUser('alice'), 'observations/o1'), record('alice')));
  });

  it('blocks unauthenticated writes and reads', async () => {
    const anon = env.unauthenticatedContext().firestore();
    await assertFails(setDoc(doc(anon, 'observations/o1'), record('alice')));
    await assertFails(getDoc(doc(anon, 'observations/o1')));
  });

  it('blocks creating a record for another user', async () => {
    await assertFails(setDoc(doc(asUser('mallory'), 'observations/o1'), record('alice')));
  });

  it('blocks self-verifying on create', async () => {
    await assertFails(setDoc(doc(asUser('alice'), 'observations/o1'), record('alice', { status: 'RESEARCH_GRADE' })));
  });

  it('rejects invalid coordinates and missing names', async () => {
    await assertFails(setDoc(doc(asUser('alice'), 'observations/o1'), record('alice', { latitude: 91 })));
    await assertFails(setDoc(doc(asUser('alice'), 'observations/o2'), record('alice', { longitude: '18E' })));
    await assertFails(setDoc(doc(asUser('alice'), 'observations/o3'), record('alice', { scientificName: '' })));
  });

  it('accepts records without coordinates', async () => {
    await assertSucceeds(
      setDoc(doc(asUser('alice'), 'observations/o1'), record('alice', { latitude: null, longitude: null })),
    );
  });

  it('rejects unknown fields and client-chosen timestamps', async () => {
    await assertFails(setDoc(doc(asUser('alice'), 'observations/o1'), record('alice', { verifiedBy: 'me' })));
    await assertFails(
      setDoc(
        doc(asUser('alice'), 'observations/o2'),
        record('alice', { createdAt: Timestamp.fromDate(new Date(2000, 0, 1)) }),
      ),
    );
  });
});

describe('observations/{id}: update and delete', () => {
  it('lets the owner edit content but not the status', async () => {
    await seed('o1', 'alice');
    await assertSucceeds(updateDoc(doc(asUser('alice'), 'observations/o1'), { locality: 'Kirstenbosch' }));
    await assertFails(updateDoc(doc(asUser('alice'), 'observations/o1'), { status: 'RESEARCH_GRADE' }));
    await assertFails(updateDoc(doc(asUser('alice'), 'observations/o1'), { userId: 'bob' }));
  });

  it("blocks a collector from editing someone else's record", async () => {
    await seed('o1', 'alice');
    await assertFails(updateDoc(doc(asUser('bob'), 'observations/o1'), { scientificName: 'Boletus edulis' }));
    await assertFails(updateDoc(doc(asUser('bob'), 'observations/o1'), { status: 'FLAGGED' }));
  });

  it('lets an identifier change only the status', async () => {
    await seed('o1', 'alice');
    const ident = await asRole('ida', 'IDENTIFIER');
    await assertSucceeds(
      updateDoc(doc(ident, 'observations/o1'), { status: 'RESEARCH_GRADE', updatedAt: serverTimestamp() }),
    );
    await assertFails(updateDoc(doc(ident, 'observations/o1'), { scientificName: 'Amanita phalloides' }));
    await assertFails(updateDoc(doc(ident, 'observations/o1'), { status: 'PUBLISHED' }));
  });

  it('does not trust a role claimed in the ID token', async () => {
    await seed('o1', 'alice');
    const bob = env.authenticatedContext('bob', { role: 'ADMIN' }).firestore(); // no profile: a collector
    await assertFails(updateDoc(doc(bob, 'observations/o1'), { status: 'RESEARCH_GRADE' }));
  });

  it('lets the owner or a curator delete', async () => {
    await seed('o1', 'alice');
    await seed('o2', 'alice');
    await seed('o3', 'alice');
    await assertFails(deleteDoc(doc(asUser('bob'), 'observations/o1')));
    await assertFails(deleteDoc(doc(await asRole('ida', 'IDENTIFIER'), 'observations/o1')));
    await assertSucceeds(deleteDoc(doc(asUser('alice'), 'observations/o2')));
    await assertSucceeds(deleteDoc(doc(await asRole('carol', 'CURATOR'), 'observations/o3')));
  });
});

describe('observations: science fields', () => {
  it('accepts coordinate uncertainty, GBIF taxonomy and microscopy', async () => {
    await assertSucceeds(
      setDoc(
        doc(asUser('alice'), 'observations/o1'),
        record('alice', {
          coordinateUncertaintyInMeters: 12,
          taxonomy: { taxonKey: 2524566, family: 'Amanitaceae', matchType: 'EXACT' },
          sporeMeasurements: '9 x 7, 10 x 7.5',
          sporePrintColor: 'white',
          melzers: 'INAMYLOID',
          clampConnections: 'ABSENT',
        }),
      ),
    );
  });

  it('rejects a negative uncertainty and a non-map taxonomy', async () => {
    await assertFails(
      setDoc(doc(asUser('alice'), 'observations/o1'), record('alice', { coordinateUncertaintyInMeters: -5 })),
    );
    await assertFails(setDoc(doc(asUser('alice'), 'observations/o2'), record('alice', { taxonomy: 'Amanitaceae' })));
  });

  it('does not let the owner set the consensus taxon', async () => {
    await seed('o1', 'alice');
    await assertFails(updateDoc(doc(asUser('alice'), 'observations/o1'), { consensusTaxon: 'Amanita muscaria' }));
  });
});

describe('observations: sampling design', () => {
  const linked = {
    surveyId: 'survey-1',
    samplingUnitId: 'Q3',
    samplingUnitLabel: 'Q3',
    organismQuantity: 4,
    organismQuantityType: 'sporocarps',
    survey: {
      id: 'survey-1',
      name: 'Plot A, autumn',
      method: 'quadrat',
      protocol: 'Quadrats, 5 × 5 m (n = 10), random placement in a 50 × 50 m plot',
      sampleSizeValue: 250,
      sampleSizeUnit: 'square metre',
      effort: '2 observers; 120 min; 4 person-hours',
      startedAt: '2026-10-04T09:00:00.000Z',
      endedAt: null,
    },
  };

  it('accepts a record linked to a survey and sampling unit, with a count', async () => {
    await assertSucceeds(setDoc(doc(asUser('alice'), 'observations/o1'), record('alice', linked)));
    await assertSucceeds(
      setDoc(
        doc(asUser('alice'), 'observations/o2'),
        record('alice', { ...linked, organismQuantity: null, organismQuantityType: 'presence' }),
      ),
    );
  });

  it('rejects bad counts, unknown count types and unexpected survey fields', async () => {
    const at = (id, overrides) =>
      assertFails(setDoc(doc(asUser('alice'), `observations/${id}`), record('alice', { ...linked, ...overrides })));
    await at('o1', { organismQuantity: -1 });
    await at('o2', { organismQuantity: 2.5 });
    await at('o3', { organismQuantityType: 'individuals' });
    await at('o4', { survey: { ...linked.survey, secret: 'x' } });
    await at('o5', { survey: 'quadrat' });
  });
});

describe('observations/{id}/identifications/{uid}', () => {
  const ident = (uid, role = 'COLLECTOR', overrides = {}) => ({
    userId: uid,
    userName: uid,
    role,
    taxon: 'Amanita muscaria',
    createdAt: serverTimestamp(),
    ...overrides,
  });

  it('lets any signed-in user add their own identification', async () => {
    await seed('o1', 'alice');
    await assertSucceeds(setDoc(doc(asUser('bob'), 'observations/o1/identifications/bob'), ident('bob')));
    await assertSucceeds(
      setDoc(
        doc(await asRole('ida', 'IDENTIFIER'), 'observations/o1/identifications/ida'),
        ident('ida', 'IDENTIFIER', { comment: 'Spores inamyloid' }),
      ),
    );
  });

  it('blocks claiming a role the profile does not have', async () => {
    await seed('o1', 'alice');
    await assertFails(setDoc(doc(asUser('bob'), 'observations/o1/identifications/bob'), ident('bob', 'IDENTIFIER')));
  });

  it("blocks writing someone else's identification", async () => {
    await seed('o1', 'alice');
    await assertFails(setDoc(doc(asUser('mallory'), 'observations/o1/identifications/bob'), ident('bob')));
    await assertFails(setDoc(doc(asUser('mallory'), 'observations/o1/identifications/mallory'), ident('bob')));
  });

  it('requires the observation to exist and a non-empty taxon', async () => {
    await assertFails(setDoc(doc(asUser('bob'), 'observations/missing/identifications/bob'), ident('bob')));
    await seed('o1', 'alice');
    await assertFails(
      setDoc(doc(asUser('bob'), 'observations/o1/identifications/bob'), ident('bob', 'COLLECTOR', { taxon: '' })),
    );
    await assertFails(
      setDoc(doc(asUser('bob'), 'observations/o1/identifications/bob'), ident('bob', 'COLLECTOR', { verified: true })),
    );
  });

  it('can be read by signed-in users, including as a collection group', async () => {
    await seed('o1', 'alice');
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'observations/o1/identifications/bob'), {
        ...ident('bob'),
        createdAt: Timestamp.now(),
      }),
    );
    await assertSucceeds(getDoc(doc(asUser('carol'), 'observations/o1/identifications/bob')));
    await assertSucceeds(getDocs(collectionGroup(asUser('carol'), 'identifications')));
    await assertFails(getDocs(collectionGroup(env.unauthenticatedContext().firestore(), 'identifications')));
  });

  it('lets people withdraw only their own identification', async () => {
    await seed('o1', 'alice');
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'observations/o1/identifications/bob'), {
        ...ident('bob'),
        createdAt: Timestamp.now(),
      }),
    );
    await assertFails(deleteDoc(doc(asUser('mallory'), 'observations/o1/identifications/bob')));
    await assertSucceeds(deleteDoc(doc(asUser('bob'), 'observations/o1/identifications/bob')));
  });
});

describe('other collections', () => {
  it('are closed by default', async () => {
    await assertFails(setDoc(doc(asUser('alice'), 'secrets/x'), { a: 1 }));
    await assertFails(getDoc(doc(await asRole('alice', 'ADMIN'), 'secrets/x')));
  });
});

describe('admin controls', () => {
  /** An admin's change to users/{target}, written in one batch with its audit entry. */
  const adminChange = (db, adminUid, target, change, logOverrides = {}) => {
    const logRef = doc(collection(db, 'adminLog'));
    const batch = writeBatch(db);
    batch.set(logRef, {
      action: change.suspended === undefined ? 'role' : change.suspended ? 'suspend' : 'unsuspend',
      actorUid: adminUid,
      actorName: adminUid,
      targetUid: target,
      targetName: target,
      before: 'COLLECTOR',
      after: change.role ?? 'COLLECTOR',
      at: serverTimestamp(),
      ...logOverrides,
    });
    batch.update(doc(db, `users/${target}`), {
      ...change,
      adminUpdatedAt: serverTimestamp(),
      lastAdminLog: logRef.id,
    });
    return batch.commit();
  };

  const seedProfile = (uid, role = 'COLLECTOR', extra = {}) =>
    env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), `users/${uid}`), { ...profile(uid, role), ...extra }),
    );

  it('lets an admin change a role when the change is logged in the same write', async () => {
    await seedProfile('bob');
    const admin = await asRole('ada', 'ADMIN');
    await assertSucceeds(adminChange(admin, 'ada', 'bob', { role: 'IDENTIFIER' }));
  });

  it('refuses an admin change without its audit entry, or with a mismatched one', async () => {
    await seedProfile('bob');
    const admin = await asRole('ada', 'ADMIN');
    await assertFails(
      updateDoc(doc(admin, 'users/bob'), { role: 'CURATOR', adminUpdatedAt: serverTimestamp(), lastAdminLog: 'x' }),
    );
    await assertFails(adminChange(admin, 'ada', 'bob', { role: 'CURATOR' }, { targetUid: 'someone-else' }));
    await assertFails(adminChange(admin, 'ada', 'bob', { role: 'CURATOR' }, { actorUid: 'someone-else' }));
    await assertFails(adminChange(admin, 'ada', 'bob', { role: 'SUPERUSER' }));
    await assertFails(adminChange(admin, 'ada', 'bob', { displayName: 'renamed' }));
  });

  it("doesn't let an admin change their own role or suspend themselves", async () => {
    const admin = await asRole('ada', 'ADMIN');
    await assertFails(adminChange(admin, 'ada', 'ada', { role: 'COLLECTOR' }));
    await assertFails(adminChange(admin, 'ada', 'ada', { suspended: true }));
  });

  it("doesn't let curators or collectors change roles", async () => {
    await seedProfile('bob');
    await assertFails(adminChange(await asRole('carol', 'CURATOR'), 'carol', 'bob', { role: 'IDENTIFIER' }));
    await assertFails(adminChange(asUser('mallory'), 'mallory', 'bob', { role: 'ADMIN' }));
  });

  it('keeps the audit log admin-only and append-only', async () => {
    await seedProfile('bob');
    const admin = await asRole('ada', 'ADMIN');
    await adminChange(admin, 'ada', 'bob', { role: 'IDENTIFIER' });
    const entries = await getDocs(collection(admin, 'adminLog'));
    const entry = entries.docs[0].ref.path;
    await assertSucceeds(getDocs(collection(admin, 'adminLog')));
    await assertFails(getDocs(collection(await asRole('carol', 'CURATOR'), 'adminLog')));
    await assertFails(updateDoc(doc(admin, entry), { reason: 'edited later' }));
    await assertFails(deleteDoc(doc(admin, entry)));
  });

  it('lets curators list users, but not collectors', async () => {
    await seedProfile('bob');
    await assertSucceeds(getDocs(collection(await asRole('carol', 'CURATOR'), 'users')));
    await assertFails(getDocs(collection(asUser('bob'), 'users')));
  });

  it('stops a suspended user adding or changing records, but they can still read', async () => {
    await seed('o1', 'sam');
    const sam = await asRole('sam', 'COLLECTOR', { suspended: true });
    await assertFails(setDoc(doc(sam, 'observations/o2'), record('sam')));
    await assertFails(updateDoc(doc(sam, 'observations/o1'), { locality: 'Changed' }));
    await assertFails(
      setDoc(doc(sam, 'observations/o1/identifications/sam'), {
        userId: 'sam',
        userName: 'sam',
        role: 'COLLECTOR',
        taxon: 'Amanita muscaria',
        createdAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(getDoc(doc(sam, 'observations/o1')));
  });

  it("doesn't let a suspended user lift their own suspension", async () => {
    const sam = await asRole('sam', 'COLLECTOR', { suspended: true });
    await assertFails(updateDoc(doc(sam, 'users/sam'), { suspended: false }));
  });

  it('takes powers away from a suspended admin or curator', async () => {
    await seedProfile('bob');
    await seed('o1', 'alice');
    const admin = await asRole('ada', 'ADMIN', { suspended: true });
    await assertFails(adminChange(admin, 'ada', 'bob', { role: 'IDENTIFIER' }));
    await assertFails(deleteDoc(doc(await asRole('carol', 'CURATOR', { suspended: true }), 'observations/o1')));
  });

  it('lets an admin suspend and reinstate a user, with a reason', async () => {
    await seedProfile('bob');
    const admin = await asRole('ada', 'ADMIN');
    await assertSucceeds(
      adminChange(
        admin,
        'ada',
        'bob',
        { suspended: true, suspendedReason: 'Spam records' },
        { reason: 'Spam records' },
      ),
    );
    await assertSucceeds(adminChange(admin, 'ada', 'bob', { suspended: false, suspendedReason: null }));
  });
});

describe('owner (bootstrap) admin', () => {
  const OWNER = 'khumbemothumtsoe@gmail.com';
  const asToken = (uid, token) => env.authenticatedContext(uid, token).firestore();
  const seedProfile = (uid, role = 'COLLECTOR', extra = {}) =>
    env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), `users/${uid}`), { ...profile(uid, role), ...extra }),
    );

  const promoteSelf = (db, uid) => {
    const logRef = doc(collection(db, 'adminLog'));
    const batch = writeBatch(db);
    batch.set(logRef, {
      action: 'role',
      actorUid: uid,
      actorName: uid,
      targetUid: uid,
      targetName: uid,
      before: 'COLLECTOR',
      after: 'ADMIN',
      reason: 'Owner account',
      at: serverTimestamp(),
    });
    batch.update(doc(db, `users/${uid}`), {
      role: 'ADMIN',
      adminUpdatedAt: serverTimestamp(),
      lastAdminLog: logRef.id,
    });
    return batch.commit();
  };

  it("gives the owner's verified Google email admin powers, even with a collector profile", async () => {
    await seedProfile('owner');
    await seedProfile('bob');
    const owner = asToken('owner', { email: OWNER, email_verified: true });
    await assertSucceeds(getDocs(collection(owner, 'adminLog')));
    await assertSucceeds(promoteSelf(owner, 'owner'));
  });

  it('matches the email regardless of letter case', async () => {
    await seedProfile('owner');
    const owner = asToken('owner', { email: 'KhumbemoThumtsoe@Gmail.com', email_verified: true });
    await assertSucceeds(getDocs(collection(owner, 'adminLog')));
  });

  it('refuses an unverified email, a different email, and anyone promoting themselves', async () => {
    await seedProfile('fake');
    await seedProfile('other');
    const fake = asToken('fake', { email: OWNER, email_verified: false });
    await assertFails(getDocs(collection(fake, 'adminLog')));
    await assertFails(promoteSelf(fake, 'fake'));
    const other = asToken('other', { email: 'someone@example.org', email_verified: true });
    await assertFails(promoteSelf(other, 'other'));
  });

  it('keeps the owner an admin even if another admin suspends or demotes their profile', async () => {
    await seedProfile('owner', 'COLLECTOR', { suspended: true });
    await seed('o1', 'alice');
    const owner = asToken('owner', { email: OWNER, email_verified: true });
    await assertSucceeds(deleteDoc(doc(owner, 'observations/o1')));
  });
});
