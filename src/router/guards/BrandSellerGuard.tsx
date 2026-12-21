/**
 * BrandSellerGuard — the client list and "New client" routes
 * (ADR-2026-05-25 §2.Q2, DawinOS TECH-DEL-2026-0058).
 *
 * Admits the group AMs (as ParentOrgGuard does) and a brand's own account
 * directors (admin / owner / manager whose home organisation is the brand),
 * who then see and create only their brand's clients. The Cloud Function
 * `upsertClient` enforces the same through `assertClientCreator`.
 */
import { Navigate } from 'react-router-dom';
import { useCurrentDawinUser } from '@/core/settings';
import { resolveCommercialScope } from '@/core/settings/org-kind';
import { useAuth } from '@/shared/hooks';
import { FullPageLoader } from '@/shared/components/feedback/FullPageLoader';

export function BrandSellerGuard({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { dawinUser, isLoading } = useCurrentDawinUser();
  if (isLoading) return <FullPageLoader />;
  const scope = resolveCommercialScope(user?.email, dawinUser as Parameters<typeof resolveCommercialScope>[1]);
  if (scope.kind === 'none') return <Navigate to="/unauthorized" replace />;
  return <>{children}</>;
}

export default BrandSellerGuard;
