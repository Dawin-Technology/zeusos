import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { PayeePaymentMethod } from '../../utils/payeeMethods';

const service = vi.hoisted(() => ({
  rows: [] as PayeePaymentMethod[],
  addPaymentMethod: vi.fn(),
  verifyPaymentMethod: vi.fn(),
  retirePaymentMethod: vi.fn(),
  setDefaultPaymentMethod: vi.fn(),
}));

vi.mock('../../services/payroll-finance.service', () => ({
  addPaymentMethod: service.addPaymentMethod,
  verifyPaymentMethod: service.verifyPaymentMethod,
  retirePaymentMethod: service.retirePaymentMethod,
  setDefaultPaymentMethod: service.setDefaultPaymentMethod,
  subscribeToPaymentMethods: (_id: string, onData: (rows: PayeePaymentMethod[]) => void) => {
    onData(service.rows);
    return () => {};
  },
}));
vi.mock('@/shared/people', () => ({ PersonName: ({ id }: { id: string }) => <span>{id}</span> }));

import { PayeePaymentMethodsPanel } from '../PayeePaymentMethodsPanel';

const momo = (over: Partial<PayeePaymentMethod> = {}): PayeePaymentMethod => ({
  id: 'm1', employeeId: 'emp-1', channel: 'mobile_money', label: 'MTN ••3456', status: 'pending', isDefault: false,
  addedBy: 'hr-1', momo: { msisdn: '256772123456', msisdnKey: '772123456', network: 'MTN' }, ...over,
});

beforeEach(() => {
  service.rows = [];
  for (const fn of [service.addPaymentMethod, service.verifyPaymentMethod, service.retirePaymentMethod, service.setDefaultPaymentMethod]) {
    fn.mockReset();
    fn.mockResolvedValue({});
  }
});

describe('PayeePaymentMethodsPanel', () => {
  it('says what happens when there is no method, and hides the number of one there is', () => {
    const { rerender } = render(<PayeePaymentMethodsPanel employeeId="emp-1" currentUserId="hr-1" canManage />);
    expect(screen.getByText(/No payment method yet/)).toBeTruthy();
    service.rows = [momo()];
    rerender(<PayeePaymentMethodsPanel employeeId="emp-2" currentUserId="hr-1" canManage />);
    expect(screen.getByText('MTN ••3456')).toBeTruthy();
    expect(screen.queryByText(/256772123456/)).toBeNull();
  });

  it('does not offer Verify to the person who added the method', () => {
    service.rows = [momo()];
    render(<PayeePaymentMethodsPanel employeeId="emp-1" currentUserId="hr-1" canManage />);
    expect(screen.queryByRole('button', { name: 'Verify' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Retire' })).toBeTruthy();
  });

  it('a second person verifies with a note of what was checked', async () => {
    service.rows = [momo()];
    render(<PayeePaymentMethodsPanel employeeId="emp-1" currentUserId="fin-1" canManage />);
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    const confirm = screen.getAllByRole('button', { name: 'Verify' }).slice(-1)[0] as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('What was checked'), { target: { value: 'Confirmed by call' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(service.verifyPaymentMethod).toHaveBeenCalledWith({
      methodId: 'm1', method: 'document', evidence: 'Confirmed by call', makeDefault: true,
    }));
  });

  it('shows the server’s refusal and keeps the form open', async () => {
    service.rows = [momo({ status: 'verified' })];
    service.retirePaymentMethod.mockRejectedValue(Object.assign(new Error('That payment method is already retired.'), { code: 'functions/failed-precondition' }));
    render(<PayeePaymentMethodsPanel employeeId="emp-1" currentUserId="fin-1" canManage />);
    fireEvent.click(screen.getByRole('button', { name: 'Retire' }));
    fireEvent.change(screen.getByLabelText('Reason for retiring'), { target: { value: 'Account closed' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Retire' }).slice(-1)[0] as HTMLButtonElement);
    await waitFor(() => expect(screen.getByText(/already retired/)).toBeTruthy());
    expect(screen.getByLabelText('Reason for retiring')).toBeTruthy();
  });

  it('is read-only for someone who cannot manage methods', () => {
    service.rows = [momo({ status: 'verified', isDefault: true })];
    render(<PayeePaymentMethodsPanel employeeId="emp-1" currentUserId="x" canManage={false} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Default')).toBeTruthy();
  });
});
