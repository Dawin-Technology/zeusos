/**
 * Pay for the people on screen, from `employee_pay` (services/employeePay.ts).
 * A caller who may not read pay gets an empty map, so every figure reads 0
 * rather than failing the page.
 */

import { useCallback, useEffect, useState } from 'react';

import { payOf, type EmployeePay, type PayAmounts } from '../services/employeePay';
import { getEmployeePayRecord, listEmployeePayRecords } from '../services/employeePay.service';

type WithCustomFields = { id: string; customFields?: Record<string, unknown> };

/** Every pay record, with `payFor(employee)` falling back to the legacy fields. */
export function useEmployeePayRecords() {
  const [records, setRecords] = useState<Map<string, PayAmounts>>(() => new Map());
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    listEmployeePayRecords().then((map) => {
      if (cancelled) return;
      setRecords(map);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [version]);

  const payFor = useCallback(
    (employee: WithCustomFields | null | undefined): EmployeePay =>
      payOf(employee ? records.get(employee.id) : null, employee ?? null),
    [records],
  );

  return { records, payFor, loading, refresh: () => setVersion((v) => v + 1) };
}

/** One person's pay. Null while loading. */
export function useEmployeePay(employee: WithCustomFields | null | undefined): EmployeePay | null {
  const [pay, setPay] = useState<EmployeePay | null>(null);
  const id = employee?.id;
  useEffect(() => {
    if (!id) { setPay(null); return; }
    let cancelled = false;
    getEmployeePayRecord(id).then((record) => {
      if (!cancelled) setPay(payOf(record, employee ?? null));
    });
    return () => { cancelled = true; };
    // The employee object changes identity on every snapshot; its id is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return pay;
}
