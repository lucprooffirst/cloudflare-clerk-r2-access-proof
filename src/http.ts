import { AppError } from './errors';

const JSON_HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
} as const;

export function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  for (const [name, value] of Object.entries(JSON_HEADERS)) {
    if (!headers.has(name)) headers.set(name, value);
  }

  return new Response(JSON.stringify(data), { ...init, headers });
}

export function methodNotAllowed(allowed: readonly string[]): never {
  throw new AppError(405, 'method_not_allowed', 'Method not allowed.', {
    Allow: allowed.join(', '),
  });
}

export async function withErrorBoundary(action: () => Promise<Response>): Promise<Response> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof AppError) {
      return json(
        { error: { code: error.code, message: error.publicMessage } },
        { status: error.status, headers: error.responseHeaders },
      );
    }

    // Log only the error class. Provider messages can contain request or configuration details.
    console.error('Unhandled request failure', error instanceof Error ? error.name : 'UnknownError');
    return json(
      { error: { code: 'internal_error', message: 'The request could not be completed.' } },
      { status: 500 },
    );
  }
}
