/**
 * LeaveRequestFormPage.tsx
 * Form for employees to submit a new leave request.
 */

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Calendar,
  ArrowLeft,
  Save,
  Send,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { differenceInCalendarDays, format } from 'date-fns';

import { Card, CardContent, CardHeader, CardTitle } from '@/core/components/ui/card';
import { Button } from '@/core/components/ui/button';
import { Input } from '@/core/components/ui/input';
import { Label } from '@/core/components/ui/label';
import { Textarea } from '@/core/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/core/components/ui/select';
import { useGlobalState } from '@/integration/store';

import { useLeaveRequest } from '@/modules/hr-central/leave/hooks/useLeave';
import { useAllEmployees } from '@/modules/hr-central/hooks/useEmployee';
import { currentStaffOptions } from '@/modules/hr-central/utils/staffStanding';
import {
  LEAVE_TYPES,
  LEAVE_TYPE_LABELS,
  LEAVE_PRIORITY,
  type LeaveType,
  type LeavePriority,
} from '@/modules/hr-central/leave/constants/leave.constants';

export function LeaveRequestFormPage() {
  const navigate = useNavigate();
  const { state } = useGlobalState();
  const userId = state.auth?.user?.userId || '';

  const { createRequest, isSubmitting, error } = useLeaveRequest(undefined, userId);
  // Whole roster, current staff only: a leaver cannot take leave.
  const { employees: roster, loading: employeesLoading } = useAllEmployees();
  const employees = useMemo(() => currentStaffOptions(roster), [roster]);

  // Form state
  // An employee id is not a sign-in id, so nobody is preselected.
  const [employeeId, setEmployeeId] = useState<string>('');
  const [leaveType, setLeaveType] = useState<LeaveType>(LEAVE_TYPES.ANNUAL);
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [reason, setReason] = useState<string>('');
  const [priority, setPriority] = useState<LeavePriority>(LEAVE_PRIORITY.NORMAL);
  const [emergencyName, setEmergencyName] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [emergencyRelationship, setEmergencyRelationship] = useState('');
  const [delegateToId, setDelegateToId] = useState('');
  const [handoverNotes, setHandoverNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const days = useMemo(() => {
    if (!startDate || !endDate) return 0;
    const diff = differenceInCalendarDays(new Date(endDate), new Date(startDate));
    return diff < 0 ? 0 : diff + 1;
  }, [startDate, endDate]);

  const colleagues = useMemo(
    () => employees.filter((e) => e.id !== employeeId),
    [employees, employeeId]
  );

  const validate = (): string | null => {
    if (!employeeId) return 'Select an employee.';
    if (!startDate || !endDate) return 'Start and end dates are required.';
    if (new Date(endDate) < new Date(startDate)) return 'End date must be after start date.';
    if (!reason.trim()) return 'Please provide a reason for the leave.';
    return null;
  };

  const submit = async (saveAsDraft: boolean) => {
    const validation = validate();
    if (validation) {
      setFormError(validation);
      return;
    }
    setFormError(null);
    try {
      await createRequest({
        employeeId,
        leaveType,
        startDate,
        endDate,
        reason: reason.trim(),
        priority,
        delegation: delegateToId
          ? { delegateToId, handoverNotes: handoverNotes.trim() || undefined }
          : undefined,
        emergencyContact:
          emergencyName || emergencyPhone || emergencyRelationship
            ? {
                name: emergencyName,
                phone: emergencyPhone,
                relationship: emergencyRelationship,
              }
            : undefined,
        saveAsDraft,
      });
      navigate('/hr/leave');
    } catch (err: any) {
      setFormError(err?.message || 'Failed to submit leave request.');
    }
  };

  const errorMessage = formError || error;

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/hr/leave')}
            className="mb-2"
          >
            <ArrowLeft className="h-4 w-4 mr-1" /> Back
          </Button>
          <h1 className="inline-flex items-center gap-2 text-xl font-semibold">
            <Calendar className="h-5 w-5" style={{ color: 'var(--accent)' }} />
            Request Leave
          </h1>
          <p className="text-sm text-muted-foreground">
            Submit a new leave request for approval.
          </p>
        </div>
      </div>

      {errorMessage && (
        <Card className="border-red-200 bg-red-50/40">
          <CardContent className="py-3 px-4 flex items-center gap-2 text-sm text-red-700">
            <AlertCircle className="h-4 w-4" /> {errorMessage}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Leave Details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="employee">Employee</Label>
              <Select value={employeeId} onValueChange={setEmployeeId}>
                <SelectTrigger id="employee">
                  <SelectValue placeholder={employeesLoading ? 'Loading…' : 'Select employee'} />
                </SelectTrigger>
                <SelectContent>
                  {employees.map((emp) => (
                    <SelectItem key={emp.id} value={emp.id}>
                      {emp.fullName} {emp.employeeNumber ? `(${emp.employeeNumber})` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="leaveType">Leave Type</Label>
              <Select value={leaveType} onValueChange={(v) => setLeaveType(v as LeaveType)}>
                <SelectTrigger id="leaveType">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.values(LEAVE_TYPES) as LeaveType[]).map((t) => (
                    <SelectItem key={t} value={t}>
                      {LEAVE_TYPE_LABELS[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="startDate">Start Date</Label>
              <Input
                id="startDate"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="endDate">End Date</Label>
              <Input
                id="endDate"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                min={startDate || undefined}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Calendar Days</Label>
              <div className="h-9 px-3 inline-flex items-center rounded-md border bg-muted/30 text-sm">
                {days}
                {startDate && endDate ? (
                  <span className="ml-2 text-xs text-muted-foreground">
                    ({format(new Date(startDate), 'MMM d')} – {format(new Date(endDate), 'MMM d')})
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="priority">Priority</Label>
            <Select value={priority} onValueChange={(v) => setPriority(v as LeavePriority)}>
              <SelectTrigger id="priority" className="w-[200px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={LEAVE_PRIORITY.NORMAL}>Normal</SelectItem>
                <SelectItem value={LEAVE_PRIORITY.URGENT}>Urgent</SelectItem>
                <SelectItem value={LEAVE_PRIORITY.EMERGENCY}>Emergency</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reason">Reason</Label>
            <Textarea
              id="reason"
              placeholder="Briefly describe the reason for leave…"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Handover (optional)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="delegate">Delegate To</Label>
              <Select value={delegateToId} onValueChange={setDelegateToId}>
                <SelectTrigger id="delegate">
                  <SelectValue placeholder="Pick a colleague" />
                </SelectTrigger>
                <SelectContent>
                  {colleagues.map((emp) => (
                    <SelectItem key={emp.id} value={emp.id}>
                      {emp.fullName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="handover">Handover Notes</Label>
            <Textarea
              id="handover"
              placeholder="Tasks, ongoing work, key contacts…"
              value={handoverNotes}
              onChange={(e) => setHandoverNotes(e.target.value)}
              rows={3}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Emergency Contact (optional)</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="ec-name">Name</Label>
            <Input
              id="ec-name"
              value={emergencyName}
              onChange={(e) => setEmergencyName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ec-phone">Phone</Label>
            <Input
              id="ec-phone"
              value={emergencyPhone}
              onChange={(e) => setEmergencyPhone(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ec-rel">Relationship</Label>
            <Input
              id="ec-rel"
              placeholder="Spouse, parent…"
              value={emergencyRelationship}
              onChange={(e) => setEmergencyRelationship(e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={() => navigate('/hr/leave')} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button
          variant="outline"
          onClick={() => submit(true)}
          disabled={isSubmitting}
        >
          {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4 mr-1" />}
          Save Draft
        </Button>
        <Button onClick={() => submit(false)} disabled={isSubmitting}>
          {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4 mr-1" />}
          Submit for Approval
        </Button>
      </div>
    </div>
  );
}

export default LeaveRequestFormPage;
