import { Badge } from '@/core/components/ui/badge';
import type { WebsiteContent } from '../types';

export function WebsiteStatusBadge({ item }: { item: Pick<WebsiteContent, 'status' | 'pendingVersionId'> }) {
  if (item.pendingVersionId) return <Badge variant="secondary">Awaiting approval</Badge>;
  if (item.status === 'published') return <Badge>Live</Badge>;
  if (item.status === 'unpublished') return <Badge variant="outline">Unpublished</Badge>;
  return <Badge variant="outline">Draft</Badge>;
}
