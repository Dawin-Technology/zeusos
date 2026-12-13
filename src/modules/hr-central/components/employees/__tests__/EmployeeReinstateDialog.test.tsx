/**
 * EmployeeReinstateDialog render tests.
 *
 * The employee page needs an authenticated session, so this dialog
 * cannot be checked in the running app — the same gap that made the
 * salary-revision panel ship unseen. These tests are the substitute.
 *
 * They pin the two things that must not be silently wrong: that an
 * impossible return date is refused BEFORE the write is attempted, and
 * that the payload actually reaching the service carries the operator's
 * choices rather than a default.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Timestamp } from 'firebase/firestore';
import type { Employee } from '../../../types/employee.types';

const reinstate = vi.fn();

vi.mock('../../../hooks/useEmployee', () => ({
  useEmployeeActions: () => ({
    reinstate: (...args: unknown[]) => reinstate(...args),
    loading: false,
    error: null,
  }),
}));

import { EmployeeReinstateDialog } from '../EmployeeReinstateDialog';

const ts = (iso: string) => Timestamp.fromDate(new Date(iso));

function terminatedEmployee(over: Partial<Employee> = {}): Employee {
  return {
    id: 'emp-1',
    employeeNumber: 'ZG-0019',
    fullName: 'Brian Okello',
    firstName: 'Brian',
    lastName: 'Okello',
    employmentStatus: 'terminated',
    employmentType: 'permanent',
    employmentDates: {
      joiningDate: ts('2024-06-01'),
      exitDate: ts('2026-03-12'),
      lastWorkingDate: ts('2026-03-12'),
    },
    employmentPeriods: [
      {
        id: 'period-1',
        startDate: ts('2024-06-01'),
        endDate: ts('2026-03-12'),
        endStatus: 'terminated',
      },
    ],
    customFields: { basicSalary: 1_158_167 },
    ...over,
  } as unknown as Employee;
}

function renderDialog(employee: Employee = terminatedEmployee()) {
  const onClose = vi.fn();
  const onSuccess = vi.fn();
  render(
    <EmployeeReinstateDialog
      open
      employee={employee}
      currentUserId="user-1"
      onClose={onClose}
      onSuccess={onSuccess}
    />
  );
  return { onClose, onSuccess };
}

function setDate(value: string) {
  const input = screen.getByLabelText('First day back') as HTMLInputElement;
  fireEvent.change(input, { target: { value } });
}

function setReason(value: string) {
  fireEvent.change(screen.getByLabelText('Reason for reinstatement'), {
    target: { value },
  });
}

describe('EmployeeReinstateDialog', () => {
  beforeEach(() => {
    reinstate.mockReset();
    reinstate.mockResolvedValue({});
  });

  it('names the employee and the day they last worked', () => {
    renderDialog();
    expect(screen.getByText(/ZG-0019/)).toBeTruthy();
    expect(screen.getByText(/2026-03-12/)).toBeTruthy();
  });

  it('states that prior payslips are untouched', () => {
    // Without this the operator has no way to know whether reinstating
    // rewrites the months already paid — the exact fear that leads
    // people to create a second employee record instead.
    renderDialog();
    expect(screen.getByText(/kept as service history/i)).toBeTruthy();
  });

  it('refuses a return date on or before the last working day', async () => {
    renderDialog();
    setReason('Rehired for the fabrication team');
    setDate('2026-03-12');

    await waitFor(() => {
      expect(screen.getByText(/must be after the last working day/i)).toBeTruthy();
    });
    expect((screen.getByRole('button', { name: 'Reinstate' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('requires a reason before it will submit', () => {
    renderDialog();
    setDate('2026-08-01');
    expect((screen.getByRole('button', { name: 'Reinstate' }) as HTMLButtonElement).disabled).toBe(true);

    setReason('Rehired for the fabrication team');
    expect((screen.getByRole('button', { name: 'Reinstate' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('submits the operator’s choices, not defaults', async () => {
    const { onSuccess } = renderDialog();
    setDate('2026-08-01');
    setReason('Rehired for the fabrication team');
    fireEvent.click(screen.getByRole('button', { name: 'Reinstate' }));

    await waitFor(() => expect(reinstate).toHaveBeenCalledTimes(1));
    expect(reinstate.mock.calls[0][0]).toMatchObject({
      employeeId: 'emp-1',
      newStatus: 'active',
      serviceContinuity: 'continuous',
      reason: 'Rehired for the fabrication team',
      restoreSystemAccess: false,
    });
    expect(reinstate.mock.calls[0][0].reinstatementDate).toContain('2026-08-01');
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
  });

  it('leaves the salary out of the payload when the field is blank', async () => {
    renderDialog();
    setDate('2026-08-01');
    setReason('Rehired for the fabrication team');
    fireEvent.click(screen.getByRole('button', { name: 'Reinstate' }));

    await waitFor(() => expect(reinstate).toHaveBeenCalled());
    expect(reinstate.mock.calls[0][0].basicSalary).toBeUndefined();
  });

  it('cannot restore a login that does not exist', () => {
    renderDialog(terminatedEmployee({ systemAccess: undefined }));
    const checkbox = screen.getByRole('checkbox', { name: /Restore system login/i });
    expect(checkbox.getAttribute('disabled')).not.toBeNull();
    expect(screen.getByText(/no system account/i)).toBeTruthy();
  });
});
