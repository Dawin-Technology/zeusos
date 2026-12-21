/**
 * Single source of truth for "is this principal a PARENT-org actor?"
 *
 * Historically three places answered this question with slightly different
 * logic: RoleGuard (super-user email OR homeOrgId OR zeus-group access),
 * AppShell's nav builder, and the DashboardPage (both of which only checked
 * the zeus-group-subsidiaryAccess branch). The mismatch let a Zeus Group
 * owner whose `subsidiaryAccess` lists only a sub-brand — or a super-user
 * email with no zeus-group access at all — pass the route guards yet get an
 * empty sidebar + the subsidiary dashboard, because the shell resolved them
 * as SUBSIDIARY. Consolidating here so every layer agrees.
 *
 * Resolution order (matches the original RoleGuard logic):
 *   1. super-user email           → PARENT
 *   2. homeOrgId set              → PARENT iff homeOrgId === 'zeus-group'
 *   3. admin/owner + zeus-group   → PARENT
 *      in subsidiaryAccess
 *   4. otherwise                  → SUBSIDIARY
 */

export const PARENT_ORG_ID = 'zeus-group';

export const SUPER_USER_EMAILS: ReadonlySet<string> = new Set<string>([
  'onzimai@zeusgroup.co.ug',
  'onzimaid@gmail.com',
  'onzimai@dawin.group',
]);

/** Case-insensitive super-user check. */
export function isSuperUserEmail(email: string | null | undefined): boolean {
  return SUPER_USER_EMAILS.has((email ?? '').toLowerCase());
}

export type OrgKind = 'PARENT' | 'SUBSIDIARY';

/** Minimal shape we need off the DawinUser to resolve org kind. */
export interface OrgKindUser {
  globalRole?: string;
  homeOrgId?: string;
  subsidiaryAccess?: Array<{ subsidiaryId: string; hasAccess: boolean }>;
}

export function resolveOrgKind(
  email: string | null | undefined,
  dawinUser: OrgKindUser | null | undefined,
): OrgKind {
  if (!dawinUser) return 'SUBSIDIARY';

  const e = (email ?? '').toLowerCase();
  if (SUPER_USER_EMAILS.has(e)) return 'PARENT';

  const homeOrgId = dawinUser.homeOrgId;
  if (homeOrgId) return homeOrgId === PARENT_ORG_ID ? 'PARENT' : 'SUBSIDIARY';

  if (
    (dawinUser.globalRole === 'admin' || dawinUser.globalRole === 'owner') &&
    Array.isArray(dawinUser.subsidiaryAccess) &&
    dawinUser.subsidiaryAccess.some((s) => s.subsidiaryId === PARENT_ORG_ID && s.hasAccess)
  ) {
    return 'PARENT';
  }

  return 'SUBSIDIARY';
}

/** Convenience boolean — true when the principal may act as parent-org. */
export function isParentOrgPrincipal(
  email: string | null | undefined,
  dawinUser: OrgKindUser | null | undefined,
): boolean {
  return resolveOrgKind(email, dawinUser) === 'PARENT';
}

// ─── Commercial scope (ADR-2026-05-25 §2.Q2, DawinOS TECH-DEL-2026-0058) ────

/** Global roles that may sell for their own brand (matches AppShell's nav). */
export const BRAND_SELLER_ROLES: ReadonlySet<string> = new Set(['admin', 'owner', 'manager']);

export type CommercialScope =
  | { kind: 'parent' }
  | { kind: 'brand'; brandId: string }
  | { kind: 'none' };

/**
 * Who may open the client list and create a client:
 *   parent  the group AMs (super-user, or a parent-org admin/owner — the
 *           same principal ParentOrgGuard admits). Sees and creates for any brand.
 *   brand   an active admin/owner/manager whose home organisation is one of
 *           the brands. Sees and creates only clients whose primaryBrandId
 *           is that brand. Mirrors `assertClientCreator` in
 *           functions/src/assignment/lib/auth.js.
 *   none    everyone else.
 */
export function resolveCommercialScope(
  email: string | null | undefined,
  dawinUser: (OrgKindUser & { isActive?: boolean }) | null | undefined,
): CommercialScope {
  if (isSuperUserEmail(email)) return { kind: 'parent' };
  if (!dawinUser || dawinUser.isActive === false) return { kind: 'none' };
  const role = dawinUser.globalRole ?? '';
  if (isParentOrgPrincipal(email, dawinUser)) {
    return role === 'admin' || role === 'owner' ? { kind: 'parent' } : { kind: 'none' };
  }
  const home = dawinUser.homeOrgId;
  if (home && home !== PARENT_ORG_ID && BRAND_SELLER_ROLES.has(role)) {
    return { kind: 'brand', brandId: home };
  }
  return { kind: 'none' };
}
