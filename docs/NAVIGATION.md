# Navigation (DawinOS port, 2026-12-13)

The shell's navigation, hand-ported from DawinOS onto the ZeusOS shell. Nothing here changes
**what** a person can reach: the sidebar manifest (`src/core/navigation/manifest.ts`, the three
org-kind variants), the org switcher, the Odd Gorilla "Isolated" badge, the route guards and the
route table are as they were. What changed is how much of the screen navigation takes and how
many clicks a known place costs.

## What changed

| Before | Now |
|---|---|
| Two-row top bar: breadcrumb + search, then a "Corporate" row of pills | One row: **Group** menu · module crumb · search · bell · rail door · quick-add · account |
| Module title in a row of its own under the bar, above the tabs | Title, subtitle and back link are a **crumb in the top bar**; the module header is tabs only on desktop |
| A sidebar entry always opened the module's first page | It reopens the **tab you used last** in that module |
| Switching organisation always went to the dashboard | It returns to the **page you last worked on under that organisation**, if its sidebar still lists it |
| Phone: hamburger drawer | Phone (≤640px): **bottom tab bar** (Home · Approve · Ask · Inbox · Modules) and an **All-modules sheet** |
| No notification bell in the live shell | Bell in the top bar (desktop and phone) |

On a 13″ screen the old chrome (two bar rows, the title row, the tabs) took about 190px before
any work showed; it is now about 95px.

## Pieces

| Piece | File | Notes |
|---|---|---|
| Group menu | `src/core/components/layout/GroupMenu.tsx` | Zeus Group's shared services (`CORPORATE_NAVIGATION` + `UTILITY_NAVIGATION`, filtered by access and role in `AppShell`) as one mega menu: a column per module, its pages under it, the `G <letter>` hint on the heading. Active while the route is one of its modules. |
| Mega menu | `src/core/components/navigation/MegaMenu.tsx` | Radix Popover: opens on hover (with intent delays) or click, closes on route change, arrow keys move between links. Also used by a module tab that sets `menu`. |
| Module crumb | `src/core/components/layout/TopBarCrumb.tsx`, `src/shared/stores/shellChromeStore.ts` | `ModuleTabNav` publishes `{ title, subtitle, backPath }`; the bar shows *organisation › title*. When module headers nest, the innermost (by document order) wins and the outer one is the parent. With no module header mounted it falls back to the sidebar entry's label. On desktop the crumb's title is the page's `<h1>`. |
| Module tabs | `src/core/components/navigation/ModuleTabNav.tsx` | Tabs only on desktop, `rightContent` at the end of the strip; below 1024px it keeps its own title row. New tab options: `search` (query-string tabs), `matchPaths` (a section head over sibling routes), `menu` (mega-menu columns). ←/→/Home/End move focus. `aria-current` now follows the strip's own match. |
| Last location | `src/shared/navigation/lastLocation.ts`, `ModuleLanding.tsx` | Per signed-in user, in `localStorage` (`zeusos-last-location`): the last tab per module (keyed by the path prefix the tabs share; never a record page) and the last page per organisation. Pure decisions (`resolveSidebarHref`, `resolveModuleLanding`, `resolveOrgLanding`, `navOwnsPath`) are unit-tested without a router. |
| Phone tab bar | `src/core/components/layout/MobileTabBar.tsx` | Approve / Ask / Inbox open the **context rail** at Actions / Ask / Messages with the rail's own counts; they are not new surfaces. |
| All-modules sheet | `src/core/components/layout/ModulesSheet.tsx` | The sidebar's own sections plus a Group block, as tiles. Built from the same resolved manifest, so it cannot offer what the sidebar would not. |
| Bell | `src/core/components/notifications/NotificationBell.tsx` | Count = unread among `bellNotices()`; opens `NotificationCenter`. |
| Styles | `src/shared/components/zeus-ui/nav.css` | Imported from `zeus-ui.css`. |

## Rules for new work

- **A module with tabs uses `ModuleTabNav`.** It gets the crumb and tab memory for free. Do not
  render a second page title above it on desktop.
- **A module's index route** that only redirects to its first tab should be
  `<ModuleLanding moduleKey="/x" fallback="/x/first" />`, so the URL `/x` reopens the last tab.
  Only when every tab shares the `/x` prefix (HR's tabs span `/hr` and `/performance`, so HR has
  no tab memory).
- **Nav items still come from the manifest.** The Group menu, the sheet and the command palette
  read the same lists the sidebar does; add an entry there, not in a component.
- **No floating corner surfaces.** The phone tab bar is the one fixed bottom element; the context
  rail and docked chats sit above it (`--mtabbar-h`).
- A remembered organisation page is honoured only when the *target* organisation's sidebar lists
  its first path segment. The route guards remain the authority on access.

## ZeusOS differences from DawinOS

- The organisation is the one selected in the switcher, not derived from the URL: brands share
  one set of routes, so there is no URL → subsidiary sync and no per-subsidiary path ownership.
- The org switcher and the account menu stay in the sidebar rail; quick-add stays in the bar.
- Module actions sit inline at the end of the tab strip instead of in a floating action group.
- The crumb leads with the organisation's name, because the same route serves every brand.

## Not ported (follow-ups)

- The "icon pills" top-navigation preference (`PillNav`) and DawinOS's own `SoftRail`.
- Favourites star on the crumb; the "This page" section hoisted into the rail.
- DawinOS's cross-subsidiary search changes in the command palette.
- Tab memory for HR (tabs span two roots) and `ModuleLanding` on modules whose index is a real
  page rather than a redirect.
- Removing the unmounted first-generation shell (`MainLayout`, `TopNavBar`, `UnifiedSidebar`,
  `GroupMegaMenu`, `GroupNavPills`): nothing routes to it.
- A few manifest icons have no entry in the icon map and render as blank circles in the rail and
  the sheet (Inbox, Pricing, Billing, Approvals). That predates this port.

## Tests

`src/shared/navigation/__tests__/{lastLocation,ModuleLanding}.test.*`,
`src/shared/stores/__tests__/shellChromeStore.test.ts`,
`src/core/components/layout/__tests__/{GroupMenu,TopBarCrumb,MobileTabBar,ModulesSheet}.test.tsx`,
`src/core/components/navigation/__tests__/ModuleTabNav.test.tsx`,
`src/core/components/notifications/__tests__/NotificationBell.test.tsx`.
