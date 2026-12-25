/**
 * ZeusOS Router Configuration
 *
 * Lean router for Phase 1.C-D. The construction/manufacturing route surface
 * (design-manager, inventory, manufacturing, cutlist-processor, fulfillment,
 * sales-orders, client-portal, crm, procurement, marketing, launch-pipeline,
 * customer-hub, whatsapp, gchat, messaging) was removed in Phase 1.C; the
 * advisory/investment subsidiary was removed in Phase 1.D (this is a
 * marketing consortium, not an advisory firm).
 *
 * Routes for the kept core modules (HR, Finance, Compliance, Strategy,
 * Market Intelligence, Intelligence Layer, Performance, Admin, Profile) are
 * wired here at the layout / landing-page level. Sub-page detail routes will
 * be re-added incrementally as Phase 3 (Campaign & Job Manager) and Phase 4
 * (Media / Production / Talent / Asset Library) land.
 */

import { Suspense } from 'react';
import {
  createBrowserRouter,
  RouterProvider,
  Outlet,
  Navigate,
} from 'react-router-dom';
import { FullPageLoader } from '@/shared/components/feedback/FullPageLoader';
import { ErrorBoundary } from '@/shared/components/feedback/ErrorBoundary';
import { AppShell } from '@/shared/components/layout/AppShell';
import { AuthGuard } from './guards/AuthGuard';
import { ModuleContentWrapper } from '@/shared/components/layout/ModuleContentWrapper';
import { lazyWithRetry } from '@/shared/utils/lazyWithRetry';

// ──────────────────────────────────────────────────────────────────────────
// Auth
// ──────────────────────────────────────────────────────────────────────────
const DashboardPage = lazyWithRetry(() => import('@/modules/dashboard/pages/DashboardPage'));
const LoginPage = lazyWithRetry(() => import('@/pages/auth/LoginPage'));
const ForgotPasswordPage = lazyWithRetry(() => import('@/pages/auth/ForgotPasswordPage'));
const ResetPasswordPage = lazyWithRetry(() => import('@/pages/auth/ResetPasswordPage'));
const VerifyEmailPage = lazyWithRetry(() => import('@/pages/auth/VerifyEmailPage'));
const AcceptInvitePage = lazyWithRetry(() => import('@/pages/auth/AcceptInvitePage'));

// ──────────────────────────────────────────────────────────────────────────
// Account Management — Phase 3.D commercial core (Clients, MSAs, SOWs,
// Change Orders, MasterJobs, IWO issuance, deliverable review, intake).
// Every route is wrapped in AMAccessGuard (RoleGuard requireGlobalRole
// admin/owner + requireOrgKind PARENT) — subsidiary principals see 403.
// ──────────────────────────────────────────────────────────────────────────
const AMAccessGuard = lazyWithRetry(() => import('@/modules/account-management/components/AMAccessGuard'));
const AMLayout = lazyWithRetry(() => import('@/modules/account-management/components/AMLayout'));
const AMClientsPage = lazyWithRetry(() => import('@/modules/account-management/pages/ClientsPage'));
const AMClientCreatePage = lazyWithRetry(() => import('@/modules/account-management/pages/ClientCreatePage'));
const AMClientDetailPage = lazyWithRetry(() => import('@/modules/account-management/pages/ClientDetailPage'));
const AMMSAEditorPage = lazyWithRetry(() => import('@/modules/account-management/pages/MSAEditorPage'));
const AMSOWEditorPage = lazyWithRetry(() => import('@/modules/account-management/pages/SOWEditorPage'));
const AMChangeOrderPage = lazyWithRetry(() => import('@/modules/account-management/pages/ChangeOrderPage'));
const AMMasterJobsPage = lazyWithRetry(() => import('@/modules/account-management/pages/MasterJobsPage'));
const AMMasterJobDetailPage = lazyWithRetry(() => import('@/modules/account-management/pages/MasterJobDetailPage'));
const AMReviewQueuePage = lazyWithRetry(() => import('@/modules/account-management/pages/DeliverableReviewQueuePage'));
const AMIntakeQueuePage = lazyWithRetry(() => import('@/modules/account-management/pages/IntakeQueuePage'));

// ──────────────────────────────────────────────────────────────────────────
// Billing — Phase 3.F (standalone slice)
// ──────────────────────────────────────────────────────────────────────────
const BillingLayout = lazyWithRetry(() => import('@/modules/billing/components/BillingLayout'));
const ClientInvoicesPage = lazyWithRetry(() => import('@/modules/billing/pages/ClientInvoicesPage'));
const ClientInvoiceDetailPage = lazyWithRetry(() => import('@/modules/billing/pages/ClientInvoiceDetailPage'));
const InterCompanyInvoicesPage = lazyWithRetry(() => import('@/modules/billing/pages/InterCompanyInvoicesPage'));
const GLAdapterStatusPage = lazyWithRetry(() => import('@/modules/billing/pages/GLAdapterStatusPage'));
const BillingAccessGuard = lazyWithRetry(() => import('@/modules/billing/guards/BillingAccessGuard'));

// AI Assistant
const AIAssistantPage = lazyWithRetry(() => import('@/pages/ai/AIAssistantPage'));

// MCP token-refresh proxy pairing
const MCPPairingPage = lazyWithRetry(() => import('@/pages/mcp/MCPPairingPage'));

// ──────────────────────────────────────────────────────────────────────────
// Pricing — Phase 3.C (Pricing engine + Quote builder).
// Pricing surface gated by the shared ParentOrgGuard (3.D unified the
// authority signature with Account-Management + Billing).
// ──────────────────────────────────────────────────────────────────────────
import { ModuleLanding } from '@/shared/navigation/ModuleLanding';
import { ParentOrgGuard } from '@/router/guards/ParentOrgGuard';
import { BrandAccessGuard } from '@/router/guards/BrandAccessGuard';
import { BrandSellerGuard } from '@/router/guards/BrandSellerGuard';
const RateCardsPage      = lazyWithRetry(() => import('@/modules/pricing/pages/RateCardsPage'));
const RateCardEditorPage = lazyWithRetry(() => import('@/modules/pricing/pages/RateCardEditorPage'));
const QuoteBuilderPage   = lazyWithRetry(() => import('@/modules/pricing/pages/QuoteBuilderPage'));

// ──────────────────────────────────────────────────────────────────────────
// Delivery — Phase 3.E (subsidiary workspace). Three-layer §7.4 boundary:
//   1. SubsidiaryDeliveryGuard rejects parent-org users (this file).
//   2. AppShell nav builder hides commercial routes for subsidiary users.
//   3. Firestore rules + Cloud Function auth checks block the API path.
// ──────────────────────────────────────────────────────────────────────────
import { SubsidiaryDeliveryGuard } from '@/modules/delivery';
const IWOInboxPage     = lazyWithRetry(() => import('@/modules/delivery/pages/IWOInboxPage'));
const IWOWorkspacePage = lazyWithRetry(() => import('@/modules/delivery/pages/IWOWorkspacePage'));
const EcdReviewPage    = lazyWithRetry(() => import('@/modules/delivery/pages/EcdReviewPage'));
const BurnAndSlaPage   = lazyWithRetry(() => import('@/modules/delivery/pages/BurnAndSlaPage'));
const IwoHealthPage    = lazyWithRetry(() => import('@/modules/reports/pages/IwoHealthPage'));
const MyTimeThisWeekPage = lazyWithRetry(() => import('@/modules/time-tracking/pages/MyTimeThisWeekPage'));
const TeamTimePage     = lazyWithRetry(() => import('@/modules/time-tracking/pages/TeamTimePage'));
// Phase 6.E — Daily Plan (DawinOS stream E port).
const MyDayPage        = lazyWithRetry(() => import('@/modules/intelligence-layer/daily-plan/pages/MyDayPage'));
const PlanTomorrowPage = lazyWithRetry(() => import('@/modules/intelligence-layer/daily-plan/pages/PlanTomorrowPage'));
// Memos (DawinOS stream G port) — written decision records.
const MemosLayout      = lazyWithRetry(() => import('@/modules/memos/components/MemosLayout'));
const MemoRegisterPage = lazyWithRetry(() => import('@/modules/memos/pages/MemoRegisterPage'));
const MemoEditorPage   = lazyWithRetry(() => import('@/modules/memos/pages/MemoEditorPage'));
const MemoDetailPage   = lazyWithRetry(() => import('@/modules/memos/pages/MemoDetailPage'));
// Website CMS (DawinOS port) — content for the public Zeus Group website.
const WebsiteLayout            = lazyWithRetry(() => import('@/modules/website/components/WebsiteLayout'));
const WebsitePagesPage         = lazyWithRetry(() => import('@/modules/website/pages/WebsitePagesPage'));
const WebsitePageEditorPage    = lazyWithRetry(() => import('@/modules/website/pages/WebsitePageEditorPage'));
const WebsiteContentListPage   = lazyWithRetry(() => import('@/modules/website/pages/WebsiteContentListPage'));
const WebsiteContentEditorPage = lazyWithRetry(() => import('@/modules/website/pages/WebsiteContentEditorPage'));
const WebsiteSettingsPage      = lazyWithRetry(() => import('@/modules/website/pages/WebsiteSettingsPage'));
// Careers (DawinOS port) — positions HR opens, their website adverts, applications.
const JobPositionsPage      = lazyWithRetry(() => import('@/modules/hr-central/careers/pages/JobPositionsPage'));
const JobPositionDetailPage = lazyWithRetry(() => import('@/modules/hr-central/careers/pages/JobPositionDetailPage'));
const JobApplicationsPage   = lazyWithRetry(() => import('@/modules/hr-central/careers/pages/JobApplicationsPage'));
// AI usage & cost (DawinOS stream D port) — the ledger's rollups and the spend policy.
const AiUsagePage      = lazyWithRetry(() => import('@/modules/admin/pages/AiUsagePage'));
// Approvals — port stream F. Unified inbox over the existing approval
// callables (ECD rungs, acceptInternal, approveSow, change orders, supplier
// invoices). Dual-scope like /time/team; no org-kind guard.
const ApprovalsInboxPage = lazyWithRetry(() => import('@/modules/approvals/pages/ApprovalsInboxPage'));
// Settings → Approval routing (routing v2): the KES signature ladder for
// supplier spend. Parent-org admins only.
const ApprovalRoutingSettingsPage = lazyWithRetry(() => import('@/modules/approvals/pages/ApprovalRoutingSettingsPage'));

// ──────────────────────────────────────────────────────────────────────────
// Traffic — Phase 6.UI.B (parent-org only; ParentOrgGuard wraps the layout).
// Routing queue + brand-proposal cards consuming the routeBrand callable.
// ──────────────────────────────────────────────────────────────────────────
const TrafficLayout      = lazyWithRetry(() =>
  import('@/modules/traffic').then(m => ({ default: m.TrafficLayout }))
);
const RoutingQueuePage   = lazyWithRetry(() => import('@/modules/traffic/pages/RoutingQueuePage'));
const ActiveIwosPage     = lazyWithRetry(() => import('@/modules/traffic/pages/ActiveIwosPage'));
const BrandCapacityPage  = lazyWithRetry(() => import('@/modules/traffic/pages/BrandCapacityPage'));
const OverrideLogPage    = lazyWithRetry(() => import('@/modules/traffic/pages/OverrideLogPage'));

// ──────────────────────────────────────────────────────────────────────────
// Media Plan & Buying — Phase 4
// ──────────────────────────────────────────────────────────────────────────
const MediaPlansListPage     = lazyWithRetry(() => import('@/modules/media/pages/MediaPlansListPage'));
const MediaPlanCreatePage    = lazyWithRetry(() => import('@/modules/media/pages/MediaPlanCreatePage'));
const MediaPlanDetailPage    = lazyWithRetry(() => import('@/modules/media/pages/MediaPlanDetailPage'));
const MediaPlanActualsPage   = lazyWithRetry(() => import('@/modules/media/pages/MediaPlanActualsPage'));
const PostCampaignReportPage = lazyWithRetry(() => import('@/modules/media/pages/PostCampaignReportPage'));

// ──────────────────────────────────────────────────────────────────────────
// Production — Phase 4
// ──────────────────────────────────────────────────────────────────────────
const ProductionBoardPage      = lazyWithRetry(() => import('@/modules/production/pages/ProductionBoardPage'));
const ProductionJobCreatePage  = lazyWithRetry(() => import('@/modules/production/pages/ProductionJobCreatePage'));
const ProductionJobDetailPage  = lazyWithRetry(() => import('@/modules/production/pages/ProductionJobDetailPage'));

// ──────────────────────────────────────────────────────────────────────────
// Talent Roster — Phase 4
// ──────────────────────────────────────────────────────────────────────────
const TalentRosterPage       = lazyWithRetry(() => import('@/modules/talent/pages/TalentRosterPage'));
const TalentCreatePage       = lazyWithRetry(() => import('@/modules/talent/pages/TalentCreatePage'));
const TalentContractsRedirect = lazyWithRetry(() => import('@/modules/talent/pages/TalentContractsRedirect'));
const TalentProfilePage      = lazyWithRetry(() => import('@/modules/talent/pages/TalentProfilePage'));
const TalentInvoicesPage     = lazyWithRetry(() => import('@/modules/talent/pages/TalentInvoicesPage'));

// ──────────────────────────────────────────────────────────────────────────
// Procurement — Phase 4.1 (parent-org-only viewer for POs + JEs)
// ──────────────────────────────────────────────────────────────────────────
const PurchaseOrdersListPage  = lazyWithRetry(() => import('@/modules/procurement/pages/PurchaseOrdersListPage'));
const PurchaseOrderCreatePage = lazyWithRetry(() => import('@/modules/procurement/pages/PurchaseOrderCreatePage'));
const PurchaseOrderDetailPage = lazyWithRetry(() => import('@/modules/procurement/pages/PurchaseOrderDetailPage'));
const JournalEntriesListPage  = lazyWithRetry(() => import('@/modules/procurement/pages/JournalEntriesListPage'));
const JournalEntryDetailPage  = lazyWithRetry(() => import('@/modules/procurement/pages/JournalEntryDetailPage'));

// ──────────────────────────────────────────────────────────────────────────
// Suppliers — Phase 4 (shared directory of external 3rd-party vendors)
// ──────────────────────────────────────────────────────────────────────────
const SuppliersListPage    = lazyWithRetry(() => import('@/modules/suppliers/pages/SuppliersListPage'));
const SupplierDetailPage   = lazyWithRetry(() => import('@/modules/suppliers/pages/SupplierDetailPage'));
const SupplierCreatePage   = lazyWithRetry(() => import('@/modules/suppliers/pages/SupplierCreatePage'));
const SupplierEditPage     = lazyWithRetry(() => import('@/modules/suppliers/pages/SupplierEditPage'));

// ──────────────────────────────────────────────────────────────────────────
// CRM — sales pipeline (parent-org only)
// ──────────────────────────────────────────────────────────────────────────
const LeadsListPage      = lazyWithRetry(() => import('@/modules/crm/pages/LeadsListPage'));
const LeadDetailPage     = lazyWithRetry(() => import('@/modules/crm/pages/LeadDetailPage'));
const LeadCreatePage     = lazyWithRetry(() => import('@/modules/crm/pages/LeadCreatePage'));
const PipelineKanbanPage = lazyWithRetry(() => import('@/modules/crm/pages/PipelineKanbanPage'));

// ──────────────────────────────────────────────────────────────────────────
// Asset Library — Phase 4 P1
// ──────────────────────────────────────────────────────────────────────────
const AssetLibraryListPage  = lazyWithRetry(() => import('@/modules/asset-library/pages/AssetLibraryListPage'));
const AssetDetailPage       = lazyWithRetry(() => import('@/modules/asset-library/pages/AssetDetailPage'));
const AssetUploadPage       = lazyWithRetry(() => import('@/modules/asset-library/pages/AssetUploadPage'));
const AssetEditPage         = lazyWithRetry(() => import('@/modules/asset-library/pages/AssetEditPage'));
const CollectionsPage       = lazyWithRetry(() => import('@/modules/asset-library/pages/CollectionsPage'));
const CollectionDetailPage  = lazyWithRetry(() => import('@/modules/asset-library/pages/CollectionDetailPage'));

// Public share-link viewer (mounted OUTSIDE the AuthGuard).
const SharedAssetPage       = lazyWithRetry(() => import('@/modules/asset-library/pages/SharedAssetPage'));

// Public legal pages (Meta App Review surface)
const PrivacyPolicyPage = lazyWithRetry(() => import('@/pages/legal/PrivacyPolicyPage'));

// ──────────────────────────────────────────────────────────────────────────
// HR
// ──────────────────────────────────────────────────────────────────────────
const HRLayout = lazyWithRetry(() => import('@/modules/hr/components/HRLayout'));
const EmployeeListPage = lazyWithRetry(() => import('@/pages/hr/EmployeeListPage'));
const EmployeeCreatePage = lazyWithRetry(() => import('@/pages/hr/EmployeeCreatePage'));
const EmployeeDetailPage = lazyWithRetry(() => import('@/pages/hr/EmployeeDetailPage'));
const EmployeeEditPage = lazyWithRetry(() => import('@/pages/hr/EmployeeEditPage'));
const LeaveManagementPage = lazyWithRetry(() => import('@/pages/hr/LeaveManagementPage'));
const LeaveRequestFormPage = lazyWithRetry(() => import('@/pages/hr/LeaveRequestFormPage'));
const PayrollPage = lazyWithRetry(() => import('@/pages/hr/PayrollPage'));
const PayrollBatchListPage = lazyWithRetry(() => import('@/pages/hr/PayrollBatchListPage'));
const PayrollBatchDetailPage = lazyWithRetry(() => import('@/pages/hr/PayrollBatchDetailPage'));
const MonthlyPayrollRunDetailPage = lazyWithRetry(() => import('@/pages/hr/MonthlyPayrollRunDetailPage'));
const OrgStructurePage = lazyWithRetry(() => import('@/pages/hr/OrgStructurePage'));

// Phase 6.UI.A — Role Profile + Role Assignment admin (PR 6). All
// three pages wrap in ParentOrgGuard at the route level.
const RoleProfilesListPage  = lazyWithRetry(() => import('@/modules/hr-central/role-profiles/pages/RoleProfilesListPage'));
const RoleProfileDetailPage = lazyWithRetry(() => import('@/modules/hr-central/role-profiles/pages/RoleProfileDetailPage'));
const RoleAssignmentsListPage = lazyWithRetry(() => import('@/modules/hr-central/role-profiles/pages/RoleAssignmentsListPage'));

// ADR-2026-05-25 §2.Q4 — Conflict firewall breach-risks feed.
const BreachRisksPage = lazyWithRetry(() => import('@/modules/conflict-firewall/pages/BreachRisksPage'));

// Performance
const PerformanceLayout = lazyWithRetry(() => import('@/modules/hr-central/performance/components/PerformanceLayout'));
const GoalListPage = lazyWithRetry(() => import('@/pages/performance/GoalListPage'));
const ReviewListPage = lazyWithRetry(() => import('@/pages/performance/ReviewListPage'));
const CompetencyListPage = lazyWithRetry(() => import('@/pages/performance/CompetencyListPage'));
const DevelopmentPlanListPage = lazyWithRetry(() => import('@/pages/performance/DevelopmentPlanListPage'));
const TrainingCatalogPage = lazyWithRetry(() => import('@/pages/performance/TrainingCatalogPage'));

// ──────────────────────────────────────────────────────────────────────────
// Finance — landing pages only; KPI / sub-page re-wiring deferred
// ──────────────────────────────────────────────────────────────────────────
const FinanceLayout = lazyWithRetry(() => import('@/modules/finance/components/FinanceLayout'));
const FinanceOverviewPage = lazyWithRetry(() => import('@/modules/finance/pages/FinanceOverviewPage'));
const FinanceCashFlowPage = lazyWithRetry(() => import('@/modules/finance/pages/CashFlowPage'));
const CashForecastLandingPage = lazyWithRetry(() => import('@/modules/finance/pages/CashForecastLandingPage'));
const FinanceOperationsLanding = lazyWithRetry(() => import('@/modules/finance/pages/OperationsLandingPage'));
const FinanceReportsLanding = lazyWithRetry(() => import('@/modules/finance/pages/ReportsLandingPage'));
const FinanceSettingsLanding = lazyWithRetry(() => import('@/modules/finance/pages/SettingsLandingPage'));
const CFOBriefingPage = lazyWithRetry(() => import('@/modules/finance/pages/CFOBriefingPage'));
const SpendPlanPage = lazyWithRetry(() => import('@/modules/finance/pages/SpendPlanPage'));
const ExpenditureQueuePage = lazyWithRetry(() => import('@/modules/finance/pages/ExpenditureQueuePage'));

// ──────────────────────────────────────────────────────────────────────────
// Compliance
// ──────────────────────────────────────────────────────────────────────────
const ComplianceLayout = lazyWithRetry(() =>
  import('@/modules/compliance/components/ComplianceLayout').then(m => ({ default: m.ComplianceLayout }))
);
const ComplianceDashboardPage = lazyWithRetry(() =>
  import('@/modules/compliance/pages/ComplianceDashboardPage').then(m => ({ default: m.ComplianceDashboardPage }))
);
const DocumentRegistryPage = lazyWithRetry(() =>
  import('@/modules/compliance/pages/DocumentRegistryPage').then(m => ({ default: m.DocumentRegistryPage }))
);
const ObligationsPage = lazyWithRetry(() =>
  import('@/modules/compliance/pages/ObligationsPage').then(m => ({ default: m.ObligationsPage }))
);
const RegulatoryChangesPage = lazyWithRetry(() =>
  import('@/modules/compliance/pages/RegulatoryChangesPage').then(m => ({ default: m.RegulatoryChangesPage }))
);

// ──────────────────────────────────────────────────────────────────────────
// Market Intelligence + Intelligence Layer
// ──────────────────────────────────────────────────────────────────────────
const MarketIntelLayout = lazyWithRetry(() => import('@/modules/intelligence/components/MarketIntelLayout'));
const MarketCompetitorListPage = lazyWithRetry(() => import('@/modules/intelligence/pages/CompetitorListPage'));
const MarketNewsFeedPage = lazyWithRetry(() => import('@/modules/intelligence/pages/NewsFeedPage'));
const MarketAnalysisPage = lazyWithRetry(() => import('@/modules/intelligence/pages/MarketAnalysisPage'));
const MarketInsightsPage = lazyWithRetry(() => import('@/modules/intelligence/pages/InsightsPage'));
const MarketTopicTrackingPage = lazyWithRetry(() => import('@/modules/intelligence/pages/TopicTrackingPage'));
const MarketIntelScanPage = lazyWithRetry(() =>
  import('@/modules/intelligence/pages/MarketIntelligenceScanPage').then(m => ({ default: m.MarketIntelligenceScanPage }))
);
const MarketSocialIntelligencePage = lazyWithRetry(() => import('@/modules/intelligence/pages/SocialIntelligencePage'));

const IntelligenceLayout = lazyWithRetry(() => import('@/modules/intelligence-layer/components/IntelligenceLayout'));
const IntelligenceLayerDashboard = lazyWithRetry(() => import('@/modules/intelligence-layer/pages/IntelligenceLayerDashboardPage'));
const IntelligenceAdminPage = lazyWithRetry(() => import('@/modules/intelligence-layer/pages/IntelligenceAdminPage'));
const EmployeeTaskInboxPage = lazyWithRetry(() => import('@/modules/intelligence-layer/pages/EmployeeTaskInboxPage'));
const ManagerDashboardPage = lazyWithRetry(() => import('@/modules/intelligence-layer/pages/ManagerDashboardPage'));
const BusinessMemoryPage = lazyWithRetry(() => import('@/modules/intelligence-layer/pages/BusinessMemoryPage'));
const CommsLayout = lazyWithRetry(() => import('@/modules/messaging/pages/CommsLayout'));
const TeamChatPage = lazyWithRetry(() => import('@/modules/messaging/pages/TeamChatPage'));
const MessagingSettingsPage = lazyWithRetry(() => import('@/modules/messaging/pages/MessagingSettingsPage'));
const WhatsAppHubPage = lazyWithRetry(() => import('@/modules/messaging/pages/WhatsAppHubPage'));
const UnifiedInboxPage = lazyWithRetry(() => import('@/modules/messaging/pages/UnifiedInboxPage'));
const WATemplatesPage = lazyWithRetry(() => import('@/modules/messaging/pages/WATemplatesPage'));
const BroadcastsPage = lazyWithRetry(() => import('@/modules/messaging/pages/BroadcastsPage'));

// ──────────────────────────────────────────────────────────────────────────
// Strategy
// ──────────────────────────────────────────────────────────────────────────
const StrategyLayout = lazyWithRetry(() => import('@/modules/strategy/layouts/DashboardLayout'));
const ExecutiveDashboard = lazyWithRetry(() =>
  import('@/modules/strategy/pages/ExecutiveDashboard').then(m => ({ default: m.ExecutiveDashboard }))
);
const StrategyOverview = lazyWithRetry(() =>
  import('@/modules/strategy/pages/StrategyOverview').then(m => ({ default: m.StrategyOverview }))
);
const OKRDashboard = lazyWithRetry(() =>
  import('@/modules/strategy/pages/OKRDashboard').then(m => ({ default: m.OKRDashboard }))
);
const KPILayout = lazyWithRetry(() => import('@/modules/strategy/components/kpi/KPILayout'));
const PerformanceDeepDive = lazyWithRetry(() =>
  import('@/modules/strategy/pages/PerformanceDeepDive').then(m => ({ default: m.PerformanceDeepDive }))
);
const KPIOverviewPage = lazyWithRetry(() => import('@/modules/strategy/pages/KPIOverviewPage'));
const KPILibraryPage = lazyWithRetry(() => import('@/modules/strategy/pages/KPILibraryPage'));
const KPIActivePage = lazyWithRetry(() => import('@/modules/strategy/pages/KPIActivePage'));
const KPIScorecardsPage = lazyWithRetry(() => import('@/modules/strategy/pages/KPIScorecardsPage'));
const KpiDetailPage = lazyWithRetry(() =>
  import('@/modules/strategy/pages/KpiDetailPage').then(m => ({ default: m.KpiDetailPage }))
);
const ScorecardDetailPage = lazyWithRetry(() =>
  import('@/modules/strategy/pages/ScorecardDetailPage').then(m => ({ default: m.ScorecardDetailPage }))
);
const ObjectiveDetailPage = lazyWithRetry(() =>
  import('@/modules/strategy/pages/ObjectiveDetailPage').then(m => ({ default: m.ObjectiveDetailPage }))
);
const ExperimentsPage = lazyWithRetry(() =>
  import('@/modules/strategy/pages/ExperimentsPage').then(m => ({ default: m.ExperimentsPage }))
);
const OptionsAnalysisPage = lazyWithRetry(() =>
  import('@/modules/strategy/pages/OptionsAnalysisPage').then(m => ({ default: m.OptionsAnalysisPage }))
);
const StrategyAssistantPage = lazyWithRetry(() =>
  import('@/modules/strategy/pages/StrategyAssistantPage').then(m => ({ default: m.StrategyAssistantPage }))
);

// ──────────────────────────────────────────────────────────────────────────
// Profile + Admin
// ──────────────────────────────────────────────────────────────────────────
const ProfilePage = lazyWithRetry(() => import('@/pages/profile/ProfilePage'));
const NotificationSettingsPage = lazyWithRetry(() => import('@/pages/profile/NotificationSettingsPage'));
const AppearanceSettingsPage = lazyWithRetry(() => import('@/pages/profile/AppearanceSettingsPage'));
const SettingsPage = lazyWithRetry(() => import('@/app/pages/SettingsPage'));
const UserManagementPage = lazyWithRetry(() => import('@/pages/admin/UserManagementPage'));
const UserDetailPage = lazyWithRetry(() => import('@/pages/admin/UserDetailPage'));
const RoleManagementPage = lazyWithRetry(() => import('@/pages/admin/RoleManagementPage'));
const AuditLogPage = lazyWithRetry(() => import('@/pages/admin/AuditLogPage'));
const DesignSystemPage = lazyWithRetry(() => import('@/pages/admin/DesignSystemPage'));
const ServiceCredentialsPage = lazyWithRetry(() => import('@/modules/admin/pages/ServiceCredentialsPage'));

// ──────────────────────────────────────────────────────────────────────────
// Error pages
// ──────────────────────────────────────────────────────────────────────────
const NotFoundPage = lazyWithRetry(() => import('@/pages/errors/NotFoundPage'));
const UnauthorizedPage = lazyWithRetry(() => import('@/pages/errors/UnauthorizedPage'));
const OfflinePage = lazyWithRetry(() => import('@/pages/errors/OfflinePage'));

// ──────────────────────────────────────────────────────────────────────────
const PageWrapper = ({ children }: { children: React.ReactNode }) => (
  <Suspense fallback={<FullPageLoader />}>
    <ErrorBoundary>{children}</ErrorBoundary>
  </Suspense>
);

export const router = createBrowserRouter([
  // Public auth routes
  {
    path: '/auth',
    children: [
      { path: 'login',           element: <PageWrapper><LoginPage /></PageWrapper> },
      { path: 'forgot-password', element: <PageWrapper><ForgotPasswordPage /></PageWrapper> },
      { path: 'reset-password',  element: <PageWrapper><ResetPasswordPage /></PageWrapper> },
      { path: 'verify-email',    element: <PageWrapper><VerifyEmailPage /></PageWrapper> },
    ],
  },
  { path: '/login', element: <Navigate to="/auth/login" replace /> },
  // Public invite-acceptance landing page. Signed-out users arriving from a
  // shared invite link see context + a Google sign-in button; after sign-in
  // GlobalContext's auth listener runs processNewUserInvite and matches the
  // pending invite by email.
  { path: '/accept-invite', element: <PageWrapper><AcceptInvitePage /></PageWrapper> },
  { path: '/privacy', element: <PageWrapper><PrivacyPolicyPage /></PageWrapper> },
  { path: '/mcp/pair', element: <PageWrapper><MCPPairingPage /></PageWrapper> },
  // Phase 5.C — public asset/collection share viewer. The resolver
  // Cloud Function validates the token; the page lives outside the
  // AuthGuard so clients can open it without a Zeus login.
  { path: '/share/:token', element: <PageWrapper><SharedAssetPage /></PageWrapper> },

  // Authenticated app shell
  {
    path: '/',
    element: (
      <AuthGuard>
        <AppShell><Outlet /></AppShell>
      </AuthGuard>
    ),
    children: [
      { index: true, element: <PageWrapper><DashboardPage /></PageWrapper> },
      { path: 'dashboard', element: <Navigate to="/strategy" replace /> },

      // Account Management — Phase 3.D commercial core.
      // ADR-2026-05-25 §2.Q2 (UI layer 4.3) — the client list and
      // "New client" use BrandSellerGuard: group AMs see every client, a
      // brand's own AD sees and creates only that brand's (TECH-DEL-2026-0058);
      // per-client detail routes use BrandAccessGuard,
      // which accepts PARENT principals OR the home brand AD of the
      // client. Routes that key on a master_job resolve clientId via
      // `master_jobs/{id}.clientId`.
      { path: 'clients',                                                        element: <PageWrapper><BrandSellerGuard><AMClientsPage /></BrandSellerGuard></PageWrapper> },
      { path: 'clients/new',                                                    element: <PageWrapper><BrandSellerGuard><AMClientCreatePage /></BrandSellerGuard></PageWrapper> },
      { path: 'clients/:clientId',                                              element: <PageWrapper><BrandAccessGuard><AMClientDetailPage /></BrandAccessGuard></PageWrapper> },
      { path: 'clients/:clientId/msas/new',                                     element: <PageWrapper><BrandAccessGuard><AMMSAEditorPage /></BrandAccessGuard></PageWrapper> },
      { path: 'clients/:clientId/msas/:msaId',                                  element: <PageWrapper><BrandAccessGuard><AMMSAEditorPage /></BrandAccessGuard></PageWrapper> },
      { path: 'clients/:clientId/msas/:msaId/sows/new',                         element: <PageWrapper><BrandAccessGuard><AMSOWEditorPage /></BrandAccessGuard></PageWrapper> },
      { path: 'clients/:clientId/msas/:msaId/sows/:sowId',                      element: <PageWrapper><BrandAccessGuard><AMSOWEditorPage /></BrandAccessGuard></PageWrapper> },
      { path: 'clients/:clientId/msas/:msaId/sows/:sowId/change-orders/new',    element: <PageWrapper><BrandAccessGuard><AMChangeOrderPage /></BrandAccessGuard></PageWrapper> },
      { path: 'clients/:clientId/msas/:msaId/sows/:sowId/change-orders/:coId',  element: <PageWrapper><BrandAccessGuard><AMChangeOrderPage /></BrandAccessGuard></PageWrapper> },
      { path: 'master-jobs',                                                    element: <PageWrapper><AMAccessGuard><AMMasterJobsPage /></AMAccessGuard></PageWrapper> },
      { path: 'master-jobs/:masterJobId',                                       element: <PageWrapper><BrandAccessGuard clientIdParam="masterJobId" resolveVia="master_jobs"><AMMasterJobDetailPage /></BrandAccessGuard></PageWrapper> },
      {
        path: 'account-mgmt',
        element: (
          <PageWrapper>
            <AMAccessGuard>
              <AMLayout />
            </AMAccessGuard>
          </PageWrapper>
        ),
        children: [
          { index: true,     element: <Navigate to="reviews" replace /> },
          { path: 'reviews', element: <AMReviewQueuePage /> },
          { path: 'intake',  element: <AMIntakeQueuePage /> },
        ],
      },

      // AI Assistant
      { path: 'ai-assistant', element: <PageWrapper><ModuleContentWrapper><AIAssistantPage /></ModuleContentWrapper></PageWrapper> },

      // HR
      {
        path: 'hr',
        element: <PageWrapper><HRLayout /></PageWrapper>,
        children: [
          { index: true,                     element: <ModuleLanding moduleKey="/hr" fallback="/hr/employees" /> },
          { path: 'employees',               element: <EmployeeListPage /> },
          // Writing a record and all of leave are HR's (parent-org), like the rules.
          { path: 'employees/new',           element: <ParentOrgGuard><EmployeeCreatePage /></ParentOrgGuard> },
          { path: 'employees/:employeeId',   element: <EmployeeDetailPage /> },
          { path: 'employees/:employeeId/edit', element: <ParentOrgGuard><EmployeeEditPage /></ParentOrgGuard> },
          { path: 'leave',                   element: <ParentOrgGuard><LeaveManagementPage /></ParentOrgGuard> },
          { path: 'leave/new',               element: <ParentOrgGuard><LeaveRequestFormPage /></ParentOrgGuard> },
          // Payroll is HR's and finance's; the rules refuse anyone else.
          { path: 'payroll',                 element: <PayrollPage /> },
          { path: 'payroll/batches',         element: <PayrollBatchListPage /> },
          { path: 'payroll/batches/:batchId', element: <PayrollBatchDetailPage /> },
          { path: 'payroll/monthly-runs/:runId', element: <MonthlyPayrollRunDetailPage /> },
          { path: 'org-structure',           element: <OrgStructurePage /> },
          // Phase 6.UI.A — Role Profile + Role Assignment admin (PR 6).
          { path: 'role-profiles',                  element: <ParentOrgGuard><RoleProfilesListPage /></ParentOrgGuard> },
          { path: 'role-profiles/:id',              element: <ParentOrgGuard><RoleProfileDetailPage /></ParentOrgGuard> },
          { path: 'role-assignments',               element: <ParentOrgGuard><RoleAssignmentsListPage /></ParentOrgGuard> },
          // Careers (DawinOS port) — parent-org only, like the callables and rules.
          { path: 'positions',                      element: <ParentOrgGuard><JobPositionsPage /></ParentOrgGuard> },
          { path: 'positions/new',                  element: <ParentOrgGuard><JobPositionDetailPage /></ParentOrgGuard> },
          { path: 'positions/:positionId',          element: <ParentOrgGuard><JobPositionDetailPage /></ParentOrgGuard> },
          { path: 'applications',                   element: <ParentOrgGuard><JobApplicationsPage /></ParentOrgGuard> },
        ],
      },

      // Performance
      {
        path: 'performance',
        element: <PageWrapper><PerformanceLayout /></PageWrapper>,
        children: [
          { index: true,                element: <Navigate to="goals" replace /> },
          { path: 'goals',              element: <GoalListPage /> },
          { path: 'reviews',            element: <ReviewListPage /> },
          { path: 'competencies',       element: <CompetencyListPage /> },
          { path: 'development-plans', element: <DevelopmentPlanListPage /> },
          { path: 'training',           element: <TrainingCatalogPage /> },
        ],
      },

      // Finance
      {
        path: 'finance',
        element: <PageWrapper><FinanceLayout /></PageWrapper>,
        children: [
          { index: true,                  element: <FinanceOverviewPage /> },
          { path: 'overview',             element: <FinanceOverviewPage /> },
          { path: 'cash',                 element: <FinanceCashFlowPage /> },
          { path: 'cash-forecast',        element: <CashForecastLandingPage /> },
          { path: 'operations',           element: <FinanceOperationsLanding /> },
          { path: 'reports',              element: <FinanceReportsLanding /> },
          { path: 'settings',             element: <FinanceSettingsLanding /> },
          { path: 'cfo-briefing',         element: <CFOBriefingPage /> },
          { path: 'spend-plan',           element: <SpendPlanPage /> },
          { path: 'expenditure-queue',    element: <ExpenditureQueuePage /> },
        ],
      },

      // Billing — Phase 3.F standalone slice. The composite
      // BillingAccessGuard enforces admin/owner + (today) BILLING_ADMIN
      // scope approximation; Phase 3.A.5 turns the scope check into a
      // real grant lookup and adds the org-kind === 'PARENT' assertion.
      {
        path: 'billing',
        element: (
          <PageWrapper>
            <BillingAccessGuard>
              <BillingLayout />
            </BillingAccessGuard>
          </PageWrapper>
        ),
        children: [
          { index: true,                              element: <ModuleLanding moduleKey="/billing" fallback="/billing/client-invoices" /> },
          { path: 'client-invoices',                  element: <ClientInvoicesPage /> },
          { path: 'client-invoices/:invoiceId',       element: <ClientInvoiceDetailPage /> },
          { path: 'intercompany',                     element: <InterCompanyInvoicesPage /> },
          { path: 'gl-status',                        element: <GLAdapterStatusPage /> },
        ],
      },

      // Compliance
      {
        path: 'compliance',
        element: <PageWrapper><ComplianceLayout /></PageWrapper>,
        children: [
          { index: true,            element: <ComplianceDashboardPage /> },
          { path: 'documents',      element: <DocumentRegistryPage /> },
          { path: 'obligations',    element: <ObligationsPage /> },
          { path: 'regulatory',     element: <RegulatoryChangesPage /> },
        ],
      },

      // Market Intelligence
      {
        path: 'market-intel',
        element: <PageWrapper><MarketIntelLayout /></PageWrapper>,
        children: [
          { index: true,            element: <ModuleLanding moduleKey="/market-intel" fallback="/market-intel/competitors" /> },
          { path: 'competitors',    element: <MarketCompetitorListPage /> },
          { path: 'news',           element: <MarketNewsFeedPage /> },
          { path: 'market',         element: <MarketAnalysisPage /> },
          { path: 'insights',       element: <MarketInsightsPage /> },
          { path: 'topics',         element: <MarketTopicTrackingPage /> },
          { path: 'social',         element: <MarketSocialIntelligencePage /> },
          { path: 'ai-scan',        element: <MarketIntelScanPage /> },
        ],
      },

      // Pricing — Phase 3.C, gated by ParentOrgGuard (3.D unification).
      { path: 'pricing',                       element: <Navigate to="/pricing/rate-cards" replace /> },
      { path: 'pricing/rate-cards',            element: <PageWrapper><ParentOrgGuard><RateCardsPage /></ParentOrgGuard></PageWrapper> },
      { path: 'pricing/rate-cards/:id',        element: <PageWrapper><ParentOrgGuard><RateCardEditorPage /></ParentOrgGuard></PageWrapper> },
      { path: 'pricing/quotes/:id',            element: <PageWrapper><ParentOrgGuard><QuoteBuilderPage /></ParentOrgGuard></PageWrapper> },
      { path: 'pricing/quotes/new',            element: <PageWrapper><ParentOrgGuard><QuoteBuilderPage /></ParentOrgGuard></PageWrapper> },

      // Delivery — Phase 3.E (subsidiary workspace). Guarded so parent-org
      // users get redirected to the AM-side IWO view (3.D, TODO) and
      // subsidiary users pass through.
      { path: 'delivery',           element: <Navigate to="/delivery/inbox" replace /> },
      { path: 'delivery/inbox',     element: <PageWrapper><SubsidiaryDeliveryGuard><IWOInboxPage /></SubsidiaryDeliveryGuard></PageWrapper> },
      { path: 'delivery/iwo/:id',   element: <PageWrapper><SubsidiaryDeliveryGuard><IWOWorkspacePage /></SubsidiaryDeliveryGuard></PageWrapper> },

      // ──────────────────────────────────────────────────────────────────
      // Phase 6.UI placeholder + live routes for manifest items.
      // ──────────────────────────────────────────────────────────────────
      // Phase 6.UI.B — Traffic surface (parent-org only).
      {
        path: 'traffic',
        element: <PageWrapper><ParentOrgGuard><TrafficLayout /></ParentOrgGuard></PageWrapper>,
        children: [
          { index: true,         element: <RoutingQueuePage /> },
          { path: 'active',      element: <ActiveIwosPage /> },
          { path: 'capacity',    element: <BrandCapacityPage /> },
          { path: 'overrides',   element: <OverrideLogPage /> },
        ],
      },

      // ADR-2026-05-25 §2.Q4 — Conflict firewall (named-competitor).
      // Per-client list lives on ClientDetailPage; categories survive
      // as a reporting overlay only.
      { path: 'conflict-firewall',                 element: <Navigate to="/conflict-firewall/breach-risks" replace /> },
      { path: 'conflict-firewall/categories',      element: <Navigate to="/conflict-firewall/breach-risks" replace /> },
      { path: 'conflict-firewall/client-tags',     element: <Navigate to="/clients" replace /> },
      { path: 'conflict-firewall/walls',           element: <Navigate to="/conflict-firewall/breach-risks" replace /> },
      { path: 'conflict-firewall/breach-risks',    element: <PageWrapper><ParentOrgGuard><BreachRisksPage /></ParentOrgGuard></PageWrapper> },

      // Phase 6.UI.D.2 — ECD Review aggregator (live this PR).
      // Subsidiary delivery only; per-rung RBAC follow-up lands in 6.D.2-RBAC.
      { path: 'delivery/ecd-review', element: <PageWrapper><SubsidiaryDeliveryGuard><EcdReviewPage /></SubsidiaryDeliveryGuard></PageWrapper> },
      // /delivery/active was a Phase 6.UI placeholder. IWOInboxPage at
      // /delivery/inbox already shows in-flight IWOs in its second
      // section, so the standalone route was duplicating the same data.
      // Redirect preserves any deep-links that survived the manifest cut.
      { path: 'delivery/active',     element: <Navigate to="/delivery/inbox" replace /> },
      { path: 'delivery/burn',       element: <PageWrapper><SubsidiaryDeliveryGuard><BurnAndSlaPage /></SubsidiaryDeliveryGuard></PageWrapper> },

      { path: 'reports',             element: <PageWrapper><ParentOrgGuard><IwoHealthPage /></ParentOrgGuard></PageWrapper> },

      // Phase 5.D — cross-IWO "My Time This Week" read view. Posting still
      // happens from /delivery/iwo/:id; this page closes the visibility gap.
      // No guard: rule-layer scoping on time_entries already filters reads
      // to (parent-org OR home subsidiary on the parent IWO), and a signed-
      // out user falls into the page's own "Sign in" copy.
      { path: 'time',                element: <PageWrapper><MyTimeThisWeekPage /></PageWrapper> },
      // Phase 5.D depth — team-time is dual-scope: a parent-org admin sees
      // all brands; a subsidiary member sees their own brand. TeamTimePage
      // resolves scope from org context and the time_entries rules enforce
      // it, so NO ParentOrgGuard (it would block subsidiary leads). A user
      // with no org scope falls into the page's "no scope" empty state.
      { path: 'time/team',           element: <PageWrapper><TeamTimePage /></PageWrapper> },

      // Phase 6.E — Daily Plan. /tasks/today is the person's own contract for
      // the day; /tasks/review is the manager's evening review (dual-scope:
      // a manager sees plans that name them, a parent-org principal sees all).
      // No guard: the daily_plans rules scope reads, and every write goes
      // through the dailyPlanAction / taskAction callables.
      { path: 'tasks/today',         element: <PageWrapper><MyDayPage /></PageWrapper> },
      { path: 'tasks/review',        element: <PageWrapper><PlanTomorrowPage /></PageWrapper> },
      // Approvals inbox (port stream F). Dual-scope: a parent-org principal
      // sees every queue, a brand member sees their brand's IWO rows. The
      // page resolves scope from the user and only opens the feeds that
      // scope may read; the collections' rules enforce the same split, so
      // NO ParentOrgGuard (it would block brand leads from their ECD rungs).
      { path: 'approvals',           element: <PageWrapper><ApprovalsInboxPage /></PageWrapper> },

      // Website CMS (DawinOS port) — the public Zeus Group website's pages and
      // content. Parent-org staff edit; every write goes through a callable and
      // a second person approves (docs/WEBSITE_CMS.md).
      {
        path: 'website',
        element: <PageWrapper><ParentOrgGuard><WebsiteLayout /></ParentOrgGuard></PageWrapper>,
        children: [
          { index: true,              element: <WebsitePagesPage /> },
          { path: 'content',          element: <WebsiteContentListPage /> },
          { path: 'pages/:pageKey',   element: <WebsitePageEditorPage /> },
          { path: 'awaiting',         element: <WebsiteContentListPage awaiting /> },
          { path: 'new',              element: <WebsiteContentEditorPage /> },
          { path: 'settings',         element: <WebsiteSettingsPage /> },
          { path: ':contentId',       element: <WebsiteContentEditorPage /> },
        ],
      },

      // Memos (DawinOS stream G port) — the register, the author's own memos,
      // what is waiting on me, the editor and the memo as filed. Everyone
      // writes memos, so no org-kind guard: the `memos` rules decide who reads
      // each one, and every transition goes through the memoAction callable.
      {
        path: 'memos',
        element: <PageWrapper><MemosLayout /></PageWrapper>,
        children: [
          { index: true,              element: <MemoRegisterPage view="all" /> },
          { path: 'mine',             element: <MemoRegisterPage view="mine" /> },
          { path: 'awaiting',         element: <MemoRegisterPage view="awaiting" /> },
          { path: 'new',              element: <MemoEditorPage /> },
          { path: ':memoId',          element: <MemoDetailPage /> },
          { path: ':memoId/edit',     element: <MemoEditorPage /> },
        ],
      },

      // Comms — tabbed messaging module (ported from DawinOS). Everyone
      // communicates, so no org-kind guard; chatChannels rules enforce
      // membership and commsConfig rules gate the WhatsApp channel. Tabs:
      // Unified Inbox (index — loads first) · Team Chat · WhatsApp · Templates ·
      // Broadcasts · Settings. The WhatsApp-channel tabs render a "not
      // configured" state until a Meta Business provider is enabled in
      // commsConfig/whatsapp.
      {
        path: 'comms',
        element: <PageWrapper><CommsLayout /></PageWrapper>,
        children: [
          { index: true,            element: <UnifiedInboxPage /> },
          { path: 'team',           element: <TeamChatPage /> },
          { path: 'whatsapp',       element: <WhatsAppHubPage /> },
          // Back-compat: the inbox used to live at /comms/inbox; redirect.
          { path: 'inbox',          element: <Navigate to="/comms" replace /> },
          { path: 'templates',      element: <WATemplatesPage /> },
          { path: 'broadcasts',     element: <BroadcastsPage /> },
          { path: 'settings',       element: <MessagingSettingsPage /> },
        ],
      },

      // Intelligence Layer
      {
        path: 'intelligence',
        element: <PageWrapper><IntelligenceLayout /></PageWrapper>,
        children: [
          { index: true,            element: <IntelligenceLayerDashboard /> },
          { path: 'admin',          element: <IntelligenceAdminPage /> },
          { path: 'inbox',          element: <EmployeeTaskInboxPage /> },
          { path: 'manager',        element: <ManagerDashboardPage /> },
          { path: 'memory',         element: <BusinessMemoryPage /> },
        ],
      },

      // Strategy
      {
        path: 'strategy',
        element: <PageWrapper><StrategyLayout /></PageWrapper>,
        children: [
          { index: true,            element: <ExecutiveDashboard /> },
          { path: 'overview',       element: <StrategyOverview /> },
          { path: 'okrs',           element: <OKRDashboard /> },
          { path: 'okrs/:objectiveId', element: <ObjectiveDetailPage /> },
          { path: 'analytics',      element: <PerformanceDeepDive /> },
          { path: 'experiments',    element: <ExperimentsPage /> },
          { path: 'options',        element: <OptionsAnalysisPage /> },
          { path: 'assistant',      element: <StrategyAssistantPage /> },
          {
            path: 'kpis',
            element: <KPILayout />,
            children: [
              { index: true,                element: <KPIOverviewPage /> },
              { path: 'library',            element: <KPILibraryPage /> },
              { path: 'active',             element: <KPIActivePage /> },
              { path: 'active/:kpiId',      element: <KpiDetailPage /> },
              { path: 'scorecards',         element: <KPIScorecardsPage /> },
              { path: 'scorecards/:scorecardId', element: <ScorecardDetailPage /> },
            ],
          },
        ],
      },

      // Profile
      { path: 'profile',                element: <PageWrapper><ProfilePage /></PageWrapper> },
      { path: 'notification-settings',  element: <PageWrapper><NotificationSettingsPage /></PageWrapper> },
      // Phase 5 — per-user appearance preferences (theme / density / accent).
      { path: 'settings/appearance',    element: <PageWrapper><AppearanceSettingsPage /></PageWrapper> },
      // Approval routing v2 — who signs supplier spend (port stream F part 2).
      { path: 'settings/approval-routing', element: <PageWrapper><ParentOrgGuard><ApprovalRoutingSettingsPage /></ParentOrgGuard></PageWrapper> },

      // Admin
      // Org settings hub (General / Users / Access / Integrations / Modules / …).
      // The header avatar "Settings", Header.tsx, and the admin sub-pages all
      // navigate to /admin/settings — but the route was never registered, so it
      // 404'd. Wire it to the built SettingsPage.
      { path: 'admin/settings',      element: <PageWrapper><SettingsPage /></PageWrapper> },
      { path: 'admin/users',         element: <PageWrapper><UserManagementPage /></PageWrapper> },
      { path: 'admin/users/:userId', element: <PageWrapper><UserDetailPage /></PageWrapper> },
      { path: 'admin/roles',         element: <PageWrapper><RoleManagementPage /></PageWrapper> },
      { path: 'admin/audit-log',     element: <PageWrapper><AuditLogPage /></PageWrapper> },
      { path: 'admin/design-system', element: <PageWrapper><DesignSystemPage /></PageWrapper> },
      { path: 'admin/api-keys',      element: <PageWrapper><ServiceCredentialsPage /></PageWrapper> },
      { path: 'admin/ai-usage',      element: <PageWrapper><ParentOrgGuard><AiUsagePage /></ParentOrgGuard></PageWrapper> },

      // ── Media Plan & Buying — Phase 4 ─────────────────────────────────────
      // Gated: parent-org users for plan creation; subsidiary buyers can post
      // actuals. Access guard deferred to Phase 4.B when isCommercialActor is
      // available as a React hook — for now any authenticated user can access.
      { path: 'media',                 element: <PageWrapper><ModuleContentWrapper><MediaPlansListPage /></ModuleContentWrapper></PageWrapper> },
      { path: 'media/new',             element: <PageWrapper><ModuleContentWrapper><MediaPlanCreatePage /></ModuleContentWrapper></PageWrapper> },
      { path: 'media/:planId',         element: <PageWrapper><ModuleContentWrapper><MediaPlanDetailPage /></ModuleContentWrapper></PageWrapper> },
      { path: 'media/:planId/actuals', element: <PageWrapper><ModuleContentWrapper><MediaPlanActualsPage /></ModuleContentWrapper></PageWrapper> },
      { path: 'media/:planId/report',  element: <PageWrapper><ModuleContentWrapper><PostCampaignReportPage /></ModuleContentWrapper></PageWrapper> },

      // ── Production — Phase 4 ───────────────────────────────────────────────
      // Gated: parent-org AND subsidiary production team. Access guard
      // deferred to Phase 4.B.
      { path: 'production',        element: <PageWrapper><ModuleContentWrapper><ProductionBoardPage /></ModuleContentWrapper></PageWrapper> },
      { path: 'production/new',    element: <PageWrapper><ModuleContentWrapper><ProductionJobCreatePage /></ModuleContentWrapper></PageWrapper> },
      { path: 'production/:jobId', element: <PageWrapper><ModuleContentWrapper><ProductionJobDetailPage /></ModuleContentWrapper></PageWrapper> },

      // ── Talent Roster — Phase 4 ────────────────────────────────────────────
      // Gated: HR + parent-org AM for approvals; freelancer self-service
      // invite is a Phase 5 stub.
      { path: 'talent',                      element: <PageWrapper><ModuleContentWrapper><TalentRosterPage /></ModuleContentWrapper></PageWrapper> },
      { path: 'talent/new',                  element: <PageWrapper><ModuleContentWrapper><TalentCreatePage /></ModuleContentWrapper></PageWrapper> },
      { path: 'talent/invoices',             element: <PageWrapper><ModuleContentWrapper><TalentInvoicesPage /></ModuleContentWrapper></PageWrapper> },
      { path: 'talent/:profileId',           element: <PageWrapper><ModuleContentWrapper><TalentProfilePage /></ModuleContentWrapper></PageWrapper> },
      // Contracts live on the profile's Contracts tab; the old address still lands there.
      { path: 'talent/:profileId/contracts', element: <TalentContractsRedirect /> },

      // ── Procurement — Phase 4.1 (parent-org viewer for POs + JEs) ─────────
      // Firestore rules block subsidiary reads on purchase_orders + journal_entries.
      { path: 'procurement/purchase-orders',         element: <PageWrapper><ModuleContentWrapper><PurchaseOrdersListPage /></ModuleContentWrapper></PageWrapper> },
      { path: 'procurement/purchase-orders/new',     element: <PageWrapper><ModuleContentWrapper><PurchaseOrderCreatePage /></ModuleContentWrapper></PageWrapper> },
      { path: 'procurement/purchase-orders/:poId',   element: <PageWrapper><ModuleContentWrapper><PurchaseOrderDetailPage /></ModuleContentWrapper></PageWrapper> },
      { path: 'procurement/journal-entries',         element: <PageWrapper><ModuleContentWrapper><JournalEntriesListPage /></ModuleContentWrapper></PageWrapper> },
      { path: 'procurement/journal-entries/:jeId',   element: <PageWrapper><ModuleContentWrapper><JournalEntryDetailPage /></ModuleContentWrapper></PageWrapper> },

      // ── Suppliers — Phase 4 (shared directory of external vendors) ────────
      // Staff read; firestore.rules enforces parent-org-only write.
      { path: 'suppliers',                    element: <PageWrapper><ModuleContentWrapper><SuppliersListPage /></ModuleContentWrapper></PageWrapper> },
      { path: 'suppliers/new',                element: <PageWrapper><ModuleContentWrapper><SupplierCreatePage /></ModuleContentWrapper></PageWrapper> },
      { path: 'suppliers/:supplierId',        element: <PageWrapper><ModuleContentWrapper><SupplierDetailPage /></ModuleContentWrapper></PageWrapper> },
      { path: 'suppliers/:supplierId/edit',   element: <PageWrapper><ModuleContentWrapper><SupplierEditPage /></ModuleContentWrapper></PageWrapper> },

      // ── CRM — sales pipeline (parent-org only) ─────────────────────────────
      // Firestore rules enforce parent-org-only on crm_leads.
      { path: 'crm',                  element: <PageWrapper><ModuleContentWrapper><LeadsListPage /></ModuleContentWrapper></PageWrapper> },
      { path: 'crm/new',              element: <PageWrapper><ModuleContentWrapper><LeadCreatePage /></ModuleContentWrapper></PageWrapper> },
      { path: 'crm/pipeline',         element: <PageWrapper><ModuleContentWrapper><PipelineKanbanPage /></ModuleContentWrapper></PageWrapper> },
      { path: 'crm/:leadId',          element: <PageWrapper><ModuleContentWrapper><LeadDetailPage /></ModuleContentWrapper></PageWrapper> },

      // ── Asset Library — Phase 4 P1 ────────────────────────────────────────
      // Staff-wide access — any authenticated user can browse and upload.
      // No commercial-actor gate; assets are shared across all sub-brands.
      { path: 'assets',                    element: <PageWrapper><ModuleContentWrapper><AssetLibraryListPage /></ModuleContentWrapper></PageWrapper> },
      { path: 'assets/new',                element: <PageWrapper><ModuleContentWrapper><AssetUploadPage /></ModuleContentWrapper></PageWrapper> },
      { path: 'assets/collections',        element: <PageWrapper><ModuleContentWrapper><CollectionsPage /></ModuleContentWrapper></PageWrapper> },
      { path: 'assets/collections/:colId', element: <PageWrapper><ModuleContentWrapper><CollectionDetailPage /></ModuleContentWrapper></PageWrapper> },
      { path: 'assets/:itemId',            element: <PageWrapper><ModuleContentWrapper><AssetDetailPage /></ModuleContentWrapper></PageWrapper> },
      { path: 'assets/:itemId/edit',       element: <PageWrapper><ModuleContentWrapper><AssetEditPage /></ModuleContentWrapper></PageWrapper> },
    ],
  },

  // Error routes
  { path: '/unauthorized', element: <PageWrapper><UnauthorizedPage /></PageWrapper> },
  { path: '/offline',      element: <PageWrapper><OfflinePage /></PageWrapper> },
  { path: '*',             element: <PageWrapper><NotFoundPage /></PageWrapper> },
]);

export function AppRouter() {
  return <RouterProvider router={router} future={{ v7_startTransition: true }} />;
}
