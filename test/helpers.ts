import { extractSessionToken } from '../src/auth';
import type {
  Authenticator,
  DocumentBucket,
  Env,
  Role,
  SessionIdentity,
  StoredObject,
} from '../src/contracts';

const DEFAULT_DATE = new Date('2026-08-31T12:00:00.000Z');

function stream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

interface FakeStoredValue {
  bytes: Uint8Array;
  contentType: string;
  uploaded: Date;
}

export class FakeBucket implements DocumentBucket {
  readonly values = new Map<string, FakeStoredValue>();
  readonly listCalls: Array<{ prefix: string; limit: number }> = [];
  readonly getCalls: string[] = [];
  readonly putCalls: Array<{ key: string; metadata: Record<string, string> }> = [];
  failure: Error | null = null;

  seed(key: string, body: string, contentType = 'application/pdf'): void {
    this.values.set(key, {
      bytes: new TextEncoder().encode(body),
      contentType,
      uploaded: DEFAULT_DATE,
    });
  }

  async list(options: { prefix: string; limit: number }): Promise<{
    objects: StoredObject[];
    truncated: boolean;
  }> {
    this.listCalls.push(options);
    if (this.failure) throw this.failure;
    const objects = [...this.values.entries()]
      .filter(([key]) => key.startsWith(options.prefix))
      .slice(0, options.limit)
      .map(([key, value]) => this.object(key, value));
    return { objects, truncated: false };
  }

  async get(key: string): Promise<StoredObject | null> {
    this.getCalls.push(key);
    if (this.failure) throw this.failure;
    const value = this.values.get(key);
    return value ? this.object(key, value) : null;
  }

  async put(
    key: string,
    value: ArrayBuffer,
    options: {
      httpMetadata: { contentType: string; contentDisposition: string };
      customMetadata: Record<string, string>;
    },
  ): Promise<void> {
    if (this.failure) throw this.failure;
    this.putCalls.push({ key, metadata: options.customMetadata });
    this.values.set(key, {
      bytes: new Uint8Array(value.slice(0)),
      contentType: options.httpMetadata.contentType,
      uploaded: DEFAULT_DATE,
    });
  }

  private object(key: string, value: FakeStoredValue): StoredObject {
    return {
      key,
      size: value.bytes.byteLength,
      etag: '0123456789abcdef0123456789abcdef',
      uploaded: value.uploaded,
      body: stream(value.bytes),
      httpMetadata: { contentType: value.contentType },
    };
  }
}

export function identity(
  role: Role | null,
  options: { userId?: string; organizationId?: string | null; clerkRole?: string | null } = {},
): SessionIdentity {
  return {
    userId: options.userId ?? 'user_alpha',
    sessionId: 'sess_test',
    organizationId: options.organizationId === undefined ? 'org_red' : options.organizationId,
    clerkRole: options.clerkRole === undefined ? (role ? `org:${role}` : null) : options.clerkRole,
    role,
  };
}

export class FakeAuthenticator implements Authenticator {
  readonly tokens = new Map<string, SessionIdentity | null>();

  withToken(token: string, session: SessionIdentity | null): this {
    this.tokens.set(token, session);
    return this;
  }

  async authenticate(request: Request): Promise<SessionIdentity | null> {
    const token = extractSessionToken(request);
    return token ? (this.tokens.get(token) ?? null) : null;
  }
}

export function makeEnv(bucket = new FakeBucket()): Env {
  return {
    DOCUMENTS: bucket,
    CLERK_PUBLISHABLE_KEY: 'pk_test_placeholder',
    CLERK_SECRET_KEY: 'sk_test_placeholder',
    CLERK_JWT_KEY: 'test-public-key',
    CLERK_AUTHORIZED_PARTIES: 'https://app.example.com',
  };
}

export function authenticatedRequest(
  url: string,
  init: RequestInit = {},
  token = 'valid-session',
): Request {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  return new Request(url, { ...init, headers });
}

export async function responseJson(response: Response): Promise<any> {
  return response.json();
}
