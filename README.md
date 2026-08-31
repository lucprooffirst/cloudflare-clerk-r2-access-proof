# Cloudflare Clerk + R2 access proof

A deliberately small Cloudflare Pages Functions reference for repairing a common failure mode: Clerk appears to work in the browser, but `/api/me` returns `401`, role checks are inconsistent, and an R2-backed document route trusts client-supplied paths.

This proof keeps the trust boundary visible. Clerk authenticates the request; a closed policy maps exactly three organization roles; and the server derives every R2 key from verified `userId` or `orgId` claims. The client never chooses a tenant identifier.

## What it demonstrates

- `createClerkClient(...).authenticateRequest()` from `@clerk/backend`, with a PEM `jwtKey` for networkless session verification.
- Exact application origins in `authorizedParties` to validate the token's authorized party. These are app origins such as `https://app.example.com`, not Clerk issuer URLs.
- Both same-origin Clerk `__session` cookies and `Authorization: Bearer` tokens. A present but malformed Authorization header is rejected instead of silently falling back to a cookie.
- Exact Clerk organization-role mapping: `org:homeowner`, `org:board`, and `org:admin`. Every other role is denied.
- Tenant-isolated R2 prefixes constructed from signed Clerk identity claims.
- Bounded filenames, file sizes, and media types; download-safe response headers; and generic external errors.
- A deterministic regression suite covering anonymous, Homeowner, Board, and Admin access.

This is a security-focused proof, not a replica of a client application. It contains no production IDs, keys, buckets, copied UI, or customer data.

## Security review sample

[SECURITY-REVIEW-SAMPLE.md](./SECURITY-REVIEW-SAMPLE.md) shows how the same trust boundary would be documented in an authorized assessment: scope and stop conditions, severity rationale, reproducible evidence, verified controls, open production gaps, and a separate Chrome-extension review plan. It is explicitly an audit of this owned reference—not client history or a claim that this repository contains an extension.

## Authorization matrix

| Clerk organization role | Homeowner documents | Board documents | Admin documents |
| --- | --- | --- | --- |
| `org:homeowner` (Homeowner) | list/read own | denied | denied |
| `org:board` (Board) | denied | list/read active organization | denied |
| `org:admin` (Admin) | denied | list/read/upload active organization | list/read/upload active organization |

The policy is deny-by-default. A missing role, unknown role, missing organization for an organization-scoped operation, or unlisted role/scope/action combination returns `403` before R2 is called. In particular, a Homeowner receives the same response for an existing and a nonexistent Board object, removing an object-existence oracle.

## Storage layout

Only server code constructs these keys:

```text
users/{verified Clerk userId}/homeowner/{validated name}
organizations/{verified active orgId}/board/{validated name}
organizations/{verified active orgId}/admin/{validated name}
```

Routes expose a scope and a single filename—not a user ID, organization ID, prefix, or arbitrary key.

## API

All responses are `no-store`. No CORS policy is added because the intended Pages UI and Functions API are same-origin.

### `GET /api/me`

Authenticates the Clerk session, verifies the organization role, and returns only the identity fields and bounded capabilities the UI needs. It does not return the token or full claims.

### `GET /api/documents?scope=homeowner|board|admin`

Lists at most 100 objects under the caller's server-derived prefix. Raw R2 keys are never returned.

### `GET /api/documents/{scope}/{name}`

Checks policy before calling R2, then serves an authorized object as an attachment with `nosniff` and `private, no-store` headers.

### `PUT /api/documents/{scope}/{name}`

Admin-only for Board and Admin scopes. Uploads are limited to 5 MiB and the following types:

- PDF
- PNG or JPEG
- plain text or CSV

Names are one conservative ASCII segment; separators, percent escapes, leading punctuation, and `..` are rejected.

## Configuration

Install with Node 22.12+ and pnpm 11.19:

```sh
pnpm install --frozen-lockfile
pnpm verify
```

Create local `.dev.vars` values from `.env.example`. Never commit `.dev.vars` or real Clerk material.

Required Pages variables/secrets:

| Name | Purpose |
| --- | --- |
| `CLERK_PUBLISHABLE_KEY` | Initializes Clerk request authentication |
| `CLERK_SECRET_KEY` | Initializes the server-side Clerk client; store as a secret |
| `CLERK_JWT_KEY` | PEM public key used for networkless token verification; store as a secret |
| `CLERK_AUTHORIZED_PARTIES` | Comma-separated exact app origins |
| `CLERK_AUDIENCE` | Optional comma-separated token audiences |

Create an R2 bucket and bind it to the Pages project as `DOCUMENTS`. The repository intentionally does not contain a bucket ID. For local development, Wrangler can create a local R2 binding:

```sh
pnpm exec wrangler pages dev public --r2=DOCUMENTS
```

For a real Clerk session, use a same-origin page that sets Clerk's `__session` cookie or send a short-lived session token as a Bearer token.

## Deploy through Cloudflare Pages

1. Connect this GitHub repository to a Pages project.
2. Set the build output directory to `public`. No static-site build command is required.
3. Add the five Clerk values above for Preview and Production as appropriate.
4. Add the `DOCUMENTS` R2 binding for each environment.
5. Set `CLERK_AUTHORIZED_PARTIES` to the exact Preview/Production origins that should be accepted.
6. Deploy, then run the live matrix in [VERIFICATION.md](./VERIFICATION.md).

The `functions/` directory is at the repository root, as required by Pages Functions. `public/_routes.json` limits Functions invocations to `/api/*`. The collection route and the nested `[scope]/[name]` route are deliberately non-overlapping; the verification command boots Wrangler locally and confirms the compiled Pages router keeps them distinct.

## Security boundary and non-claims

This proof assumes an authorized backend process assigns Clerk organization roles correctly. It does not let a user select or edit their own role. It does not implement malware scanning, retention, audit-log shipping, object versioning, legal-record controls, or a Clerk sign-in UI. Those are production design decisions, not details to pretend away in a code sample.

The in-memory R2 test double is intentionally narrow and records exact prefixes and calls. It proves policy ordering, tenant-key construction, and response behavior. A local Wrangler smoke test additionally exercises the compiled Pages router. A deployed smoke test is still required to prove a particular Cloudflare account's R2 binding, Clerk keys, and origin configuration.

## Primary references

- [Clerk `authenticateRequest()`](https://clerk.com/docs/reference/backend/authenticate-request)
- [Cloudflare Pages Functions bindings](https://developers.cloudflare.com/pages/functions/bindings/)
- [Cloudflare Pages Functions routing](https://developers.cloudflare.com/pages/functions/routing/)
- [Cloudflare Pages local development](https://developers.cloudflare.com/pages/functions/local-development/)

## License

MIT
