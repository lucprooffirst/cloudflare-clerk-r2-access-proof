import type {
  DocumentAction,
  DocumentScope,
  Role,
  SessionIdentity,
} from './contracts';
import { AppError } from './errors';

const POLICY: Readonly<Record<Role, Readonly<Record<DocumentScope, readonly DocumentAction[]>>>> = {
  homeowner: {
    homeowner: ['list', 'read'],
    board: [],
    admin: [],
  },
  board: {
    homeowner: [],
    board: ['list', 'read'],
    admin: [],
  },
  admin: {
    homeowner: [],
    board: ['list', 'read', 'upload'],
    admin: ['list', 'read', 'upload'],
  },
};

const SAFE_CLERK_ID = /^(?:user|org)_[A-Za-z0-9_-]{1,120}$/;

export function requireAuthorizedIdentity(identity: SessionIdentity | null): SessionIdentity & { role: Role } {
  if (!identity) throw AppError.unauthorized();
  if (!identity.role) throw AppError.forbidden();
  return identity as SessionIdentity & { role: Role };
}

export function authorize(
  identity: SessionIdentity & { role: Role },
  scope: DocumentScope,
  action: DocumentAction,
): void {
  if (!POLICY[identity.role][scope].includes(action)) throw AppError.forbidden();
}

function safeClaimId(value: string | null, expectedPrefix: 'user_' | 'org_'): string {
  if (!value || !value.startsWith(expectedPrefix) || !SAFE_CLERK_ID.test(value)) {
    throw AppError.forbidden();
  }
  return value;
}

export function storagePrefix(
  identity: SessionIdentity & { role: Role },
  scope: DocumentScope,
): string {
  if (scope === 'homeowner') {
    return `users/${safeClaimId(identity.userId, 'user_')}/homeowner/`;
  }

  const organizationId = safeClaimId(identity.organizationId, 'org_');
  return `organizations/${organizationId}/${scope}/`;
}

export function capabilities(identity: SessionIdentity & { role: Role }): Array<{
  scope: DocumentScope;
  actions: readonly DocumentAction[];
}> {
  return (Object.keys(POLICY[identity.role]) as DocumentScope[])
    .map((scope) => ({ scope, actions: POLICY[identity.role][scope] }))
    .filter(({ actions }) => actions.length > 0);
}
