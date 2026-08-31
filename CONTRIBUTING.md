# Contributing

Keep this repository small enough to audit. Changes should preserve the closed authorization matrix and server-owned R2 namespaces.

## Before opening a change

```sh
pnpm install --frozen-lockfile
pnpm verify
```

Add a regression test for every policy change. Tests must show both the permitted operation and the nearest denied operation, and denied operations must prove R2 was not called.

## Security rules

- Never commit Clerk keys, tokens, customer data, Cloudflare account IDs, or R2 bucket IDs.
- Never accept a user ID, organization ID, raw prefix, or raw R2 key from an API caller.
- Never treat an unknown role as a lower-privilege role; deny it.
- Authorize before object lookup so `403` responses do not disclose existence.
- Keep external errors generic. Provider details belong only in controlled server observability.
- Avoid new dependencies unless they materially reduce risk and remain compatible with Workers.

Report security-sensitive issues privately to the repository owner instead of opening a public exploit report.
