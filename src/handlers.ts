import type { Authenticator, Env } from './contracts';
import { clerkAuthenticator } from './auth';
import { listDocuments, parseDocumentPath, parseScope, readDocument, uploadDocument } from './documents';
import { json, methodNotAllowed, withErrorBoundary } from './http';
import { capabilities, requireAuthorizedIdentity } from './policy';

export function handleMe(
  request: Request,
  env: Env,
  authenticator: Authenticator = clerkAuthenticator,
): Promise<Response> {
  return withErrorBoundary(async () => {
    if (request.method !== 'GET') methodNotAllowed(['GET']);
    const identity = requireAuthorizedIdentity(await authenticator.authenticate(request, env));
    return json({
      userId: identity.userId,
      organizationId: identity.organizationId,
      role: identity.role,
      clerkRole: identity.clerkRole,
      capabilities: capabilities(identity),
    });
  });
}

export function handleDocumentCollection(
  request: Request,
  env: Env,
  authenticator: Authenticator = clerkAuthenticator,
): Promise<Response> {
  return withErrorBoundary(async () => {
    if (request.method !== 'GET') methodNotAllowed(['GET']);
    const identity = requireAuthorizedIdentity(await authenticator.authenticate(request, env));
    const scope = parseScope(new URL(request.url).searchParams.get('scope'));
    return listDocuments(env.DOCUMENTS, identity, scope);
  });
}

export function handleDocument(
  request: Request,
  env: Env,
  rawPath: unknown,
  authenticator: Authenticator = clerkAuthenticator,
): Promise<Response> {
  return withErrorBoundary(async () => {
    if (request.method !== 'GET' && request.method !== 'PUT') {
      methodNotAllowed(['GET', 'PUT']);
    }

    const identity = requireAuthorizedIdentity(await authenticator.authenticate(request, env));
    const { scope, name } = parseDocumentPath(rawPath);
    return request.method === 'GET'
      ? readDocument(env.DOCUMENTS, identity, scope, name)
      : uploadDocument(request, env.DOCUMENTS, identity, scope, name);
  });
}
