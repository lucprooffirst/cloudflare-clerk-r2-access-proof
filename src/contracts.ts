export type ClerkOrganizationRole = 'org:homeowner' | 'org:board' | 'org:admin';
export type Role = 'homeowner' | 'board' | 'admin';
export type DocumentScope = 'homeowner' | 'board' | 'admin';
export type DocumentAction = 'list' | 'read' | 'upload';

export interface SessionIdentity {
  userId: string;
  sessionId: string | null;
  organizationId: string | null;
  clerkRole: string | null;
  role: Role | null;
}

export interface Authenticator {
  authenticate(request: Request, env: Env): Promise<SessionIdentity | null>;
}

export interface StoredObjectSummary {
  key: string;
  size: number;
  etag: string;
  uploaded: Date;
}

export interface StoredObject extends StoredObjectSummary {
  body: ReadableStream<Uint8Array>;
  httpMetadata?: {
    contentType?: string;
  };
}

export interface DocumentBucket {
  list(options: { prefix: string; limit: number }): Promise<{
    objects: StoredObjectSummary[];
    truncated: boolean;
  }>;
  get(key: string): Promise<StoredObject | null>;
  put(
    key: string,
    value: ArrayBuffer,
    options: {
      httpMetadata: { contentType: string; contentDisposition: string };
      customMetadata: Record<string, string>;
    },
  ): Promise<unknown>;
}

export interface Env {
  DOCUMENTS: DocumentBucket;
  CLERK_PUBLISHABLE_KEY: string;
  CLERK_SECRET_KEY: string;
  CLERK_JWT_KEY: string;
  CLERK_AUTHORIZED_PARTIES: string;
  CLERK_AUDIENCE?: string;
}
