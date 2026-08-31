import type { DocumentBucket, DocumentScope, SessionIdentity, Role } from './contracts';
import { AppError } from './errors';
import { json } from './http';
import { authorize, storagePrefix } from './policy';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const LIST_LIMIT = 100;
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const ALLOWED_CONTENT_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'text/csv',
  'text/plain',
]);

type AuthorizedIdentity = SessionIdentity & { role: Role };

export function parseScope(value: string | null): DocumentScope {
  if (value === 'homeowner' || value === 'board' || value === 'admin') return value;
  throw AppError.badRequest('invalid_scope', 'A valid document scope is required.');
}

export function validateDocumentName(value: string): string {
  if (!SAFE_NAME.test(value) || value.includes('..')) {
    throw AppError.badRequest('invalid_document_name', 'The document name is invalid.');
  }
  return value;
}

export function parseDocumentPath(rawPath: unknown): { scope: DocumentScope; name: string } {
  const segments = Array.isArray(rawPath)
    ? rawPath.map(String)
    : typeof rawPath === 'string'
      ? rawPath.split('/')
      : [];

  if (segments.length !== 2) {
    throw AppError.badRequest('invalid_document_path', 'The document path is invalid.');
  }

  return {
    scope: parseScope(segments[0] ?? null),
    name: validateDocumentName(segments[1] ?? ''),
  };
}

export async function listDocuments(
  bucket: DocumentBucket,
  identity: AuthorizedIdentity,
  scope: DocumentScope,
): Promise<Response> {
  authorize(identity, scope, 'list');
  const prefix = storagePrefix(identity, scope);
  const result = await bucket.list({ prefix, limit: LIST_LIMIT });

  const documents = result.objects
    .filter((object) => object.key.startsWith(prefix))
    .map((object) => ({
      name: object.key.slice(prefix.length),
      size: object.size,
      uploadedAt: object.uploaded.toISOString(),
    }))
    .filter((object) => SAFE_NAME.test(object.name) && !object.name.includes('..'))
    .sort((left, right) => left.name.localeCompare(right.name));

  return json({ scope, documents, truncated: result.truncated });
}

function safeStoredContentType(value: string | undefined): string {
  const normalized = value?.split(';', 1)[0]?.trim().toLowerCase();
  return normalized && ALLOWED_CONTENT_TYPES.has(normalized)
    ? normalized
    : 'application/octet-stream';
}

export async function readDocument(
  bucket: DocumentBucket,
  identity: AuthorizedIdentity,
  scope: DocumentScope,
  name: string,
): Promise<Response> {
  authorize(identity, scope, 'read');
  const key = `${storagePrefix(identity, scope)}${validateDocumentName(name)}`;
  const object = await bucket.get(key);
  if (!object) throw AppError.notFound();

  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    'Content-Disposition': `attachment; filename="${name}"`,
    'Content-Type': safeStoredContentType(object.httpMetadata?.contentType),
    'X-Content-Type-Options': 'nosniff',
  });
  if (/^[A-Fa-f0-9]{16,128}$/.test(object.etag)) headers.set('ETag', `"${object.etag}"`);

  return new Response(object.body, { status: 200, headers });
}

function uploadContentType(request: Request): string {
  const contentType = request.headers.get('Content-Type')?.split(';', 1)[0]?.trim().toLowerCase();
  if (!contentType || !ALLOWED_CONTENT_TYPES.has(contentType)) {
    throw new AppError(415, 'unsupported_media_type', 'The document type is not supported.');
  }
  return contentType;
}

export async function uploadDocument(
  request: Request,
  bucket: DocumentBucket,
  identity: AuthorizedIdentity,
  scope: DocumentScope,
  name: string,
): Promise<Response> {
  authorize(identity, scope, 'upload');
  const safeName = validateDocumentName(name);
  const contentType = uploadContentType(request);
  const declaredLength = request.headers.get('Content-Length');
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength);
    if (!Number.isSafeInteger(parsedLength) || parsedLength < 0) {
      throw AppError.badRequest('invalid_content_length', 'The content length is invalid.');
    }
    if (parsedLength > MAX_UPLOAD_BYTES) {
      throw new AppError(413, 'document_too_large', 'The document is too large.');
    }
  }

  const body = await request.arrayBuffer();
  if (body.byteLength === 0) {
    throw AppError.badRequest('empty_document', 'The document is empty.');
  }
  if (body.byteLength > MAX_UPLOAD_BYTES) {
    throw new AppError(413, 'document_too_large', 'The document is too large.');
  }

  const key = `${storagePrefix(identity, scope)}${safeName}`;
  await bucket.put(key, body, {
    httpMetadata: {
      contentType,
      contentDisposition: `attachment; filename="${safeName}"`,
    },
    customMetadata: {
      uploadedBy: identity.userId,
      scope,
    },
  });

  return json({ name: safeName, scope, size: body.byteLength }, { status: 201 });
}
