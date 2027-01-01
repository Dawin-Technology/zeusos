/**
 * When the public website is rebuilt. One build runs at a time; a change that
 * arrives during a build asks for one more when it ends, so several approvals in
 * a row become at most two builds and the last one always sees the newest content.
 * Pure: ../websitePublish.js does the reads, writes and calls.
 */

'use strict';

/** A build still marked running after this long lost its finish event (Cloud Build times out at 15 minutes). */
const STALE_BUILD_MS = 30 * 60 * 1000;
const TRIGGER_NAME = 'zeus-website-publish';
const PREVIEW_TRIGGER_NAME = 'zeus-website-preview';
const PREVIEW_CHANNEL = 'review';
const FAILED_STATUSES = Object.freeze(['FAILURE', 'INTERNAL_ERROR', 'TIMEOUT', 'CANCELLED', 'EXPIRED']);

/** `systemSettings/websiteLaunch`: only an explicit yes lets the site go to its public address. */
function publishingIsOn(launch) {
  return launch?.publicSite === true;
}

/** What to do about a request to publish, given the stored status. Held: publishing is switched off. */
function planRequest({ status, reason, nowMs, on }) {
  if (on !== true) return { start: false, held: true, patch: null };
  const startedMs = status?.startedAtMs || 0;
  if (status?.state === 'running' && nowMs - startedMs < STALE_BUILD_MS) {
    return { start: false, patch: { rebuildRequested: true, rebuildReason: reason } };
  }
  return {
    start: true,
    patch: { state: 'running', buildId: null, startedAtMs: nowMs, reason, rebuildRequested: false, rebuildReason: null },
  };
}

/** The status after the build could not even be started. */
function planStartFailed({ message, nowMs }) {
  return {
    state: 'idle',
    buildId: null,
    rebuildRequested: false,
    lastResult: { status: 'NOT_STARTED', message: String(message).slice(0, 500), finishedAtMs: nowMs },
  };
}

/** Is this Cloud Build message about our job at all? Every function deploy publishes here too. */
function isPublishBuild(build) {
  return build?.substitutions?.TRIGGER_NAME === TRIGGER_NAME;
}

/**
 * A build reached a new status. Only a finish matters, and only for the build the
 * status names: an old build's late event must not close the one running now.
 * The buildId may not be stored yet when a very short build ends, so a running
 * status with no id accepts the first finish.
 */
function planBuildEvent({ status, build, nowMs }) {
  const finished = build.status === 'SUCCESS' || FAILED_STATUSES.includes(build.status);
  if (!finished || status?.state !== 'running') return null;
  if (status.buildId && status.buildId !== build.id) return null;
  const lastResult = {
    status: build.status,
    buildId: build.id,
    logUrl: build.logUrl || null,
    message: build.statusDetail ? String(build.statusDetail).slice(0, 500) : null,
    finishedAtMs: nowMs,
  };
  return {
    patch: {
      state: 'idle',
      buildId: null,
      lastResult,
      ...(build.status === 'SUCCESS' ? { lastSuccessAtMs: nowMs } : {}),
    },
    rebuild: status.rebuildRequested === true ? (status.rebuildReason || 'content changed during a build') : null,
  };
}

/** Is this message about the job that builds a draft preview? */
function isPreviewBuild(build) {
  return build?.substitutions?.TRIGGER_NAME === PREVIEW_TRIGGER_NAME;
}

/**
 * One preview channel, so one preview at a time: a second would overwrite the first
 * while someone is reading it. Ids end up in a build's substitutions, so they are
 * checked for shape as well as existing.
 */
function planPreviewRequest({ status, contentId, versionId, nowMs }) {
  if (!/^[A-Za-z0-9_-]+$/.test(contentId) || !/^[A-Za-z0-9_-]+$/.test(versionId)) return { refused: 'That is not a version of website content.' };
  if (status?.state === 'running' && nowMs - (status.startedAtMs || 0) < STALE_BUILD_MS) {
    return { refused: 'Another preview is being built. Try again in a few minutes.' };
  }
  return { patch: { state: 'running', buildId: null, startedAtMs: nowMs, contentId, versionId, url: null } };
}

/** Published content changed only when the approved version did, not on every edit of a draft. */
function publishedChanged(before, after) {
  return (before?.published?.versionId ?? null) !== (after?.published?.versionId ?? null);
}

module.exports = {
  PREVIEW_CHANNEL,
  PREVIEW_TRIGGER_NAME,
  STALE_BUILD_MS,
  TRIGGER_NAME,
  isPreviewBuild,
  isPublishBuild,
  planBuildEvent,
  planPreviewRequest,
  planRequest,
  planStartFailed,
  publishedChanged,
  publishingIsOn,
};
