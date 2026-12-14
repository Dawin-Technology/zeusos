/**
 * Staff profile tests.
 *
 * The employee page needs a signed-in session, so it cannot be looked at
 * with data under the dev bypass. These pin the two things that must not be
 * silently wrong: WHO is shown which section (a colleague must not be shown
 * pay, history or system access), and that the standing actions on offer
 * match the person's standing.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Timestamp } from 'firebase/firestore';
import type { Employee, EmployeeAuditEntry } from '../../../../types/employee.types';

vi.mock('@/shared/people', () => ({
  PersonName: ({ id }: { id?: string }) => <span>{id === 'emp-9' ? 'Sarah Namara' : id === 'u-hr' ? 'Grace Achieng' : 'Someone'}</span>,
  usePeopleDirectory: () => ({ nameOf: (id: string) => id, lookup: () => null, loading: false }),
}));

import { EmployeeProfileView } from '../EmployeeProfileView';
import {
  NO_PROFILE_ACCESS,
  describeAuditEntry,
  resolveProfileAccess,
  tenureOf,
  type EmployeeProfileAccess,
} from '../employeeProfile';

const ts = (iso: string) => Timestamp.fromDate(new Date(iso));
const NOW = new Date(2026, 11, 14, 10);
const HR: EmployeeProfileAccess = { canManage: true, canSeePay: true, canSeeHistory: true, canSeeAccess: true };

function employee(over: Partial<Employee> = {}): Employee {
  return {
    id: 'emp-1',
    employeeNumber: 'ZG-0019',
    subsidiaryId: 'zeus-digital',
    firstName: 'Brian',
    lastName: 'Okello',
    email: 'brian@zeusgroup.co.ug',
    personalEmail: 'brian.private@example.com',
    phoneNumbers: [{ number: '+256 700 111222', isPrimary: true }],
    dateOfBirth: ts('1992-03-04T12:00:00'),
    employmentStatus: 'active',
    employmentType: 'permanent',
    position: { title: 'Art Director', departmentId: 'creative', reportingTo: 'emp-9', directReports: 2, location: 'Kampala' },
    employmentDates: { joiningDate: ts('2024-06-01T12:00:00') },
    leaveBalance: { annual: 12, sick: 30, compassionate: 3, carriedOver: 2 },
    systemAccess: { userId: 'uid-1' },
    customFields: { basicSalary: 4_321_987 },
    ...over,
  } as unknown as Employee;
}

const handlers = () => ({
  onConfirm: vi.fn(),
  onChangeStatus: vi.fn(),
  onTransfer: vi.fn(),
  onEndEmployment: vi.fn(),
  onFinalSettlement: vi.fn(),
  onReinstate: vi.fn(),
});

function renderView(
  e: Employee,
  access: EmployeeProfileAccess,
  over: Partial<React.ComponentProps<typeof EmployeeProfileView>> = {},
  url = '/hr/employees/emp-1',
) {
  const h = handlers();
  render(
    <MemoryRouter initialEntries={[url]}>
      <EmployeeProfileView
        employee={e}
        access={access}
        payrollSlot={<div data-testid="payroll-slot">pay panels</div>}
        accessSlot={<div data-testid="access-slot">roles</div>}
        now={NOW}
        {...h}
        {...over}
      />
    </MemoryRouter>,
  );
  return h;
}

const tabNames = () => screen.getAllByRole('tab').map((t) => t.textContent?.replace(/\d+$/, '').trim());

describe('EmployeeProfileView', () => {
  it('shows the person, their place and their service', () => {
    renderView(employee(), HR);
    expect(screen.getByTestId('employee-name').textContent).toBe('Brian Okello');
    const head = screen.getByTestId('record-header').textContent ?? '';
    expect(head).toContain('Active');
    expect(head).toContain('Art Director');
    expect(head).toContain('Zeus Digital');
    expect(head).toContain('ZG-0019');
    const facts = screen.getByTestId('record-facts').textContent ?? '';
    expect(facts).toContain('2 years, 6 months');
    expect(facts).toContain('12 days');
    expect(facts).toContain('Sarah Namara');
    expect(facts).toContain('Permanent');
  });

  it('gives a colleague the directory view: no pay, history, access or personal details', () => {
    renderView(employee(), NO_PROFILE_ACCESS);
    expect(tabNames()).toEqual(['Overview', 'Employment', 'Leave', 'Skills']);
    const page = document.body.textContent ?? '';
    expect(page).not.toContain('Date of birth');
    expect(page).not.toContain('brian.private@example.com');
    expect(page).not.toContain('4,321,987');
    expect(page).not.toContain('4321987');
    expect(screen.queryByTestId('employee-standing-menu')).toBeNull();
    expect(screen.queryByTestId('employee-edit')).toBeNull();
    expect(screen.queryByTestId('employee-emergency')).toBeNull();
  });

  it('does not open a hidden section from the URL', () => {
    renderView(employee(), NO_PROFILE_ACCESS, {}, '/hr/employees/emp-1?tab=payroll');
    expect(screen.queryByTestId('payroll-slot')).toBeNull();
    expect(screen.getByRole('tab', { name: /Overview/ }).getAttribute('aria-selected')).toBe('true');
  });

  it('gives HR every section and opens the one named in the URL', () => {
    renderView(employee(), HR, {}, '/hr/employees/emp-1?tab=payroll');
    expect(tabNames()).toEqual(['Overview', 'Employment', 'Leave', 'Payroll', 'Skills', 'History', 'System access']);
    expect(screen.queryByTestId('payroll-slot')).not.toBeNull();
  });

  it('never prints the salary on the profile itself', () => {
    renderView(employee(), HR);
    const page = document.body.textContent ?? '';
    expect(page).not.toContain('4,321,987');
    expect(page).not.toContain('4321987');
  });

  it('offers confirmation to HR for someone on probation', () => {
    const h = renderView(employee({ employmentStatus: 'probation' }), HR);
    fireEvent.click(screen.getByTestId('employee-confirm'));
    expect(h.onConfirm).toHaveBeenCalled();
  });

  it('shows a leaver as one, with settlement and reinstatement for HR only', () => {
    const left = employee({
      employmentStatus: 'resigned',
      employmentDates: { joiningDate: ts('2024-06-01T12:00:00'), lastWorkingDate: ts('2026-03-12T12:00:00') },
      employmentPeriods: [{ id: 'p1', startDate: ts('2024-06-01T12:00:00'), endDate: ts('2026-03-12T12:00:00'), endStatus: 'resigned' }],
    } as Partial<Employee>);
    const h = renderView(left, HR);
    const banner = screen.getByTestId('employee-left-banner');
    expect(banner.textContent).toContain('No longer on staff');
    expect(banner.textContent).toContain('12 Mar 2026');
    expect(screen.getByTestId('record-facts').textContent).toContain('1 year, 9 months');
    expect(screen.queryByTestId('employee-standing-menu')).toBeNull();
    expect(screen.queryByTestId('employee-request-leave')).toBeNull();
    fireEvent.click(screen.getByTestId('employee-reinstate'));
    fireEvent.click(screen.getByTestId('employee-settlement'));
    expect(h.onReinstate).toHaveBeenCalled();
    expect(h.onFinalSettlement).toHaveBeenCalled();
  });

  it('hides the leaver actions from a colleague', () => {
    renderView(employee({ employmentStatus: 'terminated' }), NO_PROFILE_ACCESS);
    expect(screen.queryByTestId('employee-left-banner')).not.toBeNull();
    expect(screen.queryByTestId('employee-reinstate')).toBeNull();
    expect(screen.queryByTestId('employee-settlement')).toBeNull();
  });

  it('says tenure is unknown rather than inventing one', () => {
    renderView(employee({ employmentDates: {} } as Partial<Employee>), HR);
    const facts = screen.getByTestId('record-facts').textContent ?? '';
    expect(facts).toContain('No joining date on record');
    expect(facts).not.toContain('0 months');
  });

  it('lists leave requests newest first, and says when the read failed', () => {
    const requests = [
      { id: 'l1', leaveType: 'annual', status: 'approved', totalWorkingDays: 5, startDate: ts('2026-08-03T12:00:00'), endDate: ts('2026-08-07T12:00:00'), requestNumber: 'LV-001' },
      { id: 'l2', leaveType: 'sick', status: 'pending_approval', totalWorkingDays: 1, startDate: ts('2026-12-01T12:00:00'), endDate: ts('2026-12-01T12:00:00'), requestNumber: 'LV-002' },
    ] as never[];
    renderView(employee(), HR, { leaveRequests: requests }, '/hr/employees/emp-1?tab=leave');
    const text = screen.getByTestId('employee-leave-requests').textContent ?? '';
    expect(text.indexOf('LV-002')).toBeLessThan(text.indexOf('LV-001'));
    expect(text).toContain('Pending Approval');
  });

  it('reports a failed leave read in place of the list', () => {
    renderView(employee(), HR, { leaveError: 'Missing or insufficient permissions.' }, '/hr/employees/emp-1?tab=leave');
    expect(screen.getByRole('alert').textContent).toContain('Leave requests could not be loaded');
  });

  it('shows history as sentences, with values only for standing and position', () => {
    const audit = [
      { id: 'a1', action: 'status_changed', field: 'employmentStatus', oldValue: 'probation', newValue: 'active', changedBy: 'u-hr', changedAt: ts('2026-01-10T09:00:00'), reason: 'Passed probation' },
      { id: 'a2', action: 'updated', field: 'customFields.basicSalary', oldValue: 3_000_000, newValue: 4_321_987, changedBy: 'u-hr', changedAt: ts('2026-02-01T09:00:00') },
    ] as unknown as EmployeeAuditEntry[];
    renderView(employee(), HR, { audit }, '/hr/employees/emp-1?tab=history');
    const text = screen.getByTestId('employee-history').textContent ?? '';
    expect(text).toContain('Probation → Active');
    expect(text).toContain('Passed probation');
    expect(text).toContain('Grace Achieng');
    expect(text).toContain('Basic Salary changed');
    expect(text).not.toContain('4,321,987');
    expect(text).not.toContain('4321987');
    expect(text).not.toContain('3000000');
  });
});

describe('employeeProfile helpers', () => {
  it('grants nothing to a signed-in person who is not HR', () => {
    expect(resolveProfileAccess('someone@labyrinth.ug', { globalRole: 'member', homeOrgId: 'labyrinth' })).toEqual(NO_PROFILE_ACCESS);
    expect(resolveProfileAccess('someone@labyrinth.ug', null)).toEqual(NO_PROFILE_ACCESS);
    expect(resolveProfileAccess(null, undefined)).toEqual(NO_PROFILE_ACCESS);
  });

  it('lets an admin manage standing and see every section', () => {
    expect(resolveProfileAccess('hr@zeusgroup.co.ug', { globalRole: 'admin', homeOrgId: 'zeus-group' })).toEqual(HR);
  });

  it('measures a leaver\'s service to the day they left', () => {
    const t = tenureOf(
      employee({
        employmentStatus: 'resigned',
        employmentDates: { joiningDate: ts('2024-06-01T12:00:00'), lastWorkingDate: ts('2026-03-12T12:00:00') },
      } as Partial<Employee>),
      NOW,
    );
    expect(t.value).toBe('1 year, 9 months');
    expect(t.hint).toBe('1 Jun 2024 to 12 Mar 2026');
  });

  it('prints no value for a field outside the short list', () => {
    expect(describeAuditEntry({ action: 'updated', field: 'customFields.basicSalary', oldValue: 1, newValue: 2 })).toEqual({
      title: 'Basic Salary changed',
      change: null,
    });
    expect(describeAuditEntry({ action: 'created' })).toEqual({ title: 'Record created', change: null });
  });
});
