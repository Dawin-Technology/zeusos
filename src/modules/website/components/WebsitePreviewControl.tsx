/**
 * Builds this version on the site's review address, so a reviewer can read it in
 * the real pages before approving. There is one review address, showing one
 * version at a time, and nothing here touches the live site.
 */

import { useState } from 'react';
import { Button } from '@/core/components/ui/button';
import { useResilientSubscription } from '@/shared/hooks/useResilientSubscription';
import { previewWebsiteDraft, subscribeToWebsitePreview, type WebsitePreviewStatus } from '../services/websiteContentService';

export function WebsitePreviewControl({ contentId, versionId, unsaved }: { contentId: string; versionId: string; unsaved: boolean }) {
  const [status, setStatus] = useState<WebsitePreviewStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useResilientSubscription((health) => {
    let failed = false;
    return subscribeToWebsitePreview(
      (next) => {
        if (!failed) health.ok();
        setStatus(next);
      },
      () => {
        failed = true;
        health.fail();
      },
    );
  }, []);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      await previewWebsiteDraft(contentId, versionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the preview.');
    } finally {
      setBusy(false);
    }
  };

  const running = status?.state === 'running';
  const mine = status?.contentId === contentId && status?.versionId === versionId;
  const failed = mine && !running && status?.lastResult && status.lastResult.status !== 'SUCCESS';

  return (
    <div className="basis-full space-y-1">
      <Button type="button" variant="outline" disabled={busy || running || unsaved} onClick={() => void start()}>Build a preview</Button>
      {unsaved && <p className="text-xs text-muted-foreground">Save the draft first. A preview shows the saved version.</p>}
      {running && <p className="text-xs text-muted-foreground">Building a preview. This takes a few minutes.</p>}
      {mine && !running && status?.url && (
        <p className="text-xs text-muted-foreground">
          <a className="font-medium text-foreground hover:underline" href={status.url} target="_blank" rel="noreferrer">Open the preview</a>
          . Anyone with this link can read it, for seven days. The live site is unchanged.
        </p>
      )}
      {failed && <p className="text-xs text-destructive">The preview did not build. {status?.lastResult?.message ?? ''}</p>}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
