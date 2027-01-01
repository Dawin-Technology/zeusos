/** Turns publishing to the public address on or off. Turning it on asks first: from then on the site updates by itself. */

import { useState } from 'react';
import { Button } from '@/core/components/ui/button';
import { Banner } from '@/shared/components/data-display';
import { setWebsitePublishing } from '../services/websiteLaunchService';

export function WebsiteLaunchSwitch({ on }: { on: boolean | null }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = async (next: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await setWebsitePublishing(next);
      setConfirming(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-md border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-medium">Public website: {on === null ? 'loading…' : on ? 'on' : 'off'}</p>
          <p className="text-muted-foreground">
            {on
              ? 'Approved changes go to the public address by themselves, and the site updates every night.'
              : 'Nothing goes to the public address, even when content is approved. Draft previews still work.'}
            {' '}Only an admin can change this.
          </p>
        </div>
        {on === true && <Button type="button" variant="outline" disabled={busy} onClick={() => void change(false)}>Turn off</Button>}
        {on === false && !confirming && <Button type="button" variant="outline" onClick={() => setConfirming(true)}>Turn on</Button>}
      </div>
      {on === true && <p className="text-muted-foreground">Turning this off stops updates. It does not take down a site that is already public.</p>}
      {on === false && confirming && (
        <div className="space-y-2 border-t pt-2" role="group" aria-label="Confirm public website">
          <p>
            Anyone will be able to see the website. It goes public the next time content is approved, overnight, or when someone presses Publish now, as long as nothing on it is unfinished. No one is asked again.
          </p>
          <div className="flex gap-2">
            <Button type="button" disabled={busy} onClick={() => void change(true)}>Make the website public</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirming(false)}>Cancel</Button>
          </div>
        </div>
      )}
      {error && <Banner tone="danger" title="Could not change this" message={error} />}
    </div>
  );
}
