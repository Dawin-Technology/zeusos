import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useModuleChrome } from '@/shared/stores/shellChromeStore';

interface TopBarCrumbProps {
  /** The organisation in view: "Zeus Group" or the brand's name. */
  root: string;
  /**
   * Shown when no module header is mounted (dashboards, list pages with their
   * own heading): the sidebar entry the route belongs to, if any.
   */
  fallbackTitle?: string;
}

/**
 * The module title, in the top bar. Hand-ported from DawinOS.
 *
 * It used to be a 56px row of its own under the top bar, below a second row of
 * Corporate pills; on a 13″ screen those rows and the tabs took a third of the
 * viewport before any work showed. The title is published by whichever
 * ModuleTabNav is mounted (shellChromeStore): the innermost one when module
 * headers nest, with the outer one as parent. On desktop this is the page's
 * <h1>: ModuleTabNav no longer renders one there.
 *
 * ZeusOS keeps the organisation in front of the title ("Zeus Digital ›
 * Media"), because the same route serves every brand and the crumb is where
 * the page says whose work it is showing.
 */
export function TopBarCrumb({ root, fallbackTitle }: TopBarCrumbProps) {
  const chrome = useModuleChrome();
  const title = chrome?.title ?? fallbackTitle;

  return (
    <div className="topbar-crumb" data-testid="topbar-crumb">
      {chrome?.backPath && (
        <Link
          to={chrome.backPath}
          className="topbar-crumb-back"
          title={chrome.backLabel ?? 'Back'}
          aria-label={chrome.backLabel ?? 'Back'}
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      )}
      <span className="topbar-crumb-root">{root}</span>
      {chrome?.parentTitle && (
        <>
          <ChevronRight className="topbar-crumb-sep h-3 w-3" aria-hidden="true" />
          <span className="topbar-crumb-parent">{chrome.parentTitle}</span>
        </>
      )}
      {title && (
        <>
          <ChevronRight className="topbar-crumb-sep h-3 w-3" aria-hidden="true" />
          {chrome ? (
            <h1 className="topbar-crumb-title">{title}</h1>
          ) : (
            <span className="topbar-crumb-title">{title}</span>
          )}
        </>
      )}
      {chrome?.subtitle && <span className="topbar-crumb-sub">{chrome.subtitle}</span>}
    </div>
  );
}

export default TopBarCrumb;
