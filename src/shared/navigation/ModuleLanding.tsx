/**
 * ModuleLanding — a module's index route.
 *
 * A module opens on the work, not on a dashboard: the tab this person used
 * last, or the module's work list the first time. `ModuleTabNav` records the
 * tab; this only reads it. Rendered inside `AuthGuard`, so the user is known.
 */

import { Navigate } from 'react-router-dom';
import { useAuth } from '@/shared/hooks';
import { recallTab, resolveModuleLanding } from './lastLocation';

interface ModuleLandingProps {
  /** The module's root path, e.g. `/hr`. */
  moduleKey: string;
  /** The work list to open when nothing is remembered. */
  fallback: string;
}

export function ModuleLanding({ moduleKey, fallback }: ModuleLandingProps) {
  const { user } = useAuth();
  const to = resolveModuleLanding(moduleKey, recallTab(user?.uid, moduleKey), fallback);
  return <Navigate to={to} replace />;
}
