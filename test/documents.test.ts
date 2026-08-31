import { describe, expect, it, vi } from 'vitest';

import { MAX_UPLOAD_BYTES } from '../src/documents';
import { handleDocument, handleDocumentCollection } from '../src/handlers';
import {
  authenticatedRequest,
  FakeAuthenticator,
  FakeBucket,
  identity,
  makeEnv,
  responseJson,
} from './helpers';

function authFor(role: 'homeowner' | 'board' | 'admin', organizationId: string | null = 'org_red') {
  return new FakeAuthenticator().withToken(
    'valid-session',
    identity(role, { organizationId }),
  );
}

describe('R2 listing and tenant isolation', () => {
  it('lists only the authenticated homeowner’s server-constructed prefix', async () => {
    const bucket = new FakeBucket();
    bucket.seed('users/user_alpha/homeowner/statement.pdf', 'mine');
    bucket.seed('users/user_other/homeowner/private.pdf', 'not mine');
    bucket.seed('organizations/org_red/board/minutes.pdf', 'board');

    const response = await handleDocumentCollection(
      authenticatedRequest('https://app.example.com/api/documents?scope=homeowner'),
      makeEnv(bucket),
      authFor('homeowner'),
    );

    expect(response.status).toBe(200);
    expect(bucket.listCalls).toEqual([{ prefix: 'users/user_alpha/homeowner/', limit: 100 }]);
    expect(await responseJson(response)).toEqual({
      scope: 'homeowner',
      documents: [{ name: 'statement.pdf', size: 4, uploadedAt: '2026-08-31T12:00:00.000Z' }],
      truncated: false,
    });
  });

  it('lists Board documents only within the active organization', async () => {
    const bucket = new FakeBucket();
    bucket.seed('organizations/org_red/board/minutes.pdf', 'red');
    bucket.seed('organizations/org_blue/board/minutes.pdf', 'blue');

    const response = await handleDocumentCollection(
      authenticatedRequest('https://app.example.com/api/documents?scope=board'),
      makeEnv(bucket),
      authFor('board', 'org_red'),
    );

    expect(response.status).toBe(200);
    expect(bucket.listCalls).toEqual([{ prefix: 'organizations/org_red/board/', limit: 100 }]);
    expect((await responseJson(response)).documents).toHaveLength(1);
  });

  it('denies Board access when there is no signed active organization', async () => {
    const bucket = new FakeBucket();
    const response = await handleDocumentCollection(
      authenticatedRequest('https://app.example.com/api/documents?scope=board'),
      makeEnv(bucket),
      authFor('board', null),
    );

    expect(response.status).toBe(403);
    expect(bucket.listCalls).toHaveLength(0);
  });
});

describe('deny-by-default document reads', () => {
  it('gives homeowners the same denial whether a Board object exists or not', async () => {
    const existingBucket = new FakeBucket();
    existingBucket.seed('organizations/org_red/board/secret.pdf', 'sensitive');
    const missingBucket = new FakeBucket();

    const existing = await handleDocument(
      authenticatedRequest('https://app.example.com/api/documents/board/secret.pdf'),
      makeEnv(existingBucket),
      ['board', 'secret.pdf'],
      authFor('homeowner'),
    );
    const missing = await handleDocument(
      authenticatedRequest('https://app.example.com/api/documents/board/missing.pdf'),
      makeEnv(missingBucket),
      ['board', 'missing.pdf'],
      authFor('homeowner'),
    );

    expect(existing.status).toBe(403);
    expect(missing.status).toBe(403);
    expect(await responseJson(existing)).toEqual(await responseJson(missing));
    expect(existingBucket.getCalls).toHaveLength(0);
    expect(missingBucket.getCalls).toHaveLength(0);
  });

  it('denies Board members access to admin resources before touching R2', async () => {
    const bucket = new FakeBucket();
    bucket.seed('organizations/org_red/admin/payroll.pdf', 'sensitive');
    const response = await handleDocument(
      authenticatedRequest('https://app.example.com/api/documents/admin/payroll.pdf'),
      makeEnv(bucket),
      ['admin', 'payroll.pdf'],
      authFor('board'),
    );

    expect(response.status).toBe(403);
    expect(bucket.getCalls).toHaveLength(0);
  });

  it('cannot read a different organization by injecting path segments', async () => {
    const bucket = new FakeBucket();
    bucket.seed('organizations/org_blue/board/minutes.pdf', 'blue');
    const response = await handleDocument(
      authenticatedRequest('https://app.example.com/api/documents/board/org_blue/minutes.pdf'),
      makeEnv(bucket),
      ['board', 'org_blue', 'minutes.pdf'],
      authFor('board', 'org_red'),
    );

    expect(response.status).toBe(400);
    expect(bucket.getCalls).toHaveLength(0);
  });

  it('reads an authorized Board document with download-safe headers', async () => {
    const bucket = new FakeBucket();
    bucket.seed('organizations/org_red/board/minutes.pdf', 'board minutes');
    const response = await handleDocument(
      authenticatedRequest('https://app.example.com/api/documents/board/minutes.pdf'),
      makeEnv(bucket),
      ['board', 'minutes.pdf'],
      authFor('board'),
    );

    expect(response.status).toBe(200);
    expect(bucket.getCalls).toEqual(['organizations/org_red/board/minutes.pdf']);
    expect(response.headers.get('Content-Disposition')).toBe('attachment; filename="minutes.pdf"');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(await response.text()).toBe('board minutes');
  });
});

describe('validated uploads', () => {
  it('allows an admin to upload a Board document under its organization prefix', async () => {
    const bucket = new FakeBucket();
    const response = await handleDocument(
      authenticatedRequest('https://app.example.com/api/documents/board/notice.pdf', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/pdf' },
        body: 'approved notice',
      }),
      makeEnv(bucket),
      ['board', 'notice.pdf'],
      authFor('admin'),
    );

    expect(response.status).toBe(201);
    expect(bucket.putCalls).toEqual([
      {
        key: 'organizations/org_red/board/notice.pdf',
        metadata: { uploadedBy: 'user_alpha', scope: 'board' },
      },
    ]);
  });

  it.each(['homeowner', 'board'] as const)('denies %s uploads before reading or writing data', async (role) => {
    const bucket = new FakeBucket();
    const response = await handleDocument(
      authenticatedRequest('https://app.example.com/api/documents/board/notice.pdf', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/pdf' },
        body: 'not authorized',
      }),
      makeEnv(bucket),
      ['board', 'notice.pdf'],
      authFor(role),
    );

    expect(response.status).toBe(403);
    expect(bucket.putCalls).toHaveLength(0);
  });

  it.each([
    ['..secret.pdf', 'invalid_document_name'],
    ['nested/secret.pdf', 'invalid_document_path'],
    ['%2e%2e.pdf', 'invalid_document_name'],
  ])('rejects unsafe object name %s', async (name, code) => {
    const bucket = new FakeBucket();
    const segments = name.includes('/') ? ['admin', ...name.split('/')] : ['admin', name];
    const response = await handleDocument(
      authenticatedRequest(`https://app.example.com/api/documents/admin/${name}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/pdf' },
        body: 'unsafe',
      }),
      makeEnv(bucket),
      segments,
      authFor('admin'),
    );

    expect(response.status).toBe(400);
    expect((await responseJson(response)).error.code).toBe(code);
    expect(bucket.putCalls).toHaveLength(0);
  });

  it('rejects unsupported file types, empty files, and oversized files', async () => {
    const authenticator = authFor('admin');
    const bucket = new FakeBucket();
    const unsupported = await handleDocument(
      authenticatedRequest('https://app.example.com/api/documents/admin/script.html', {
        method: 'PUT',
        headers: { 'Content-Type': 'text/html' },
        body: '<script>bad()</script>',
      }),
      makeEnv(bucket),
      ['admin', 'script.html'],
      authenticator,
    );
    const empty = await handleDocument(
      authenticatedRequest('https://app.example.com/api/documents/admin/empty.pdf', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/pdf' },
        body: new Uint8Array(),
      }),
      makeEnv(bucket),
      ['admin', 'empty.pdf'],
      authenticator,
    );
    const oversized = await handleDocument(
      authenticatedRequest('https://app.example.com/api/documents/admin/large.pdf', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Length': String(MAX_UPLOAD_BYTES + 1),
        },
        body: 'small actual body',
      }),
      makeEnv(bucket),
      ['admin', 'large.pdf'],
      authenticator,
    );

    expect(unsupported.status).toBe(415);
    expect(empty.status).toBe(400);
    expect(oversized.status).toBe(413);
    expect(bucket.putCalls).toHaveLength(0);
  });
});

describe('sanitized storage failures', () => {
  it('does not expose R2 provider details or object keys', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const bucket = new FakeBucket();
    bucket.failure = new Error('secret bucket name and credentials');
    const response = await handleDocumentCollection(
      authenticatedRequest('https://app.example.com/api/documents?scope=board'),
      makeEnv(bucket),
      authFor('board'),
    );
    const body = JSON.stringify(await responseJson(response));

    expect(response.status).toBe(500);
    expect(body).toBe('{"error":{"code":"internal_error","message":"The request could not be completed."}}');
    expect(body).not.toContain('secret');
    expect(consoleSpy).toHaveBeenCalledWith('Unhandled request failure', 'Error');
    consoleSpy.mockRestore();
  });
});
