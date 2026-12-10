/**
 * Website layout — routed shell for the Zeus Group website's content.
 */

import { Outlet } from 'react-router-dom';
import { ModuleTabNav, TabNavItem } from '@/core/components/navigation/ModuleTabNav';
import { ModuleContentWrapper } from '@/shared/components/layout/ModuleContentWrapper';

const WEBSITE_TABS: TabNavItem[] = [
  { id: 'pages', label: 'Pages', path: '/website', icon: 'Globe', exact: true },
  { id: 'all', label: 'All content', path: '/website/content', icon: 'List' },
  { id: 'awaiting', label: 'Awaiting approval', path: '/website/awaiting', icon: 'Inbox' },
  { id: 'new', label: 'New content', path: '/website/new', icon: 'FilePlus' },
  { id: 'settings', label: 'Settings', path: '/website/settings', icon: 'Settings' },
];

export default function WebsiteLayout() {
  return (
    <div className="flex flex-col min-h-full">
      <ModuleTabNav
        title="Website"
        subtitle="Content for the public group website. A second person approves everything before it goes live."
        tabs={WEBSITE_TABS}
        accentColor="slate"
      />
      <ModuleContentWrapper>
        <Outlet />
      </ModuleContentWrapper>
    </div>
  );
}
