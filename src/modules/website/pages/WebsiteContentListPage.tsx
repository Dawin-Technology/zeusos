/**
 * Every piece of website content, or just what is awaiting approval.
 */

import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/core/components/ui/select';
import { Banner, EmptyStateV2 as EmptyState } from '@/shared/components/data-display';
import { useResilientSubscription } from '@/shared/hooks/useResilientSubscription';
import { COMPANY_LABELS, NEW_CONTENT_TYPES, CONTENT_TYPE_LABELS } from '../constants/contentFields';
import { WebsiteStatusBadge } from '../components/WebsiteStatusBadge';
import { subscribeToWebsiteContent } from '../services/websiteContentService';
import type { WebsiteContent } from '../types';

export default function WebsiteContentListPage({ awaiting = false }: { awaiting?: boolean }) {
  const [rows, setRows] = useState<WebsiteContent[] | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [type, setType] = useState('all');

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

  const shown = useMemo(
    () => (rows ?? []).filter((r) => (type === 'all' ? awaiting || r.type !== 'template' : r.type === type) && (!awaiting || r.pendingVersionId)),
    [rows, type, awaiting],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Select value={type} onValueChange={setType}>
          <SelectTrigger className="w-48" aria-label="Content type"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            {NEW_CONTENT_TYPES.map((t) => <SelectItem key={t} value={t}>{CONTENT_TYPE_LABELS[t]}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button asChild>
          <Link to="/website/new"><Plus className="mr-1.5 h-4 w-4" />New content</Link>
        </Button>
      </div>

      {error && <Banner tone="danger" title="Could not load website content" message={error.message} />}

      {rows === null && !error ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : shown.length === 0 && !error ? (
        <EmptyState
          title={awaiting ? 'Nothing is awaiting approval' : 'No website content yet'}
          message={awaiting ? 'Content submitted for approval appears here.' : 'Create the first item to start filling the site.'}
        />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr><th className="px-3 py-2 font-medium">Title</th><th className="px-3 py-2 font-medium">Type</th><th className="px-3 py-2 font-medium">Brand</th><th className="px-3 py-2 font-medium">Status</th></tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="px-3 py-2"><Link className="font-medium hover:underline" to={`/website/${r.id}`}>{r.title}</Link></td>
                  <td className="px-3 py-2">{CONTENT_TYPE_LABELS[r.type] ?? r.type}</td>
                  <td className="px-3 py-2">{COMPANY_LABELS[r.companyId] ?? r.companyId}</td>
                  <td className="px-3 py-2"><WebsiteStatusBadge item={r} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
