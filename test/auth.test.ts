import { describe, expect, it } from 'vitest';

import {
  extractSessionToken,
  mapClerkOrganizationRole,
  parseAuthorizedParties,
} from '../src/auth';
import { handleMe } from '../src/handlers';
import { FakeAuthenticator, identity, makeEnv, responseJson } from './helpers';

describe('session-token extraction', () => {
  it('accepts a Bearer token', () => {
    const request = new Request('https://app.example.com/api/me', {
      headers: { Authorization: 'Bearer header-token' },
    });
    expect(extractSessionToken(request)).toBe('header-token');
  });

  it('accepts Clerk’s same-origin __session cookie', () => {
    const request = new Request('https://app.example.com/api/me', {
      headers: { Cookie: 'theme=dark; __session=cookie-token; locale=en' },
    });
    expect(extractSessionToken(request)).toBe('cookie-token');
  });

  it('does not fall back to a cookie when an Authorization header is malformed', () => {
    const request = new Request('https://app.example.com/api/me', {
      headers: { Authorization: 'Basic wrong', Cookie: '__session=cookie-token' },
    });
    expect(() => extractSessionToken(request)).toThrowError('Authentication required.');
  });
});

describe('Clerk configuration', () => {
  it('normalizes exact HTTPS app origins and local development', () => {
    expect(
      parseAuthorizedParties('https://app.example.com, http://localhost:8788,https://app.example.com'),
    ).toEqual(['https://app.example.com', 'http://localhost:8788']);
  });

  it.each([
    'http://app.example.com',
    'https://app.example.com/path',
    'https://user:pass@app.example.com',
    'not-a-url',
  ])('rejects non-origin authorized party %s', (value) => {
    expect(() => parseAuthorizedParties(value)).toThrowError('The service is not configured.');
  });

  it('maps only the three explicit Clerk organization roles', () => {
    expect(mapClerkOrganizationRole('org:homeowner')).toBe('homeowner');
    expect(mapClerkOrganizationRole('org:board')).toBe('board');
    expect(mapClerkOrganizationRole('org:admin')).toBe('admin');
    expect(mapClerkOrganizationRole('org:super_admin')).toBeNull();
    expect(mapClerkOrganizationRole('admin')).toBeNull();
  });
});

describe('GET /api/me', () => {
  it('returns 401 without a valid session', async () => {
    const response = await handleMe(
      new Request('https://app.example.com/api/me'),
      makeEnv(),
      new FakeAuthenticator(),
    );

    expect(response.status).toBe(401);
    expect(response.headers.get('WWW-Authenticate')).toBe('Bearer');
    expect(await responseJson(response)).toEqual({
      error: { code: 'authentication_required', message: 'Authentication required.' },
    });
  });

  it('detects the exact admin role and reports its bounded capabilities', async () => {
    const authenticator = new FakeAuthenticator().withToken(
      'valid-session',
      identity('admin', { clerkRole: 'org:admin' }),
    );
    const response = await handleMe(
      new Request('https://app.example.com/api/me', { headers: { Cookie: '__session=valid-session' } }),
      makeEnv(),
      authenticator,
    );

    expect(response.status).toBe(200);
    expect(await responseJson(response)).toEqual({
      userId: 'user_alpha',
      organizationId: 'org_red',
      role: 'admin',
      clerkRole: 'org:admin',
      capabilities: [
        { scope: 'board', actions: ['list', 'read', 'upload'] },
        { scope: 'admin', actions: ['list', 'read', 'upload'] },
      ],
    });
  });

  it('denies an authenticated session with an unrecognized role', async () => {
    const authenticator = new FakeAuthenticator().withToken(
      'valid-session',
      identity(null, { clerkRole: 'org:unknown' }),
    );
    const response = await handleMe(
      new Request('https://app.example.com/api/me', {
        headers: { Authorization: 'Bearer valid-session' },
      }),
      makeEnv(),
      authenticator,
    );

    expect(response.status).toBe(403);
    expect(await responseJson(response)).toEqual({
      error: { code: 'access_denied', message: 'Access denied.' },
    });
  });

  it('rejects unexpected methods without echoing request details', async () => {
    const response = await handleMe(
      new Request('https://app.example.com/api/me', { method: 'POST' }),
      makeEnv(),
      new FakeAuthenticator(),
    );
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('GET');
  });
});
