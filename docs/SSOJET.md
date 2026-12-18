# Sign-in with SSOJet

Aero Atlas can use [SSOJet](https://ssojet.com/docs/en) for sign-in, sign-up, single sign-on (SSO), user identity management and access control. It is an option next to Firebase and Supabase: a build uses SSOJet only when `VITE_BACKEND=ssojet`. The live Firebase setup is not changed.

## How it works

| Need | How Aero Atlas does it |
|---|---|
| Login and sign-up | SSOJet's hosted page. **SIGN IN** in the top bar, or Mission Ops → WORKSPACE |
| Single sign-on | Each school is an SSOJet **organization (tenant)**. A school email (`login_hint`) sends the user to that school's own identity provider |
| Identity management | Members and roles live in SSOJet. Owners and instructors see the member list; owners invite people by email with a role |
| Access control | The server checks the role on every request: viewers read, members edit their own missions, instructors edit all and see members, owners invite |
| Sessions | An encrypted, `httpOnly` cookie set by `@ssojet/hono`. The browser never sees a token |

Exploring, Story Mode chapter 1 and planning without saving stay free and need no account.

```
browser ──/auth/login──▶ Pages Function ──▶ SSOJet hosted login (or the school's IdP)
        ◀─/auth/callback── (session cookie)
        ──/api/me, /api/ws/:ws/missions──▶ Pages Function ── role check ──▶ Workers KV (AA_MISSIONS)
                                                         └──▶ SSOJet Management API (roles, members, invites)
```

Code: `server/app.js` (server), `functions/auth` and `functions/api` (Cloudflare entry points), `src/lib/ssojetBackend.js` (browser), `scripts/test-ssojet-server.mjs` (tests).

### Roles

SSOJet role names map to Aero Atlas roles. An unknown name gives nothing, and a member with no known role is a viewer.

| SSOJet role | Aero Atlas role | Can |
|---|---|---|
| `owner`, `admin` | owner | everything, invite people |
| `instructor`, `teacher` | instructor | edit and archive any mission, see members |
| `member`, `student` | member | save missions, edit and archive their own |
| `viewer`, `guest` | viewer | read only |

### Plans

A school's plan comes from its tenant metadata `plan` (`explorer`, `pro` or `institutional`), else from `AA_TENANT_PLAN`, else Explorer. The saved-mission quota is enforced on the server.

## Set up SSOJet (dashboard, done by you)

1. Sign up at https://portal.ssojet.com and create a project.
2. **Applications → create a web application.** Copy the domain, client ID and client secret.
3. Allowed callback URLs: `http://localhost:5173/auth/callback` and `https://aero-atlas.pages.dev/auth/callback`.
4. **Roles:** create `owner`, `instructor` (or `teacher`), `member` (or `student`) and `viewer`.
5. **Tenants (organizations):** create a demo school, for example "Demo School", with your email domain. Add yourself as owner and a test user or two as instructor and member. To try SSO, add an enterprise connection (Tenants → Connections → Enterprise) to the school's Google or Microsoft account.
6. Optional, recommended: create a **machine-to-machine application** for the Management API. Its ID and secret go in `SSOJET_MGMT_CLIENT_ID` and `SSOJET_MGMT_CLIENT_SECRET`.

## Run it locally

```powershell
copy .dev.vars.example .dev.vars    # then fill in .dev.vars (it is git-ignored)
npm run build                       # wrangler serves the Functions next to dist/
npm run functions:dev               # SSOJet server on http://localhost:8788, local KV store
npm run dev:ssojet                  # in a second terminal: the app on http://localhost:5173
```

Open http://localhost:5173 and click **SIGN IN**. Vite forwards `/auth` and `/api` to the server on port 8788.

## Put it online

The `functions/` folder deploys with the site. Static files are served without it, and `/auth` and `/api` answer 503 until SSOJet is configured, so the live Firebase site keeps working.

1. Create a KV namespace (Cloudflare → Storage & Databases → KV), then bind it to the Pages project as `AA_MISSIONS` (Settings → Bindings).
2. Add the variables from `.dev.vars.example` under Settings → Variables and Secrets, with `APP_BASE_URL=https://aero-atlas.pages.dev`. Encrypt the secrets.
3. To make the live site sign in with SSOJet instead of Firebase, set `VITE_BACKEND=ssojet` as a build variable. To show it only in a preview, set it for Preview deployments only.

## Limits

- **Logout** clears the Aero Atlas session. SSOJet does not yet offer single logout, so the identity provider's session stays.
- **Storage:** Workers KV has no transactions, so two saves in the same second can both pass the revision check. Fine for a classroom demo; D1 would make it strict.
- **Without the Management API**, roles come from the sign-in token, so a role change shows up at the next sign-in, and member management is off.
