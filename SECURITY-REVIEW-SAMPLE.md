# Authorized security review sample

This document shows the reporting style and test discipline I would use for an authorized review of a web application, backend API, and browser extension. It reviews an application I own: the public Cloudflare Pages Functions reference in this repository at commit `31c4a2d`.

It is not a client engagement, a certification, or a claim that this repository contains a Chrome extension. The extension section is an explicit test plan for a future authorized target; it is not presented as completed evidence.

## Executive summary

The review focused on the highest-risk boundary in this reference: a signed Clerk identity reaching tenant-scoped objects in R2. The tested routes enforce a closed role policy, construct tenant keys only from verified identity claims, authorize before querying storage, and reject unsafe upload inputs. The automated regression gate passes.

No cross-tenant read or write was reproduced in the tested code paths. Three production-verification gaps remain: the live Clerk/R2 matrix has not been executed for a real deployment, role provisioning is upstream of this reference, and production-grade audit-log shipping is intentionally absent.

## Authorization and scope

| Item | Included |
| --- | --- |
| Target | This owned public repository only |
| Commit reviewed | `31c4a2d335fc7b7e6f0d7ada25622a9048f76df4` |
| Components | Clerk request authentication, role policy, document routes, R2 key construction, upload validation, error handling |
| Data | Synthetic users, organizations, tokens, and object contents |
| Excluded | Real accounts, production infrastructure, social engineering, denial of service, persistence, malware, third-party systems |
| Stop condition | Any request leaving the local/owned test boundary |

For a client engagement, I would not begin active testing until the client confirms the staging hosts, source/build identifier, permitted test accounts, excluded systems, rate limits, emergency contact, testing window, data-handling rules, and written authorization.

## Methodology

1. Map trust boundaries, identities, roles, data stores, and externally controlled inputs.
2. Review authentication and authorization before testing happy paths.
3. Trace every caller-controlled value that can influence a tenant, object key, redirect, origin, or permission.
4. Exercise negative paths before storage or business logic is reached.
5. Record the request, expected result, observed result, impact, and reproducible evidence for every test.
6. Separate confirmed vulnerabilities, verified controls, and unverified production assumptions.
7. Retest fixes against the original proof of concept and the regression suite.

The local evidence combines TypeScript review, Vitest authorization/storage cases, and a Wrangler Pages-router smoke test. A real engagement would add manual proxy-assisted API testing, browser and extension inspection, dependency review, and environment-specific checks within the agreed rules of engagement.

## Severity rubric

| Severity | Working definition |
| --- | --- |
| Critical | Direct cross-tenant or administrative compromise with practical impact and little precondition |
| High | Unauthorized sensitive-data access, privilege escalation, or credential/token compromise |
| Medium | Meaningful security weakness requiring specific access, interaction, or environmental conditions |
| Low | Limited impact, hardening weakness, or information exposure that materially aids another attack |
| Informational | Verified control, design observation, or evidence gap without a confirmed exploit |

Severity is assigned from demonstrated impact and exploitability, not from the scanner or test tool that surfaced the issue.

## Results

### PF-001 — Pages route precedence ambiguity

**Status:** Remediated and retested  
**Severity:** Low

**Observation:** The earlier implementation used an optional catch-all item route beside the document collection route. That made the security assumption—collection and item requests always reach different intended handlers—dependent on framework route precedence without compiled-router evidence.

**Impact:** A wrong-handler route can invalidate method, path, and validation assumptions. No authorization bypass or cross-tenant access was demonstrated in this reference, so the issue is not inflated beyond Low.

**Remediation:** Commit `31c4a2d` replaces the catch-all with the explicit `[scope]/[name]` route and adds a smoke test against the compiled Pages router.

**Retest:** `pnpm test:routes` confirms `/api/documents` reaches the collection handler while `/api/documents/{scope}/{name}` reaches the item handler.

### AC-01 — Client-controlled tenant selection

**Status:** Control verified  
**Risk if absent:** High

**Threat:** A user changes a URL, query value, or object path to select another customer's organization.

**Test:** Attempt an organization change through the document path while authenticated to a different organization.

**Observed:** The public route accepts only a bounded scope and one filename. The server constructs the R2 prefix from the verified `organizationId`; an injected path is rejected before storage is queried.

**Evidence:**

- `src/policy.ts` constructs `organizations/{verified orgId}/{scope}/`.
- `test/documents.test.ts` includes `cannot read a different organization by injecting path segments` and asserts zero R2 reads.

**Production retest:** Repeat with two real staging organizations and retain redacted request/response evidence plus the resulting namespace shape.

### AC-02 — Object-existence oracle across roles

**Status:** Control verified  
**Risk if absent:** Medium

**Threat:** A lower-privileged user distinguishes existing protected objects from nonexistent ones through status, body, timing, or storage behavior.

**Test:** Request an existing and a missing Board object as a Homeowner.

**Observed:** Both requests return the same authorization denial, and neither reaches R2.

**Evidence:** `test/documents.test.ts` includes `gives homeowners the same denial whether a Board object exists or not`.

**Production retest:** Compare redacted status/body and coarse timing across repeated existing/missing requests without attempting denial-of-service testing.

### AC-03 — Authentication ambiguity

**Status:** Control verified  
**Risk if absent:** High

**Threat:** A malformed or attacker-controlled `Authorization` header is ignored and a different cookie identity is accepted.

**Test:** Supply malformed bearer authorization alongside a session cookie.

**Observed:** A present malformed header is rejected; the request does not silently fall back to the cookie.

**Evidence:** The authentication regression suite covers bearer/cookie extraction and malformed-header precedence.

**Production retest:** Exercise the same cases against the deployed staging origin and verify no credential or full token is logged.

### AC-04 — Unsafe document upload

**Status:** Control verified  
**Risk if absent:** High

**Threat:** A caller uploads active content, traverses a namespace, overwrites another tenant, or exhausts storage through unbounded payloads.

**Test:** Try separators, percent escapes, leading traversal markers, empty files, unsupported media types, and an oversized payload declaration.

**Observed:** Invalid paths/names are rejected, uploads are admin-only, accepted media types are allowlisted, and size is bounded before R2 writes.

**Evidence:** `test/documents.test.ts` contains the negative upload matrix and asserts zero writes for rejected cases.

**Production retest:** Confirm platform/body-stream behavior at the real edge and add malware scanning, quarantine, retention, and versioning if the product requires them.

### AC-05 — Backend failure disclosure

**Status:** Control verified  
**Risk if absent:** Medium

**Threat:** Provider exceptions reveal bucket names, tenant keys, credentials, or implementation details.

**Test:** Force the storage provider to throw a message containing synthetic secret material.

**Observed:** The external response is a generic `500`; provider details and object keys are absent.

**Evidence:** `test/documents.test.ts` includes `does not expose R2 provider details or object keys`.

## Open verification gaps

These are not presented as confirmed vulnerabilities.

| ID | Gap | Why it matters | Required evidence |
| --- | --- | --- | --- |
| GAP-01 | Real Clerk + Pages + R2 matrix is not yet executed | Unit and local router evidence cannot prove a particular cloud configuration | Run every row in `VERIFICATION.md` against an authorized disposable deployment |
| GAP-02 | Upstream role assignment is outside this reference | A secure route cannot compensate for an unauthorized administrator assigning roles | Review provisioning, role-change authorization, revocation, and admin audit history |
| GAP-03 | Production audit-log shipping is absent | Incident response needs durable actor, tenant, tool/action, result, and correlation records | Define a redacted event schema, protected sink, retention, alerts, and access review |

## Chrome extension review plan

A browser-extension audit would add the following evidence once an authorized build and source commit are supplied:

- Manifest version, host permissions, optional permissions, and whether each permission is required.
- Content-script match patterns, frame scope, isolated-world assumptions, DOM injection, and page-controlled input handling.
- `runtime.onMessage`, `onMessageExternal`, and native-messaging handlers: sender/origin validation, schema validation, authorization, and error behavior.
- `externally_connectable`, web-accessible resources, CSP, remote-code restrictions, and update/distribution path.
- Token and secret handling across cookies, extension storage, page DOM, logs, and backend requests.
- Extension-to-API session binding, replay resistance, cross-user/tenant isolation, and least-privilege tool access.
- Dangerous sinks such as `innerHTML`, dynamic script construction, arbitrary URL fetches, downloads, clipboard, tabs, and debugger access.
- Dependency and build provenance, source-map exposure, debug flags, and production-package parity.

Every confirmed issue would include the affected build/commit, prerequisites, exact steps, request/message payloads, observed result, impact, severity rationale, remediation, and retest status.

## Example finding format

The following is a **synthetic format example**, not a vulnerability observed in this repository:

### EXAMPLE-01 — Extension message handler accepts an untrusted tenant identifier

**Severity:** High  
**Status:** Synthetic example only  
**Affected component:** `background` message handler → document API

**Precondition:** A page matched by the content script can send a crafted message to the extension.

**Proof-of-concept shape:**

```json
{
  "type": "GET_DOCUMENT",
  "tenantId": "other_customer",
  "name": "statement.pdf"
}
```

**Expected:** The extension and API ignore caller-supplied tenant selection and derive authorization from the authenticated session.

**Vulnerable result:** The backend uses `tenantId` from the message to construct the storage key and returns another tenant's object.

**Impact:** Cross-tenant disclosure of protected documents.

**Remediation:** Remove tenant selection from the message contract, bind the extension request to a short-lived authenticated principal, derive the tenant server-side, validate the message sender and schema, and add a negative regression test.

**Retest:** Repeat the original payload and confirm a uniform denial with no downstream storage lookup.

## Client deliverable structure

1. Executive summary and launch recommendation.
2. Scope, authorization, environment, accounts, and build identifiers.
3. Architecture and trust-boundary diagram.
4. Findings ordered by severity, each with reproducible evidence and remediation.
5. Coverage matrix for web app, API, and extension.
6. Confirmed controls and unverified assumptions.
7. Retest register with original and fixed-build results.
8. Redacted evidence appendix and a short handoff walkthrough.

The client receives the report privately. No target details or vulnerability evidence are published without explicit written permission.
