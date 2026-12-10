/**
 * How the last rebuild of the public site ended. A failed build leaves the live
 * site as it was, so failure here means "not updated", never "down".
 */

import { useState } from 'react';
import { Button } from '@/core/components/ui/button';
import { Banner } from '@/shared/components/data-display';
import { useResilientSubscription } from '@/shared/hooks/useResilientSubscription';
import { publishWebsiteNow, subscribeToWebsitePublishStatus, type WebsitePublishStatus } from '../services/websiteContentService';

const when = (ms?: number) =>
  ms ? new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : null;

export function WebsitePublishPanel() {
  const [status, setStatus] = useState<WebsitePublishStatus | null | undefined>(undefined);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useResilientSubscription((health) => {
    let failed = false;
    return subscribeToWebsitePublishStatus(
      (next) => {
        if (!failed) health.ok();
        setLoadError(null);
        setStatus(next);
      },
      (err) => {
        failed = true;
        setLoadError(err);
        health.fail();
      },
    );
  }, []);

  const publish = async () => {
    setBusy(true);
    setActionError(null);
    try {
      await publishWebsiteNow();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not start publishing.');
    } finally {
      setBusy(false);
    }
  };

  const running = status?.state === 'running';
  const last = status?.lastResult;
  const failed = !running && last && last.status !== 'SUCCESS';

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Publishing</h2>
          <p className="text-sm text-muted-foreground">
            {status === undefined && !loadError && 'Loading…'}
            {status === null && 'The site has not been published from ZeusOS yet.'}
            {running && `Publishing now${status?.rebuildRequested ? ', and again afterwards for newer changes' : ''}. This takes a few minutes.`}
            {status && !running && status.lastSuccessAtMs && `Last updated ${when(status.lastSuccessAtMs)}.`}
            {status && !running && !status.lastSuccessAtMs && !failed && 'The site has not been published from ZeusOS yet.'}
          </p>
        </div>
        <Button type="button" variant="outline" disabled={busy || running || status === undefined} onClick={() => void publish()}>
          Publish now
        </Button>
      </div>
      {loadError && <Banner tone="danger" title="Could not load publishing status" message={loadError.message} />}
      {actionError && <Banner tone="danger" title="Could not start publishing" message={actionError} />}
      {failed && (
        <Banner
          tone="danger"
          title={`The last update failed ${when(last.finishedAtMs) ?? ''}. The live site is unchanged.`}
          message={last.message || 'See the build log for the reason.'}
        />
      )}
      {failed && last.logUrl && (
        <a className="text-sm font-medium hover:underline" href={last.logUrl} target="_blank" rel="noreferrer">Open the build log</a>
      )}
    </section>
  );
}
