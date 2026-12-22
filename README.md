# MycoHub

Field app for recording fungal collections with Darwin Core terms. Records are
saved on the device first (IndexedDB) and synced to Firebase when signed in.
Runs as a web app/PWA and as an Android app via Capacitor.

## Quick start

```bash
npm ci
cp .env.example .env      # fill in the Web app config (see "Firebase setup")
npm run dev
```

## Code

The app is plain JavaScript (ES modules + JSX) with React 18 and Vite. There is no TypeScript.
The data model is documented as JSDoc typedefs in `src/types/index.js`, so editors such as
VS Code still show field hints. Code style is set by `.prettierrc.json`
(`npx prettier --write .`).

## Design

The look is "field guide meets lab notebook". Design tokens live in `tailwind.config.js`.

- **Type:** Newsreader (serif) for headings and taxon names, which are set in italics as
  binomials conventionally are. IBM Plex Sans for the interface, and IBM Plex Mono for
  specimen-label captions, buttons and figures. The fonts are bundled, so the app looks
  the same offline.
- **Colour:** moss greens and lichen neutrals; the Tailwind `emerald` and `gray` scales are
  remapped to them. Text pairs are checked to WCAG AA. Red is kept for safety warnings and
  the fly agaric.
- **Imagery:** an original botanical plate of *Amanita muscaria* (`src/components/MushroomPlate.jsx`),
  labelled with its morphology. Settings → Background switches between the
  plate (Illustration), your own photo (My photo, stored on this device), or Plain.

## Screen sizes

One app adapts to the device. The breakpoints are defined once in `tailwind.config.js`
(`rail`, `wide`, `short`) and reused by `src/utils/layout.js`.

| Device | Layout |
|---|---|
| Phone, portrait | Top header and a floating bottom tab bar; swipe between tabs |
| Phone, landscape | Slim icon rail on the left and compact header, so the content keeps the screen height |
| Tablet (768 px and up) | Icon rail with labels; review, species and lab cards in two columns |
| Laptop / desktop (1024 px and up) | Full sidebar with page names, account and sync status; the field form, record page and dashboard use two columns |

The layout handles notches and system bars (safe-area insets), follows rotation without
reloading, and has no sideways scrolling at any size. `e2e/layout.spec.js` checks this on a
phone, a landscape phone, a tablet and a desktop.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Production build to `dist/` |
| `npm run build:standalone` | Single self-contained `dist-standalone/mycohub.html` |
| `npm run lint` | ESLint |
| `npm test` | Unit tests (Vitest) |
| `npm run test:rules` | Firestore and Storage security-rules tests against the emulators (needs Java 21) |
| `npm run test:sync` | The real sync engine against the Auth, Firestore and Storage emulators |
| `npm run test:functions` | The consensus Cloud Function in the Functions emulator |
| `npm run test:admin` | Admin controls end to end: real accounts and rules in the Auth and Firestore emulators |
| `npm run test:e2e` | End-to-end tests (Playwright) against the production build; run `npm run build` first |
| `npm run emulators` | Local Auth, Firestore and Storage emulators. Use with `VITE_USE_EMULATORS=true npm run dev` |
| `npm run deploy:rules` | Deploy `firestore.rules` and `storage.rules` to the Firebase project |
| `npm run deploy:functions` | Deploy the Cloud Functions (needs the Blaze plan) |
| `npm run set-role -- <uid-or-email> <ROLE>` | Give a user a role (see below) |
| `npm run android:sync` | Build and copy into the Android project |

CI (`.github/workflows/ci.yml`) runs lint, unit, rules, sync, Cloud Function and e2e tests on
every push and PR. It also builds a debug APK, which you can download from the run's
**Artifacts** section as `mycohub-debug-apk`.

## How sync works

Records are saved to IndexedDB first, so the app works with no signal. When you're signed in
and online, the sync engine (`src/utils/sync.js`) runs at start-up, when the device comes back
online, when the app is reopened, and every 5 minutes. Each pass:

1. Deletes server copies of records you deleted on the device.
2. Pushes new records, edits, identifications and flags. Failures retry with backoff
   (15 s, 30 s, 1 min … up to 30 min). If the server refuses a change (security rules),
   it isn't retried, and the record shows why.
3. Pulls the latest 300 records and their identifications. Local edits that haven't been
   pushed yet always win over the server copy.

Records made in an offline session move to your account the first time you sign in.
Photos are resized to at most 2048 px before they're stored.

## Identification and verification

Each person has one vote: their latest identification. The observer's original name counts
as their vote. This is modelled on iNaturalist's community taxon:

- **Community grade:** at least 2 votes, with more than ⅔ agreeing on one name.
- **Research grade:** community grade, plus an agreeing Identifier (or Curator/Admin), plus a
  date and coordinates.
- **Flagged:** set by an Identifier and never computed. It stays until someone removes it.

Names are compared exactly, ignoring case and spacing. Unlike iNaturalist, a genus-level
identification doesn't count as agreeing with a species in that genus.

The rule lives in `functions/consensus.js`, which both the app and the Cloud Function use:

- `onIdentificationWrite` recomputes the server status whenever an identification changes.
- Clients can't write `status` or `consensusTaxon` themselves.
- Until the function is deployed, the app works out the same status locally.

## Science features

- **Coordinate uncertainty** (`coordinateUncertaintyInMeters`) is filled from GPS accuracy.
  Android reports a 68% radius, so the app scales it to 95% (× 1.62) to match browsers.
- **GBIF name check** matches the name against the GBIF Backbone Taxonomy (kingdom Fungi).
  It resolves synonyms to the accepted name, suggests corrections for misspellings, and
  stores the classification and `taxonKey`.
- **Microscopy:** enter spore length × width pairs. The app reports the range, mean,
  Q = length/width per spore, Qm (the mean of the per-spore Q values) and n.
- **Research Lab** shows per-site richness S, Shannon H′, Pielou J′, Chao1 (bias-corrected),
  sampling completeness (S/Chao1), a rarefaction curve (Hurlbert 1971) and monthly phenology.
- The **Darwin Core CSV** includes taxonID, higher classification, coordinate uncertainty and
  a spore summary in `occurrenceRemarks`.

## Surveys and sampling design

A **survey** records how you searched, so richness and density can be compared fairly
between sites and visits. Choose one of seven designs, following the field methods for
macrofungi in Mueller, Bills & Foster (eds.) 2004, *Biodiversity of Fungi: Inventory and
Monitoring Methods* (Elsevier):

| Method | Sampling unit | Standardised by |
|---|---|---|
| Opportunistic search | none | (not comparable; for species lists) |
| Timed search | none | person-hours (built-in timer with pause) |
| Quadrats | quadrat (random, grid or chosen placement, drawn to scale) | area; species at a common number of quadrats |
| Belt transect | segment | area; species at a common number of segments |
| Circular plots | plot | area; species at a common number of plots |
| Woody debris survey | log (decay class 1–5, length, diameter) | number of logs |
| Soil cores (DNA) | core (labelled sample codes) | soil volume |

Records made in a survey link to their sampling unit and can carry a fruit-body count
(`organismQuantity`) or presence only. Each survey page shows the effort, a species
accumulation curve over sampling units, frequency of occurrence, a draft Methods paragraph,
and exports a Darwin Core **event table** (the survey plus one event per completed unit)
and **occurrence table** linked by `eventID`, the layout GBIF uses for sampling-event
datasets. Research Lab compares surveys only within one method.

Surveys live on the device; every linked record carries a snapshot of its survey's design
(`samplingProtocol`, sample size, effort), so synced records keep their methodology.

## Security model

- **Roles** (`COLLECTOR` < `IDENTIFIER` < `CURATOR` < `ADMIN`) live on each user's profile,
  `users/{uid}.role`, and the security rules read them from there. A user can create their
  profile only as `COLLECTOR` and can never change their own role. Only an `ADMIN` can change
  someone else's role, and never their own, so an admin can't lock themselves out.
- **Suspension**: an admin can suspend an account. A suspended user can still read, but can't
  add or change records or identifications, and a suspended identifier, curator or admin loses
  those powers until reinstated.
- **Audit log** (`adminLog`): every role change or suspension must be written in the same
  batch as an `adminLog` entry naming the admin and the person, or the rules refuse it.
  Only admins can read the log, and nobody can edit or delete entries.
- **Observations**: any signed-in user can read them. Users can only create their own,
  always as `UNVERIFIED`, and fields are validated (allow-listed keys, coordinate ranges,
  server timestamps). Owners can edit the content but not the status. Identifiers can change
  only the status. Owners or curators can delete.
- **Photos**: stored at `observations/{uid}/{recordId}/…`. Only the owner can write there,
  images only, under 10 MB.
- Everything else is denied. `tests/rules/` covers each rule.

## Admin controls

Curators and admins see **Admin** in the side navigation (on phones: Settings → Admin
controls). It needs a signed-in account and a connection.

| Section | Curator | Admin |
|---|---|---|
| Overview: people by role, suspended accounts, records, flagged and research-grade counts | ✓ | ✓ |
| People: everyone's profile and role, searchable | view | change roles, suspend, reinstate |
| Moderation: flagged records; clear the flag or delete the record | ✓ | ✓ |
| Audit log: every role change and suspension | | ✓ |

Every change is confirmed first, applies at once on the other person's device (the app
listens to their profile), and is recorded in the audit log.

### The owner is the first admin

The owner's Google account (`BOOTSTRAP_ADMINS` in `src/config/admins.js`, mirrored in
`bootstrapAdmin()` in `firestore.rules`) is an admin as soon as it signs in, with no setup
step. The email must be verified, which Google accounts always are, and the role is
recorded on the profile with an audit entry. The owner can't be locked out: the rules treat
that verified email as an admin even if another admin edits their profile.

To make other admins, use the Admin page. `scripts/set-role.mjs` still works from the
command line with a service-account key:

```bash
GOOGLE_APPLICATION_CREDENTIALS=service-account.json npm run set-role -- someone@example.org ADMIN
```

## Web app on GitHub Pages

Every push to `main` publishes the web app to **https://khumbemo.github.io/MycoHub/**
(`.github/workflows/pages.yml`). One-time setup:

1. GitHub → repository **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Firebase console → **Authentication → Settings → Authorized domains → Add domain**:
   `khumbemo.github.io`. Without it, Google sign-in there is refused.


## Firebase setup (one-time, in the console)

1. **Register a Web app** (Project settings → Your apps → Add app → Web). Put its config in
   `.env`. The built-in fallback uses the Android app ID, which is wrong for web builds.
2. **Authentication → Sign-in method**: enable Google, and Anonymous if you want guest
   sign-in. Under **Settings → Authorized domains**, add every domain the web app is
   served from.
3. **Deploy the rules**, either from GitHub (see "Deploying security rules" below) or from
   your computer with `npx firebase login`, then `npm run deploy:rules`. Until you do this,
   the live project keeps whatever rules it has now.
4. **Android Google sign-in**: add your signing key's SHA-1 to the Android app in Project
   settings, then download the new `google-services.json` into `android/app/`.
   - Debug key: `keytool -list -v -alias androiddebugkey -keystore ~/.android/debug.keystore -storepass android`
   - The APK built by CI is signed with that runner's own throwaway debug key, so Google
     sign-in only works in it if you register that key too. For real use, set up a release
     keystore.

## Deploying security rules

The **Deploy security rules** workflow (`.github/workflows/deploy-rules.yml`) deploys the rules
on `main` to `mycohub-mutha`. It runs only when started by hand, and only after the rules tests
pass against the emulator.

One-time setup:

1. In Google Cloud console → **IAM & Admin → Service accounts** (project `mycohub-mutha`),
   create a service account, for example `rules-deployer`, with these roles:
   - **Firebase Rules Admin** (`roles/firebaserules.admin`): publish the rules.
   - **Service Usage Consumer** (`roles/serviceusage.serviceUsageConsumer`): lets the CLI
     check that the APIs are enabled.
   - **Cloud Storage for Firebase Viewer** (`roles/firebasestorage.viewer`): only needed to
     deploy the Storage rules (the CLI looks up the default bucket).

   These roles can change security rules but cannot read or write your data.
2. On that account, open **Keys → Add key → JSON** to download the key.
3. In GitHub → repository **Settings → Secrets and variables → Actions → New repository
   secret**, name it `FIREBASE_SERVICE_ACCOUNT` and paste in the whole JSON file. Then delete
   the downloaded file.

To deploy: open **Actions → Deploy security rules → Run workflow**, choose the branch `main`
and the target (Firestore, Storage or both), and run it. The run log shows which service
account and commit were used. To revoke access, delete the key on the service account.

## Android

Google sign-in on Android uses `@capacitor-firebase/authentication`. It signs in natively,
then passes the Google ID token to the Firebase JS SDK (`skipNativeAuth: true` in
`capacitor.config.json`), because pop-up sign-in doesn't work in the Android WebView.

```bash
npm run android:sync
cd android && ./gradlew assembleDebug   # needs JDK 17 and the Android SDK
```
