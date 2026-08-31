# Verification guide

The automated suite is the fast regression gate. The live matrix proves the real Clerk application, Pages environment, and R2 binding agree with the code.

## Clean automated verification

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
```

Expected result:

- TypeScript reports no errors.
- All tests pass.
- Wrangler builds the Pages Functions bundle.
- A local Wrangler instance proves the collection and item URLs reach distinct compiled routes.
- No real credentials are required by the tests.

The tests assert:

- Bearer and `__session` token extraction, including malformed-header precedence.
- Exact authorized-party origin parsing and exact `org:*` role mapping.
- Anonymous and invalid sessions receive `401`.
- Authenticated sessions with a missing or unknown role receive `403`.
- `/api/me` detects `org:admin` and exposes only bounded capabilities.
- Homeowner listings use `users/{verified userId}/homeowner/`.
- Board listings use `organizations/{verified orgId}/board/`.
- A Homeowner cannot probe existing or missing Board documents; both are denied before R2.
- Board cannot access Admin documents.
- A path cannot inject another organization ID.
- Only Admin can upload, with enforced filename, type, and size rules.
- Provider exceptions are converted into sanitized `500` responses.
- The compiled Pages router sends `/api/documents` to the collection handler and `/api/documents/{scope}/{name}` to the item handler.

## Live deployment matrix

Use separate test users with the exact Clerk organization roles below. Seed non-sensitive fixtures in each scope.

| Session | Request | Expected |
| --- | --- | --- |
| Anonymous | `GET /api/me` | `401` |
| Homeowner | `GET /api/me` | `200`, role `homeowner` |
| Homeowner | list/read own Homeowner object | `200` |
| Homeowner | list/read Board or Admin | `403`; no object-specific difference |
| Homeowner | upload any scope | `403` |
| Board | `GET /api/me` | `200`, role `board` |
| Board | list/read Board object in active organization | `200` |
| Board | list/read another organization's Board object | not addressable by the API |
| Board | list/read Admin or upload | `403` |
| Admin | `GET /api/me` | `200`, role `admin` |
| Admin | list/read/upload Board and Admin in active organization | `200`/`201` |
| Unknown role | any protected route | `403` |

## R2 binding checks

1. Deploy once without `DOCUMENTS` in a disposable Preview environment and confirm protected storage requests fail with a generic `500`, never provider details.
2. Add the R2 binding with variable name exactly `DOCUMENTS`.
3. Upload a small PDF as Admin and confirm the object key begins with the verified active organization prefix.
4. Read it as Admin, then retry as Board and Homeowner according to the matrix.
5. Confirm a different organization's Board session constructs a different prefix.

Do not run the missing-binding check against a production environment.

## Origin checks

Set `CLERK_AUTHORIZED_PARTIES` to exact app origins. Verify a token minted with an allowed `azp` succeeds and a token with a different authorized party is rejected. Do not put Clerk issuer URLs in this setting.

## Evidence to retain

- CI run URL and commit SHA.
- Pages deployment ID.
- Redacted response status/body for each matrix row.
- Redacted R2 object keys showing only the expected namespace shape.
- Confirmation that no secret or full session token appears in logs or screenshots.
