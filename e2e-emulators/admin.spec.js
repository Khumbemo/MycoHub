// Admin controls end to end: real accounts (Auth emulator), real security rules
// (Firestore emulator), two people at once. Run with `npm run test:admin`.
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const run = promisify(execFile);
const PROJECT = 'demo-mycohub';

let db;
let auth;
test.beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run with `npm run test:admin` (needs the emulators).');
  if (!getApps().length) initializeApp({ projectId: PROJECT });
  db = getFirestore();
  auth = getAuth();
});

/** Sign in as a guest in a fresh browser context; returns the page and the new account's uid. */
const newPerson = async (browser, name) => {
  const before = new Set((await auth.listUsers()).users.map((u) => u.uid));
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => {
    throw e;
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'Continue as Guest' }).click();
  await expect(page.getByRole('heading', { name: 'Field Overview' })).toBeVisible();
  let uid;
  await expect
    .poll(async () => {
      uid = (await auth.listUsers()).users.map((u) => u.uid).find((u) => !before.has(u));
      return uid && (await db.doc(`users/${uid}`).get()).exists;
    })
    .toBe(true);
  await db.doc(`users/${uid}`).update({ displayName: name });
  return { page, uid, context };
};

const profile = async (uid) => (await db.doc(`users/${uid}`).get()).data();

test('an admin manages roles, suspensions and flagged records, and every change is logged', async ({ browser }) => {
  const ada = await newPerson(browser, 'Ada Admin');
  const bob = await newPerson(browser, 'Bob Field');

  // Bootstrap: the first admin is made with the command-line script.
  await run('node', ['scripts/set-role.mjs', ada.uid, 'ADMIN'], {
    env: { ...process.env, FIREBASE_PROJECT_ID: PROJECT },
  });
  expect((await profile(ada.uid)).role).toBe('ADMIN');

  // Ada's app picks the role up live: the Admin link appears without signing out.
  const adminLink = ada.page.getByRole('link', { name: 'Admin', exact: true });
  await expect(adminLink).toBeVisible();
  // Bob, a collector, has no Admin link and is turned away from the page.
  await expect(bob.page.getByRole('link', { name: 'Admin', exact: true })).toHaveCount(0);
  await bob.page.goto('./#/admin');
  await expect(bob.page.getByText('Admin controls are for curators and admins.')).toBeVisible();

  // Overview
  await adminLink.click();
  await expect(ada.page.getByRole('heading', { name: 'Admin', exact: true })).toBeVisible();
  const people = ada.page.getByRole('region', { name: 'People' });
  await expect(people.locator('dt', { hasText: /^Accounts$/ }).locator('..')).toContainText('2');
  await expect(people.locator('dt', { hasText: /^Admins$/ }).locator('..')).toContainText('1');

  // People: Ada can't change her own role; she makes Bob an identifier.
  await ada.page.getByRole('tab', { name: 'People' }).click();
  const adaRow = ada.page.getByRole('listitem', { name: 'Ada Admin' });
  await expect(adaRow.getByRole('combobox')).toHaveCount(0);
  const bobRow = ada.page.getByRole('listitem', { name: 'Bob Field' });
  await bobRow.getByRole('combobox', { name: 'Role for Bob Field' }).selectOption('IDENTIFIER');
  await bobRow
    .getByRole('group', { name: 'Confirm role change for Bob Field' })
    .getByRole('button', { name: 'Confirm' })
    .click();
  await expect.poll(async () => (await profile(bob.uid)).role).toBe('IDENTIFIER');
  // ... and Bob's app shows it at once.
  await expect(bob.page.getByRole('link', { name: /Settings/ })).toContainText('identifier');

  // Suspend Bob with a reason: his app shows the suspension live.
  await bobRow.getByRole('button', { name: 'Suspend' }).click();
  await bobRow.getByLabel('Reason (recorded in the audit log)').fill('Test suspension');
  await bobRow.getByRole('group', { name: 'Suspend Bob Field' }).getByRole('button', { name: 'Suspend' }).click();
  await expect(bobRow.getByText('Suspended', { exact: true })).toBeVisible();
  await expect(bob.page.getByRole('alert').filter({ hasText: 'Your account is suspended' })).toContainText(
    'Reason: Test suspension',
  );
  expect(await profile(bob.uid)).toMatchObject({ suspended: true, suspendedReason: 'Test suspension' });

  // Reinstate
  await bobRow.getByRole('button', { name: 'Reinstate' }).click();
  await expect(bob.page.getByRole('alert').filter({ hasText: 'Your account is suspended' })).toHaveCount(0);
  expect((await profile(bob.uid)).suspended).toBe(false);

  // Moderation: a flagged record can be cleared.
  await db.doc('observations/flagged-1').set({
    id: 'flagged-1',
    userId: bob.uid,
    collectorName: 'Bob Field',
    collectionNumber: 'BF-9',
    timestamp: '2026-10-04T12:00:00.000Z',
    status: 'FLAGGED',
    scientificName: 'Amanita phalloides',
    createdAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
  });
  await ada.page.getByRole('tab', { name: 'Moderation' }).click();
  const flagged = ada.page.getByRole('listitem', { name: 'Amanita phalloides BF-9' });
  await flagged.getByRole('button', { name: 'Clear flag' }).click();
  await expect(flagged).toHaveCount(0);
  // The list updates before the server confirms the write, so wait for it.
  await expect.poll(async () => (await db.doc('observations/flagged-1').get()).get('status')).toBe('UNVERIFIED');

  // Audit log: the script's bootstrap and Ada's three changes, newest first.
  await ada.page.getByRole('tab', { name: 'Audit log' }).click();
  const rows = ada.page.getByRole('region', { name: 'Audit log' }).locator('tbody tr');
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0)).toContainText('Reinstated');
  await expect(rows.nth(1)).toContainText('Reason: Test suspension');
  await expect(rows.nth(2)).toContainText('COLLECTOR → IDENTIFIER');
  await expect(rows.nth(3)).toContainText('scripts/set-role.mjs');

  // Bob, now an identifier but not a curator, still can't open Admin.
  await bob.page.goto('./#/admin');
  await expect(bob.page.getByText('Admin controls are for curators and admins.')).toBeVisible();

  await ada.context.close();
  await bob.context.close();
});

test("the owner's Google account is an admin on first sign-in, with no setup step", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => {
    throw e;
  });
  await page.goto('./');
  // The Auth emulator's stand-in for Google's account chooser.
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('button', { name: 'Sign in with Google' }).click(),
  ]);
  await popup.getByRole('button', { name: /Add new account/i }).click();
  await popup.locator('#email-input').fill('khumbemothumtsoe@gmail.com');
  await popup.locator('#display-name-input').fill('Khumbemo');
  await popup.getByRole('button', { name: /Sign in with Google\.com/i }).click();

  await expect(page.getByRole('heading', { name: 'Field Overview' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Admin', exact: true })).toBeVisible();

  // The role is recorded on the profile, with an audit entry.
  const user = (await auth.listUsers()).users.find((u) => u.email === 'khumbemothumtsoe@gmail.com');
  await expect.poll(async () => (await profile(user.uid))?.role).toBe('ADMIN');
  await page.getByRole('link', { name: 'Admin', exact: true }).click();
  await page.getByRole('tab', { name: 'Audit log' }).click();
  await expect(page.getByRole('region', { name: 'Audit log' })).toContainText('Reason: Owner account');
  await context.close();
});
