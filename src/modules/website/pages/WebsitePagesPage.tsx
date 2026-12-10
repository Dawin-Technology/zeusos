/**
 * The site's pages, each a twin of what is live: open one to see and change its sections.
 */

import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Banner } from '@/shared/components/data-display';
import { useResilientSubscription } from '@/shared/hooks/useResilientSubscription';
import { SITE_PAGES, templateIdFor } from '../constants/websiteSections';
import { WebsiteStatusBadge } from '../components/WebsiteStatusBadge';
import { subscribeToWebsiteContent } from '../services/websiteContentService';
import type { WebsiteContent } from '../types';

export default function WebsitePagesPage() {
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

  const byId = useMemo(() => new Map((rows ?? []).map((r) => [r.id, r])), [rows]);

  return (
    <div className="max-w-3xl space-y-4">
      <p className="text-sm text-muted-foreground">
        Each page is a list of sections, in the order visitors see them. A page keeps its current wording until a new layout is approved.
      </p>
      {error && <Banner tone="danger" title="Could not load the pages" message={error.message} />}
      <ul className="divide-y rounded-md border">
        {Object.entries(SITE_PAGES).map(([key, page]) => {
          const item = byId.get(templateIdFor(key));
          return (
            <li key={key} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
              <Link className="font-medium hover:underline" to={`/website/pages/${key}`}>{page.label}</Link>
              {item ? <WebsiteStatusBadge item={item} /> : <span className="text-xs text-muted-foreground">Default wording</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
