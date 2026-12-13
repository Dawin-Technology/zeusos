/**
 * LeaveManagementPage.tsx
 * Leave request management with calendar view and approval workflow.
 * Wired to live Firestore data via useLeaveRequests / useLeaveApprovals.
 */

import { useState, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Calendar,
  Plus,
  Check,
  X,
  Clock,
  ChevronLeft,
  ChevronRight,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import {
  format,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  isSameDay,
  isWithinInterval,
  addMonths,
  subMonths,
} from 'date-fns';

import { Card, CardContent, CardHeader, CardTitle } from '@/core/components/ui/card';
import { RagBadge } from '@/shared/components/data-display';
import { Button } from '@/core/components/ui/button';
import { Badge } from '@/core/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/core/components/ui/tabs';
import { ScrollArea } from '@/core/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/core/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/core/components/ui/dialog';
import { Textarea } from '@/core/components/ui/textarea';
import { cn } from '@/shared/lib/utils';
import { pushToast } from '@/shared/components/feedback';
import { useGlobalState } from '@/integration/store';

import {
  useLeaveRequests,
  useLeaveApprovals,
} from '@/modules/hr-central/leave/hooks/useLeave';
import {
  LEAVE_TYPE_COLORS,
  LEAVE_TYPE_LABELS,
  LEAVE_REQUEST_STATUS,
  LEAVE_TYPES,
  type LeaveType,
  type LeaveRequestStatus,
} from '@/modules/hr-central/leave/constants/leave.constants';
import { EMPLOYEE_COMPANY_OPTIONS } from '@/modules/hr-central/config/employee.constants';
import type { LeaveRequest } from '@/modules/hr-central/leave/types/leave.types';

// ──────────────────────────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────────────────────────

function tsToDate(value: any): Date {
  if (!value) return new Date();
  if (value instanceof Date) return value;
  if (typeof value?.toDate === 'function') return value.toDate();
  if (typeof value === 'string' || typeof value === 'number') return new Date(value);
  return new Date();
}

const STATUS_TONE: Record<string, 'green' | 'amber' | 'red' | 'blue' | 'na'> = {
  [LEAVE_REQUEST_STATUS.DRAFT]: 'na',
  [LEAVE_REQUEST_STATUS.PENDING_APPROVAL]: 'amber',
  [LEAVE_REQUEST_STATUS.PENDING_HR_REVIEW]: 'amber',
  [LEAVE_REQUEST_STATUS.APPROVED]: 'green',
  [LEAVE_REQUEST_STATUS.REJECTED]: 'red',
  [LEAVE_REQUEST_STATUS.CANCELLED]: 'na',
  [LEAVE_REQUEST_STATUS.WITHDRAWN]: 'na',
};

const STATUS_LABEL: Record<string, string> = {
  [LEAVE_REQUEST_STATUS.DRAFT]: 'Draft',
  [LEAVE_REQUEST_STATUS.PENDING_APPROVAL]: 'Pending',
  [LEAVE_REQUEST_STATUS.PENDING_HR_REVIEW]: 'HR Review',
  [LEAVE_REQUEST_STATUS.APPROVED]: 'Approved',
  [LEAVE_REQUEST_STATUS.REJECTED]: 'Rejected',
  [LEAVE_REQUEST_STATUS.CANCELLED]: 'Cancelled',
  [LEAVE_REQUEST_STATUS.WITHDRAWN]: 'Withdrawn',
};

interface ApprovalDialogState {
  open: boolean;
  request: LeaveRequest | null;
  action: 'approve' | 'reject' | null;
}

// ──────────────────────────────────────────────────────────────────────────────
// Page
// ──────────────────────────────────────────────────────────────────────────────

export function LeaveManagementPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const employeeIdFilter = searchParams.get('employee');
  const { state } = useGlobalState();

  // HR is a group service: every company by default, one on request.
  const [subsidiaryId, setSubsidiaryId] = useState<string>('all');
  const userId = state.auth?.user?.userId || '';

  const [selectedMonth, setSelectedMonth] = useState(new Date());
  const [activeTab, setActiveTab] = useState('calendar');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterType, setFilterType] = useState<string>('all');
  const [approvalDialog, setApprovalDialog] = useState<ApprovalDialogState>({
    open: false,
    request: null,
    action: null,
  });
  const [approvalComment, setApprovalComment] = useState('');
  const [submittingApproval, setSubmittingApproval] = useState(false);

  // Live data
  const requestFilter = useMemo(
    () => (employeeIdFilter ? { employeeId: employeeIdFilter } : {}),
    [employeeIdFilter]
  );
  const {
    requests,
    isLoading: requestsLoading,
    error: requestsError,
    refresh: refreshRequests,
  } = useLeaveRequests(subsidiaryId, requestFilter);

  const {
    pendingApprovals,
    isLoading: approvalsLoading,
    processApproval,
    refresh: refreshApprovals,
  } = useLeaveApprovals(userId);

  // Filtering for the All Requests tab
  const filteredRequests = useMemo(() => {
    return requests.filter((req) => {
      if (filterStatus !== 'all' && req.status !== filterStatus) return false;
      if (filterType !== 'all' && req.leaveType !== filterType) return false;
      return true;
    });
  }, [requests, filterStatus, filterType]);

  // Calendar days
  const calendarDays = useMemo(
    () =>
      eachDayOfInterval({
        start: startOfMonth(selectedMonth),
        end: endOfMonth(selectedMonth),
      }),
    [selectedMonth]
  );

  const getLeavesForDay = (date: Date): LeaveRequest[] => {
    return requests.filter((req) => {
      if (req.status !== LEAVE_REQUEST_STATUS.APPROVED) return false;
      const start = tsToDate(req.startDate);
      const end = tsToDate(req.endDate);
      // Ensure end >= start for the interval check
      const safeEnd = end < start ? start : end;
      return isWithinInterval(date, { start, end: safeEnd });
    });
  };

  const handleApproval = async () => {
    if (!approvalDialog.request || !approvalDialog.action) return;
    try {
      setSubmittingApproval(true);
      await processApproval({
        requestId: approvalDialog.request.id,
        action: approvalDialog.action,
        comments: approvalComment.trim() || undefined,
      });
      await refreshRequests();
      setApprovalDialog({ open: false, request: null, action: null });
      setApprovalComment('');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'The decision was not saved.', { tone: 'error' });
    } finally {
      setSubmittingApproval(false);
    }
  };

  const renderPendingRequest = (request: LeaveRequest) => {
    const color = LEAVE_TYPE_COLORS[request.leaveType] ?? '#888';
    const start = tsToDate(request.startDate);
    const end = tsToDate(request.endDate);
    return (
      <div
        key={request.id}
        className="p-4 border rounded-lg"
        style={{ borderLeftWidth: 4, borderLeftColor: color }}
      >
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center text-sm font-medium">
            {request.employeeName?.[0] ?? '?'}
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-medium">{request.employeeName}</p>
            <p className="text-sm text-muted-foreground">{request.departmentName}</p>
            <div className="flex items-center gap-2 mt-2 flex-wrap">
              <Badge
                style={{ backgroundColor: `${color}20`, color }}
                className="capitalize"
              >
                {LEAVE_TYPE_LABELS[request.leaveType]}
              </Badge>
              <span className="text-sm">
                {format(start, 'MMM dd')} – {format(end, 'MMM dd, yyyy')}
              </span>
              <span className="text-sm text-muted-foreground">
                ({request.totalWorkingDays} day{request.totalWorkingDays !== 1 ? 's' : ''})
              </span>
            </div>
            {request.reason && (
              <p className="text-sm text-muted-foreground mt-2">{request.reason}</p>
            )}
          </div>
          <div className="flex gap-2">
            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8 text-green-600 hover:text-green-700 hover:bg-green-50"
              onClick={() =>
                setApprovalDialog({ open: true, request, action: 'approve' })
              }
            >
              <Check className="h-4 w-4" />
            </Button>
            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8 text-red-600 hover:text-red-700 hover:bg-red-50"
              onClick={() =>
                setApprovalDialog({ open: true, request, action: 'reject' })
              }
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>
    );
  };

  const renderCalendarDay = (date: Date) => {
    const leaves = getLeavesForDay(date);
    const isToday = isSameDay(date, new Date());

    return (
      <div
        key={date.toISOString()}
        className={cn('p-1 min-h-[80px] border', isToday && 'bg-primary/5')}
      >
        <span
          className={cn(
            'text-xs',
            isToday ? 'font-bold text-primary' : 'text-muted-foreground'
          )}
        >
          {format(date, 'd')}
        </span>
        <div className="mt-1 space-y-0.5">
          {leaves.slice(0, 2).map((leave) => (
            <div
              key={leave.id}
              className="px-1 py-0.5 rounded text-[10px] truncate"
              style={{
                backgroundColor: `${LEAVE_TYPE_COLORS[leave.leaveType] ?? '#888'}30`,
              }}
            >
              {leave.employeeName?.split(' ')[0]}
            </div>
          ))}
          {leaves.length > 2 && (
            <span className="text-[10px] text-muted-foreground">
              +{leaves.length - 2} more
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="inline-flex items-center gap-2">
            <Calendar className="h-5 w-5" style={{ color: 'var(--accent)' }} />
            Leave Management
          </h1>
          <p className="mt-1 text-[12.5px]" style={{ color: 'var(--fg-secondary)' }}>
            Manage leave requests and approvals
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={() => navigate('/hr/leave/new')}>
          <Plus className="h-3.5 w-3.5" /> Request Leave
        </Button>
      </div>

      {requestsError && (
        <Card className="border-red-200 bg-red-50/40">
          <CardContent className="py-3 px-4 flex items-center gap-2 text-sm text-red-700">
            <AlertCircle className="h-4 w-4" />
            {requestsError}
          </CardContent>
        </Card>
      )}

      {/* Pending Approvals */}
      {(pendingApprovals.length > 0 || approvalsLoading) && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-lg flex items-center gap-2">
              <Clock className="h-5 w-5 text-amber-500" />
              Pending Approvals
              {pendingApprovals.length > 0 && (
                <Badge variant="secondary">{pendingApprovals.length}</Badge>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {approvalsLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading…
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {pendingApprovals.slice(0, 4).map(renderPendingRequest)}
                </div>
                {pendingApprovals.length > 4 && (
                  <Button
                    variant="ghost"
                    className="w-full mt-4"
                    onClick={() => setActiveTab('requests')}
                  >
                    View all {pendingApprovals.length} pending requests
                  </Button>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Main Content */}
      <Card>
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <div className="border-b px-4">
            <TabsList className="h-12">
              <TabsTrigger value="calendar" className="gap-2">
                <Calendar className="h-4 w-4" />
                Calendar
              </TabsTrigger>
              <TabsTrigger value="requests" className="gap-2">
                <Clock className="h-4 w-4" />
                All Requests
                {pendingApprovals.length > 0 && (
                  <Badge variant="secondary" className="ml-1">
                    {pendingApprovals.length}
                  </Badge>
                )}
              </TabsTrigger>
            </TabsList>
          </div>

          {/* Calendar View */}
          <TabsContent value="calendar" className="p-4 m-0">
            <div className="flex items-center justify-between mb-4">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSelectedMonth((prev) => subMonths(prev, 1))}
              >
                <ChevronLeft className="h-4 w-4" />
                Previous
              </Button>
              <h3 className="text-lg font-semibold">
                {format(selectedMonth, 'MMMM yyyy')}
              </h3>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSelectedMonth((prev) => addMonths(prev, 1))}
              >
                Next
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>

            <div className="grid grid-cols-7 gap-0">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
                <div
                  key={day}
                  className="p-2 text-center text-xs font-semibold bg-muted/50"
                >
                  {day}
                </div>
              ))}

              {[...Array(calendarDays[0].getDay())].map((_, i) => (
                <div key={`empty-${i}`} className="p-1 min-h-[80px] border bg-muted/30" />
              ))}

              {calendarDays.map(renderCalendarDay)}
            </div>

            <div className="flex gap-4 flex-wrap mt-4">
              {(Object.keys(LEAVE_TYPE_COLORS) as LeaveType[]).map((type) => (
                <div key={type} className="flex items-center gap-1.5">
                  <div
                    className="w-3 h-3 rounded"
                    style={{ backgroundColor: LEAVE_TYPE_COLORS[type] }}
                  />
                  <span className="text-xs">{LEAVE_TYPE_LABELS[type]}</span>
                </div>
              ))}
            </div>
          </TabsContent>

          {/* All Requests View */}
          <TabsContent value="requests" className="p-4 m-0">
            <div className="flex gap-4 mb-4 flex-wrap">
              <Select value={subsidiaryId} onValueChange={setSubsidiaryId}>
                <SelectTrigger className="w-[190px]" aria-label="Company">
                  <SelectValue placeholder="Company" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All companies</SelectItem>
                  {EMPLOYEE_COMPANY_OPTIONS.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={filterStatus} onValueChange={setFilterStatus}>
                <SelectTrigger className="w-[180px]">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  {(Object.values(LEAVE_REQUEST_STATUS) as LeaveRequestStatus[]).map(
                    (status) => (
                      <SelectItem key={status} value={status}>
                        {STATUS_LABEL[status]}
                      </SelectItem>
                    )
                  )}
                </SelectContent>
              </Select>

              <Select value={filterType} onValueChange={setFilterType}>
                <SelectTrigger className="w-[180px]">
                  <SelectValue placeholder="Leave Type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  {(Object.values(LEAVE_TYPES) as LeaveType[]).map((type) => (
                    <SelectItem key={type} value={type}>
                      {LEAVE_TYPE_LABELS[type]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  refreshRequests();
                  refreshApprovals();
                }}
                disabled={requestsLoading}
              >
                {requestsLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  'Refresh'
                )}
              </Button>
            </div>

            <ScrollArea className="h-[480px]">
              {requestsLoading ? (
                <div className="py-12 text-center text-muted-foreground">
                  <Loader2 className="h-5 w-5 animate-spin mx-auto" />
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredRequests.map((request) => {
                    const color = LEAVE_TYPE_COLORS[request.leaveType] ?? '#888';
                    const start = tsToDate(request.startDate);
                    const end = tsToDate(request.endDate);
                    const isPending =
                      request.status === LEAVE_REQUEST_STATUS.PENDING_APPROVAL ||
                      request.status === LEAVE_REQUEST_STATUS.PENDING_HR_REVIEW;
                    return (
                      <div
                        key={request.id}
                        className="flex items-center gap-4 p-3 border rounded-lg hover:bg-muted/50"
                      >
                        <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center text-sm font-medium">
                          {request.employeeName?.[0] ?? '?'}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-medium">{request.employeeName}</p>
                            <Badge
                              className="text-[10px]"
                              style={{ backgroundColor: `${color}20`, color }}
                            >
                              {LEAVE_TYPE_LABELS[request.leaveType]}
                            </Badge>
                            <span className="text-[10px] text-muted-foreground font-mono">
                              {request.requestNumber}
                            </span>
                          </div>
                          <p className="text-sm text-muted-foreground">
                            {format(start, 'MMM dd')} – {format(end, 'MMM dd, yyyy')}
                            {' • '}
                            {request.totalWorkingDays} day
                            {request.totalWorkingDays !== 1 ? 's' : ''}
                          </p>
                        </div>
                        <RagBadge tone={STATUS_TONE[request.status] ?? 'na'}>
                          {STATUS_LABEL[request.status] ?? request.status}
                        </RagBadge>
                        {isPending && (
                          <div className="flex gap-1">
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 text-green-600"
                              onClick={() =>
                                setApprovalDialog({
                                  open: true,
                                  request,
                                  action: 'approve',
                                })
                              }
                            >
                              <Check className="h-4 w-4" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 text-red-600"
                              onClick={() =>
                                setApprovalDialog({
                                  open: true,
                                  request,
                                  action: 'reject',
                                })
                              }
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {filteredRequests.length === 0 && (
                    <div className="py-8 text-center text-muted-foreground">
                      No leave requests found
                    </div>
                  )}
                </div>
              )}
            </ScrollArea>
          </TabsContent>
        </Tabs>
      </Card>

      {/* Approval Dialog */}
      <Dialog
        open={approvalDialog.open}
        onOpenChange={(open: boolean) =>
          !open && setApprovalDialog({ open: false, request: null, action: null })
        }
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {approvalDialog.action === 'approve' ? 'Approve' : 'Reject'} Leave Request
            </DialogTitle>
            <DialogDescription>
              {approvalDialog.request && (
                <>
                  <strong>{approvalDialog.request.employeeName}</strong> is requesting{' '}
                  <strong>
                    {approvalDialog.request.totalWorkingDays} day
                    {approvalDialog.request.totalWorkingDays !== 1 ? 's' : ''}
                  </strong>{' '}
                  of{' '}
                  <strong>{LEAVE_TYPE_LABELS[approvalDialog.request.leaveType]}</strong>{' '}
                  from{' '}
                  <strong>
                    {format(tsToDate(approvalDialog.request.startDate), 'MMM dd')}
                  </strong>{' '}
                  to{' '}
                  <strong>
                    {format(tsToDate(approvalDialog.request.endDate), 'MMM dd, yyyy')}
                  </strong>
                  .
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            placeholder={
              approvalDialog.action === 'reject'
                ? 'Please provide a reason for rejection…'
                : 'Add any comments (optional)…'
            }
            value={approvalComment}
            onChange={(e) => setApprovalComment(e.target.value)}
            rows={3}
          />
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() =>
                setApprovalDialog({ open: false, request: null, action: null })
              }
              disabled={submittingApproval}
            >
              Cancel
            </Button>
            <Button
              onClick={handleApproval}
              disabled={
                submittingApproval ||
                (approvalDialog.action === 'reject' && !approvalComment.trim())
              }
              className={
                approvalDialog.action === 'approve'
                  ? 'bg-green-600 hover:bg-green-700'
                  : 'bg-red-600 hover:bg-red-700'
              }
            >
              {submittingApproval ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : approvalDialog.action === 'approve' ? (
                'Approve'
              ) : (
                'Reject'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default LeaveManagementPage;
