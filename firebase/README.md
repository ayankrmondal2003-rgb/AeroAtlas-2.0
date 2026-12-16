# AeroAtlas 2.0 cloud workspace on Firebase (default backend)

Firebase Authentication + Cloud Firestore on the free **Spark** plan. Spark projects are not
paused when idle. Without these steps the app runs in guest mode (plans saved in the browser only).

## 1. Create the project (once)
1. https://console.firebase.google.com → **Add project** (Google Analytics not needed).
2. **Build → Authentication → Get started → Sign-in method → Email/Password → Enable.**
3. **Build → Firestore Database → Create database** → *production mode* → pick a region close to
   your users (e.g. `asia-south1`, Mumbai). The region cannot be changed later.
4. **Project settings (⚙) → General → Your apps → Web (`</>`)** → register an app. Copy
   `apiKey`, `authDomain`, `projectId`, `appId`.

## 2. Deploy the security rules and index
```
npx firebase login
npx firebase use --add          # pick the project, alias "default"
npm run firebase:deploy-rules
```

## 3. Demo users and workspace
1. **Authentication → Users → Add user**: create test accounts (instructor, student, optional viewer). Copy each **User UID**.
2. **Project settings → Service accounts → Generate new private key.** Save the JSON **outside this
   repository** (it is an admin key; never commit or upload it).
3. Seed:
   ```
   $env:GOOGLE_APPLICATION_CREDENTIALS = "C:\keys\aeroatlas-admin.json"
   npm run firebase:seed -- --project <project-id> --instructor <UID> --student <UID> --viewer <UID>
   ```
   This creates one workspace, the memberships, the saved-mission counter and a demo
   Institutional subscription (no payment collected). Plans can only be changed this way.

## 4. Point the app at it
Create `.env.local` (ignored by git):
```
VITE_BACKEND=firebase
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=<project-id>.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=<project-id>
VITE_FIREBASE_APP_ID=...
```
These web values are public by design (security comes from the rules). Add the same variables in
Render → Environment for the deployed site, then redeploy. Also add your Render domain under
**Authentication → Settings → Authorized domains**.

## Local development without a real project
```
npm run emulators        # needs Java 21+ (Android Studio's bundled JDK works: set JAVA_HOME to ...\Android Studio\jbr)
npm run dev:emulator     # uses .env.emulator (demo project, no real data)
npm run test:firebase    # security-rules tests against the emulator
```
Create emulator users with the Admin SDK (`FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099`) and seed with
`FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm run firebase:seed -- --project demo-aeroatlas ...`.

## What the rules enforce (tested in `scripts/test-firestore-rules.mjs`)
- Only members read a workspace, its members, missions and subscription; a guessed id elsewhere is denied.
- viewer: read only · member: create, edit/archive own · instructor/owner: edit/archive all.
- Only owners manage membership, never their own row (no self-promotion).
- No browser writes to `workspaces` or `subscriptions`.
- `createdBy`/`createdAt` immutable; `revision` must increase by exactly 1 (stale saves get a conflict).
- Plan quota: each new mission must increment `meta/usage` in the same batch, capped by the plan
  (Explorer 3, Pro 100, Institutional 2000). The counter counts missions **created**; archiving
  does not give quota back. Missions are archived, never deleted.

## Free-tier limits (check the current Firebase pricing page)
Spark includes a daily Firestore read/write allowance and 1 GiB storage: ample for a pilot. If
you exceed it, requests fail until the daily reset; the app falls back to local saves.
