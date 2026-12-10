/**
 * Who may work on the group website: Zeus Group (parent-org) staff. A brand's own
 * people do not edit the group site, and a client-portal session is refused before
 * anything is read. firestore.rules says the same with `isParentOrgPrincipal()`.
 *
 * DawinOS gates this on a `website` module grant; ZeusOS has no per-module grants,
 * so the parent org is the grant.
 */

'use strict';

const { HttpsError } = require('firebase-functions/v2/https');
const { assertStaffCaller } = require('../auth/staffGate');
const { assertParentOrgPrincipal, isSuper, loadUserDoc } = require('../assignment/lib/auth');

function actorFrom(auth, user) {
  const token = auth.token || {};
  return {
    uid: auth.uid,
    name: token.name || (user && (user.displayName || user.name)) || token.email || null,
    isAdmin: isSuper(token, user),
  };
}

/** The signed-in editor, or a refusal. */
async function websiteEditor(auth, action) {
  await assertStaffCaller(auth, action);
  let user;
  try {
    ({ user } = await assertParentOrgPrincipal(auth));
  } catch (err) {
    if (err instanceof HttpsError && err.code === 'permission-denied') {
      throw new HttpsError('permission-denied', `Only Zeus Group staff can ${action}.`);
    }
    throw err;
  }
  return actorFrom(auth, user);
}

/**
 * For the one call a non-editor may make (the named approver deciding what the
 * exception covers): staff, and whether they are also an editor.
 */
async function websiteCaller(auth, action) {
  await assertStaffCaller(auth, action);
  try {
    const { user } = await assertParentOrgPrincipal(auth);
    return { actor: actorFrom(auth, user), isEditor: true };
  } catch (err) {
    if (!(err instanceof HttpsError) || err.code !== 'permission-denied') throw err;
    return { actor: actorFrom(auth, await loadUserDoc(auth.uid)), isEditor: false };
  }
}

module.exports = { websiteCaller, websiteEditor };
