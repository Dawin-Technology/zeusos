/**
 * Website settings: publishing, the site details visitors see, who can edit and approve,
 * and where the site is served. Site details are ordinary content, so they go
 * through the same approval as everything else.
 */

import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import { Banner, EmptyStateV2 as EmptyState } from '@/shared/components/data-display';
import { useResilientSubscription } from '@/shared/hooks/useResilientSubscription';
import { WebsiteFormsPanel } from '../components/WebsiteFormsPanel';
import { WebsitePublishPanel } from '../components/WebsitePublishPanel';
import { WebsiteStatusBadge } from '../components/WebsiteStatusBadge';
import { subscribeToWebsiteContent } from '../services/websiteContentService';
import type { WebsiteContent } from '../types';

export default function WebsiteSettingsPage() {
  const [rows, setRows] = useState<WebsiteContent[] | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useResilientSubscription((health) => {
    let failed = false;
    return subscribeToWebsiteContent(
      (next) => {
        if (!failed) health.ok();
        setError(null);
        setRows(next);
      },
      (err) => {
        failed = true;
        setError(err);
        health.fail();
      },
    );
  }, []);

  const details = useMemo(() => (rows ?? []).filter((r) => r.type === 'settings'), [rows]);

  return (
    <div className="max-w-3xl space-y-8">
      <WebsitePublishPanel />

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Site details</h2>
            <p className="text-sm text-muted-foreground">Address, social links and registered names shown in the footer and on Contact. Changes need a second person's approval.</p>
          </div>
          <Button asChild variant="outline">
            <Link to="/website/new?type=settings"><Plus className="mr-1.5 h-4 w-4" />Add a detail</Link>
          </Button>
        </div>
        {error && <Banner tone="danger" title="Could not load site details" message={error.message} />}
        {rows === null && !error ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : details.length === 0 && !error ? (
          <EmptyState title="No site details yet" message="Add the address, social links and registered names." />
        ) : (
          <ul className="divide-y rounded-md border">
            {details.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <Link className="font-medium hover:underline" to={`/website/${r.id}`}>{r.title}</Link>
                <WebsiteStatusBadge item={r} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <WebsiteFormsPanel />

      <section className="space-y-1">
        <h2 className="text-base font-semibold">Who can edit and approve</h2>
        <p className="text-sm text-muted-foreground">
          Zeus Group (parent-org) staff edit and approve website content. Nobody can approve a version they worked on.
        </p>
      </section>
    </div>
  );
}
