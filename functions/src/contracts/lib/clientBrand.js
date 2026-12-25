/**
 * Pure: which brand a client is homed on after an `upsertClient` call
 * (ADR-2026-05-25 §2.Q2, DawinOS TECH-DEL-2026-0058). No Firebase imports.
 *
 * Create:
 *   - a brand AD (creatorScope.kind 'brand') always homes the client on their
 *     own brand; asking for another brand is refused, not silently changed.
 *   - a group AM gets the brand they asked for, else their home org, else the
 *     parent.
 * Edit:
 *   - no brand asked for, or the same one → unchanged (never clobbered).
 *   - a different brand → only when the editor is a group principal.
 *
 * @returns {{ ok: true, primaryBrandId: string } | { ok: false, error: string }}
 */
function planClientBrand({
  requested,
  existing,
  exists,
  creatorScope,
  editorIsParent,
  callerHomeOrgId,
  parentOrgId,
}) {
  if (!exists) {
    if (creatorScope && creatorScope.kind === 'brand') {
      if (requested && requested !== creatorScope.brandId) {
        return {
          ok: false,
          error: `BRAND_SCOPE: a brand account director creates clients for their own brand (${creatorScope.brandId}) only.`,
        };
      }
      return { ok: true, primaryBrandId: creatorScope.brandId };
    }
    return { ok: true, primaryBrandId: requested || callerHomeOrgId || parentOrgId };
  }
  const current = existing || parentOrgId;
  if (!requested || requested === current) return { ok: true, primaryBrandId: current };
  if (!editorIsParent) {
    return { ok: false, error: 'BRAND_SCOPE: only the group may move a client to another brand.' };
  }
  return { ok: true, primaryBrandId: requested };
}

module.exports = { planClientBrand };
