import { createClerkClient } from '@clerk/backend';

import type { Authenticator, ClerkOrganizationRole, Env, Role, SessionIdentity } from './contracts';
import { AppError } from './errors';

const MAX_TOKEN_LENGTH = 16_384;
const CLERK_ROLE_MAP: Readonly<Record<ClerkOrganizationRole, Role>> = {
  'org:homeowner': 'homeowner',
  'org:board': 'board',
  'org:admin': 'admin',
};

export function mapClerkOrganizationRole(value: unknown): Role | null {
  if (typeof value !== 'string') return null;
  return CLERK_ROLE_MAP[value as ClerkOrganizationRole] ?? null;
}

export function extractSessionToken(request: Request): string | null {
  const authorization = request.headers.get('Authorization');
  if (authorization !== null) {
    const match = /^Bearer[ \t]+([^\s]+)$/i.exec(authorization);
    if (!match?.[1] || match[1].length > MAX_TOKEN_LENGTH) {
      throw AppError.unauthorized();
    }
    return match[1];
  }

  const cookieHeader = request.headers.get('Cookie');
  if (!cookieHeader) return null;

  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    const name = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (name !== '__session') continue;
    if (!value || /\s/.test(value) || value.length > MAX_TOKEN_LENGTH) {
      throw AppError.unauthorized();
    }
    return value;
  }

  return null;
}

function requireValue(value: string | undefined): string {
  const normalized = value?.trim();
  if (!normalized) throw AppError.configuration();
  return normalized;
}

function isLocalDevelopmentHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

export function parseAuthorizedParties(value: string | undefined): string[] {
  const entries = requireValue(value)
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  if (entries.length === 0) throw AppError.configuration();

  const origins = entries.map((entry) => {
    let url: URL;
    try {
      url = new URL(entry);
    } catch {
      throw AppError.configuration();
    }

    const isExactOrigin =
      url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password;
    const isSecure = url.protocol === 'https:' ||
      (url.protocol === 'http:' && isLocalDevelopmentHost(url.hostname));

    if (!isExactOrigin || !isSecure) throw AppError.configuration();
    return url.origin;
  });

  return [...new Set(origins)];
}

function parseAudience(value: string | undefined): string | string[] | undefined {
  const audiences = value
    ?.split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (!audiences?.length) return undefined;
  return audiences.length === 1 ? audiences[0] : audiences;
}

function normalizedClerkRequest(request: Request, token: string): Request {
  const headers = new Headers(request.headers);
  headers.set('Authorization', `Bearer ${token}`);
  headers.delete('Cookie');
  return new Request(request.url, { method: request.method, headers });
}

export const clerkAuthenticator: Authenticator = {
  async authenticate(request: Request, env: Env): Promise<SessionIdentity | null> {
    const token = extractSessionToken(request);
    if (!token) return null;

    const publishableKey = requireValue(env.CLERK_PUBLISHABLE_KEY);
    const secretKey = requireValue(env.CLERK_SECRET_KEY);
    const jwtKey = requireValue(env.CLERK_JWT_KEY);
    const authorizedParties = parseAuthorizedParties(env.CLERK_AUTHORIZED_PARTIES);
    const audience = parseAudience(env.CLERK_AUDIENCE);
    const clerk = createClerkClient({ publishableKey, secretKey });

    try {
      const state = await clerk.authenticateRequest(normalizedClerkRequest(request, token), {
        acceptsToken: 'session_token',
        authorizedParties,
        jwtKey,
        ...(audience === undefined ? {} : { audience }),
      });

      if (!state.isAuthenticated) return null;
      const auth = state.toAuth();
      if (!auth.userId) return null;

      const clerkRole = typeof auth.orgRole === 'string' ? auth.orgRole : null;
      return {
        userId: auth.userId,
        sessionId: auth.sessionId ?? null,
        organizationId: auth.orgId ?? null,
        clerkRole,
        role: mapClerkOrganizationRole(clerkRole),
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      // Invalid tokens and SDK parsing failures share one sanitized response.
      throw AppError.unauthorized();
    }
  },
};
