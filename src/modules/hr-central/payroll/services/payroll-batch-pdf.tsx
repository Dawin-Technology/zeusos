/**
 * Payroll batch PDF: a print-ready export of a whole batch.
 *
 * Same font and company footer as the payslip and payroll report PDFs.
 * Renders the batch summary, the statutory breakdown and a per-employee
 * table.
 *
 * Allocation-aware: a person split across companies is scaled to this
 * batch company's share, exactly like the on-screen BatchEmployeesPanel, so
 * the printed totals reconcile with the header.
 */

import {
  Document,
  Page,
  View,
  Text,
  StyleSheet,
  pdf,
  Font,
} from '@react-pdf/renderer';
import { format } from 'date-fns';
import { DEFAULT_COMPANY_INFO } from './payroll-pdf-generator';
import type { PayrollBatch } from '../types/payroll-batch.types';
import type { EmployeePayroll } from '../types/payroll.types';
import { employeeCompanyLabel as companyLabel } from '../../config/employee.constants';
import type { FormatOverlay } from './payrollFormat';
import {
  getEmployeeSubsidiaryAllocation,
  isHostSubsidiary,
} from './payroll-batch.service';

// Outfit, the family the payslip PDFs register. Re-registering the
// same family is harmless (react-pdf dedupes by family + src).
Font.register({
  family: 'Outfit',
  fonts: [
    { src: 'https://cdn.jsdelivr.net/fontsource/fonts/outfit@latest/latin-300-normal.ttf', fontWeight: 300 },
    { src: 'https://cdn.jsdelivr.net/fontsource/fonts/outfit@latest/latin-400-normal.ttf', fontWeight: 400 },
    { src: 'https://cdn.jsdelivr.net/fontsource/fonts/outfit@latest/latin-500-normal.ttf', fontWeight: 500 },
    { src: 'https://cdn.jsdelivr.net/fontsource/fonts/outfit@latest/latin-600-normal.ttf', fontWeight: 600 },
    { src: 'https://cdn.jsdelivr.net/fontsource/fonts/outfit@latest/latin-700-normal.ttf', fontWeight: 700 },
  ],
});


/** The house look for payroll documents. */
const PDF_THEME_COLORS = {
  primary: '#2196F3',
  text: '#333333',
  textLight: '#666666',
  border: '#E0E0E0',
  borderLight: '#F0F0F0',
  background: '#F5F5F5',
  backgroundLight: '#FAFAFA',
  white: '#FFFFFF',
} as const;


const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function ugx(n: number): string {
  return `UGX ${Math.round(n || 0).toLocaleString()}`;
}

function statusLabel(status: string): string {
  return status
    .split('_')
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function payMethodLabel(method: string): string {
  return (method || '').replace(/_/g, ' ');
}

interface ScaledRow {
  name: string;
  number: string;
  factor: number;
  isHost: boolean;
  gross: number;
  paye: number;
  nssf: number;
  deductions: number;
  net: number;
  method: string;
}

function scaleRows(payrolls: EmployeePayroll[], subsidiaryId: string): ScaledRow[] {
  return payrolls.map(p => {
    const factor = getEmployeeSubsidiaryAllocation(p, subsidiaryId);
    const isHost = isHostSubsidiary(p, subsidiaryId);
    const voluntary = (p.totalVoluntaryDeductions || 0) * factor;
    return {
      name: p.employeeName,
      number: p.employeeNumber,
      factor,
      isHost,
      gross: (p.grossPay || 0) * factor,
      paye: isHost ? (p.payeBreakdown?.netPAYE ?? 0) : 0,
      nssf: isHost ? (p.nssfBreakdown?.employeeContribution ?? 0) : 0,
      deductions: isHost ? (p.totalDeductions || 0) : voluntary,
      net: (p.netPay || 0) * factor,
      method: p.paymentMethod,
    };
  });
}

const STATUTORY_TYPES = ['paye', 'nssf_employee', 'lst'];

interface DeductionLine {
  label: string;
  amount: number;
}

interface EmployeeDeductionDetail {
  name: string;
  number: string;
  factor: number;
  isHost: boolean;
  gross: number;
  net: number;
  lines: DeductionLine[];
  total: number;
}

/**
 * Per-employee deduction breakdown, allocation-aware in the same way as
 * the on-screen BatchEmployeesPanel expanded row: on a recipient sub-batch
 * the statutory lines (PAYE / NSSF / LST) read 0 because they are filed by
 * the host, and voluntary lines are scaled to this subsidiary's share.
 */
function deductionDetails(payrolls: EmployeePayroll[], subsidiaryId: string): EmployeeDeductionDetail[] {
  return payrolls.map(p => {
    const factor = getEmployeeSubsidiaryAllocation(p, subsidiaryId);
    const isHost = isHostSubsidiary(p, subsidiaryId);
    const lines: DeductionLine[] = (p.deductions || []).map(d => {
      const isStatutory = STATUTORY_TYPES.includes(d.type);
      const amount = isHost ? d.amount : (isStatutory ? 0 : (d.amount || 0) * factor);
      const m = d.metadata;
      const installment =
        m && m.installmentNumber != null && m.totalInstallments != null
          ? ` (${m.installmentNumber}/${m.totalInstallments}${
              m.balanceRemaining != null ? `, bal ${ugx(m.balanceRemaining)}` : ''
            })`
          : '';
      return { label: `${d.description}${installment}`, amount };
    });
    const total = isHost
      ? (p.totalDeductions || 0)
      : lines.reduce((s, l) => s + l.amount, 0);
    return {
      name: p.employeeName,
      number: p.employeeNumber,
      factor,
      isHost,
      gross: (p.grossPay || 0) * factor,
      net: (p.netPay || 0) * factor,
      lines,
      total,
    };
  });
}

/** The styles in one accent colour. */
function makeStyles(primary: string) {
  const c = { ...PDF_THEME_COLORS, primary };
  return StyleSheet.create({
  page: {
    padding: 40,
    paddingBottom: 70,
    fontFamily: 'Outfit',
    fontWeight: 400,
    fontSize: 9,
    color: c.text,
    backgroundColor: c.white,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: c.border,
  },
  title: { fontSize: 22, fontWeight: 700, color: c.primary },
  subtitle: { fontSize: 11, fontWeight: 500, color: c.text, marginTop: 4 },
  ref: { fontSize: 9, fontWeight: 400, color: c.textLight, marginTop: 4 },
  companyName: { fontSize: 15, fontWeight: 700, color: c.primary, textAlign: 'right' },
  companyMeta: { fontSize: 8, fontWeight: 400, color: c.textLight, textAlign: 'right', marginTop: 2 },

  metaRow: { flexDirection: 'row', marginBottom: 16 },
  metaCell: { flex: 1, paddingRight: 10 },
  metaLabel: { fontSize: 7.5, fontWeight: 400, color: c.textLight, textTransform: 'uppercase', marginBottom: 2 },
  metaValue: { fontSize: 10, fontWeight: 600, color: c.text },

  summaryRow: { flexDirection: 'row', marginBottom: 16, gap: 10 },
  summaryCard: {
    flex: 1,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 4,
    padding: 10,
    backgroundColor: c.backgroundLight,
  },
  summaryCardPrimary: {
    flex: 1,
    borderRadius: 4,
    padding: 10,
    backgroundColor: c.primary,
  },
  summaryLabel: { fontSize: 7.5, fontWeight: 500, color: c.textLight, textTransform: 'uppercase', marginBottom: 3 },
  summaryLabelOnDark: { fontSize: 7.5, fontWeight: 500, color: '#E9D6E4', textTransform: 'uppercase', marginBottom: 3 },
  summaryValue: { fontSize: 13, fontWeight: 700, color: c.text },
  summaryValueOnDark: { fontSize: 13, fontWeight: 700, color: c.white },

  sectionLabel: {
    fontSize: 9,
    fontWeight: 600,
    color: c.text,
    borderBottomWidth: 1,
    borderBottomColor: c.border,
    paddingBottom: 3,
    marginBottom: 8,
    textTransform: 'uppercase',
  },
  statRow: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 18 },
  statCell: { width: '25%', marginBottom: 6 },
  statLabel: { fontSize: 8, color: c.textLight, marginBottom: 2 },
  statValue: { fontSize: 10, fontWeight: 600 },

  table: { marginBottom: 10 },
  tHead: { flexDirection: 'row', backgroundColor: c.primary, paddingVertical: 5, paddingHorizontal: 4 },
  tHeadText: { color: c.white, fontSize: 8, fontWeight: 600 },
  tRow: {
    flexDirection: 'row',
    paddingVertical: 4,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: c.borderLight,
  },
  tRowAlt: { backgroundColor: c.backgroundLight },
  tCell: { fontSize: 8.5 },
  tCellMuted: { fontSize: 7, color: c.textLight },
  tFoot: {
    flexDirection: 'row',
    paddingVertical: 5,
    paddingHorizontal: 4,
    borderTopWidth: 1.5,
    borderTopColor: c.primary,
    backgroundColor: c.background,
  },
  tFootText: { fontSize: 8.5, fontWeight: 700 },

  // Column widths (sum ~100)
  colIdx: { width: '4%' },
  colName: { width: '26%' },
  colNum: { width: '14%', textAlign: 'right' },
  colMethod: { width: '14%', textAlign: 'right' },

  chip: { fontSize: 6.5, color: c.primary, fontWeight: 600 },

  // ---- Deductions detail sheet ----
  detailBlock: {
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 4,
    marginBottom: 8,
    padding: 8,
  },
  detailHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    borderBottomWidth: 1,
    borderBottomColor: c.borderLight,
    paddingBottom: 4,
    marginBottom: 5,
  },
  detailName: { fontSize: 9.5, fontWeight: 600, color: c.text },
  detailNumber: { fontSize: 7, color: c.textLight, marginTop: 1 },
  detailNetLabel: { fontSize: 7, color: c.textLight, textAlign: 'right' },
  detailNetValue: { fontSize: 10, fontWeight: 700, color: c.primary, textAlign: 'right' },
  detailGross: { fontSize: 7.5, color: c.textLight, textAlign: 'right', marginTop: 1 },
  dLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 1.5,
  },
  dLineLabel: { fontSize: 8.5, color: c.text, flex: 1, paddingRight: 8 },
  dLineAmount: { fontSize: 8.5, color: c.text, width: 90, textAlign: 'right' },
  dTotalLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: c.borderLight,
    marginTop: 3,
    paddingTop: 3,
  },
  dTotalLabel: { fontSize: 8.5, fontWeight: 700, color: c.text, flex: 1 },
  dTotalAmount: { fontSize: 8.5, fontWeight: 700, color: c.text, width: 90, textAlign: 'right' },
  detailNote: { fontSize: 7, color: c.textLight, marginTop: 3 },
  detailEmpty: { fontSize: 8, color: c.textLight },

  footer: {
    position: 'absolute',
    bottom: 28,
    left: 40,
    right: 40,
    borderTopWidth: 1,
    borderTopColor: c.border,
    paddingTop: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  footerText: { fontSize: 7.5, color: c.textLight, marginBottom: 2 },
  footerWebsite: { fontSize: 7.5, fontWeight: 500, color: c.primary },
});
}

const DEFAULT_STYLES = makeStyles(PDF_THEME_COLORS.primary);


function numCol(extra?: object) {
  return { width: '19%', textAlign: 'right' as const, ...extra };
}

interface DocProps {
  batch: PayrollBatch;
  payrolls: EmployeePayroll[];
  subsidiaryName: string;
  generatedAt: Date;
  /** The report format's accent and footer line; absent → the house look. */
  brand?: FormatOverlay;
}

function PayrollBatchPdfDocument({ batch, payrolls, subsidiaryName, generatedAt, brand = {} }: DocProps) {
  const styles = brand.accent ? makeStyles(brand.accent) : DEFAULT_STYLES;
  const rows = scaleRows(payrolls, batch.subsidiaryId);
  const details = deductionDetails(payrolls, batch.subsidiaryId);
  const periodLabel = `${MONTHS[(batch.month || 1) - 1]} ${batch.year}`;
  const company = DEFAULT_COMPANY_INFO;

  const totals = rows.reduce(
    (a, r) => ({
      gross: a.gross + r.gross,
      paye: a.paye + r.paye,
      nssf: a.nssf + r.nssf,
      deductions: a.deductions + r.deductions,
      net: a.net + r.net,
    }),
    { gross: 0, paye: 0, nssf: 0, deductions: 0, net: 0 },
  );

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        {/* Header */}
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Payroll Batch</Text>
            <Text style={styles.subtitle}>{subsidiaryName} • {periodLabel}</Text>
            <Text style={styles.ref}>Ref: {batch.batchNumber}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.companyName}>{company.name}</Text>
            <Text style={styles.companyMeta}>{company.address}</Text>
            <Text style={styles.companyMeta}>{company.city}</Text>
          </View>
        </View>

        {/* Meta */}
        <View style={styles.metaRow}>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Period</Text>
            <Text style={styles.metaValue}>{periodLabel}</Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Pay date</Text>
            <Text style={styles.metaValue}>
              {batch.paymentDate ? format(new Date(batch.paymentDate), 'dd MMM yyyy') : '—'}
            </Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Status</Text>
            <Text style={styles.metaValue}>{statusLabel(batch.status)}</Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Employees</Text>
            <Text style={styles.metaValue}>{batch.employeeCount}</Text>
          </View>
        </View>

        {/* Summary cards */}
        <View style={styles.summaryRow}>
          <View style={styles.summaryCard}>
            <Text style={styles.summaryLabel}>Total Gross</Text>
            <Text style={styles.summaryValue}>{ugx(batch.totalGross)}</Text>
          </View>
          <View style={styles.summaryCard}>
            <Text style={styles.summaryLabel}>Total Deductions</Text>
            <Text style={styles.summaryValue}>{ugx(batch.totalDeductions)}</Text>
          </View>
          <View style={styles.summaryCardPrimary}>
            <Text style={styles.summaryLabelOnDark}>Total Net Pay</Text>
            <Text style={styles.summaryValueOnDark}>{ugx(batch.totalNetPay)}</Text>
          </View>
        </View>

        {/* Statutory breakdown */}
        <Text style={styles.sectionLabel}>Statutory deductions</Text>
        <View style={styles.statRow}>
          <View style={styles.statCell}>
            <Text style={styles.statLabel}>PAYE</Text>
            <Text style={styles.statValue}>{ugx(batch.totalPAYE)}</Text>
          </View>
          <View style={styles.statCell}>
            <Text style={styles.statLabel}>NSSF (Employee)</Text>
            <Text style={styles.statValue}>{ugx(batch.totalNSSFEmployee)}</Text>
          </View>
          <View style={styles.statCell}>
            <Text style={styles.statLabel}>NSSF (Employer)</Text>
            <Text style={styles.statValue}>{ugx(batch.totalNSSFEmployer)}</Text>
          </View>
          <View style={styles.statCell}>
            <Text style={styles.statLabel}>LST</Text>
            <Text style={styles.statValue}>{ugx(batch.totalLST)}</Text>
          </View>
        </View>

        {/* Employee table */}
        <Text style={styles.sectionLabel}>Employees ({rows.length})</Text>
        <View style={styles.table}>
          <View style={styles.tHead}>
            <Text style={[styles.tHeadText, styles.colIdx]}>#</Text>
            <Text style={[styles.tHeadText, styles.colName]}>Employee</Text>
            <Text style={[styles.tHeadText, numCol()]}>Gross</Text>
            <Text style={[styles.tHeadText, numCol()]}>PAYE</Text>
            <Text style={[styles.tHeadText, numCol()]}>NSSF</Text>
            <Text style={[styles.tHeadText, numCol()]}>Deductions</Text>
            <Text style={[styles.tHeadText, numCol()]}>Net pay</Text>
            <Text style={[styles.tHeadText, styles.colMethod]}>Pay via</Text>
          </View>
          {rows.map((r, i) => (
            <View key={`${r.number}-${i}`} style={[styles.tRow, ...(i % 2 ? [styles.tRowAlt] : [])]} wrap={false}>
              <Text style={[styles.tCell, styles.colIdx]}>{i + 1}</Text>
              <View style={styles.colName}>
                <Text style={styles.tCell}>
                  {r.name}
                  {r.factor < 1 ? <Text style={styles.chip}>  {r.isHost ? 'host' : 'recipient'} {(r.factor * 100).toFixed(0)}%</Text> : null}
                </Text>
                <Text style={styles.tCellMuted}>{r.number}</Text>
              </View>
              <Text style={[styles.tCell, numCol()]}>{ugx(r.gross)}</Text>
              <Text style={[styles.tCell, numCol()]}>{ugx(r.paye)}</Text>
              <Text style={[styles.tCell, numCol()]}>{ugx(r.nssf)}</Text>
              <Text style={[styles.tCell, numCol()]}>{ugx(r.deductions)}</Text>
              <Text style={[styles.tCell, numCol({ fontWeight: 600 })]}>{ugx(r.net)}</Text>
              <Text style={[styles.tCellMuted, styles.colMethod]}>{payMethodLabel(r.method)}</Text>
            </View>
          ))}
          <View style={styles.tFoot}>
            <Text style={[styles.tFootText, styles.colIdx]}> </Text>
            <Text style={[styles.tFootText, styles.colName]}>Totals ({rows.length})</Text>
            <Text style={[styles.tFootText, numCol()]}>{ugx(totals.gross)}</Text>
            <Text style={[styles.tFootText, numCol()]}>{ugx(totals.paye)}</Text>
            <Text style={[styles.tFootText, numCol()]}>{ugx(totals.nssf)}</Text>
            <Text style={[styles.tFootText, numCol()]}>{ugx(totals.deductions)}</Text>
            <Text style={[styles.tFootText, numCol()]}>{ugx(totals.net)}</Text>
            <Text style={[styles.tFootText, styles.colMethod]}> </Text>
          </View>
        </View>

        {/* Deductions detail sheet — starts on a fresh page */}
        <View break>
          <Text style={styles.title}>Deductions detail</Text>
          <Text style={styles.subtitle}>{subsidiaryName} • {periodLabel} • Ref: {batch.batchNumber}</Text>
          <View style={{ height: 12 }} />
          {details.map((d, i) => (
            <View key={`${d.number}-${i}`} style={styles.detailBlock} wrap={false}>
              <View style={styles.detailHead}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.detailName}>
                    {i + 1}. {d.name}
                    {d.factor < 1 ? <Text style={styles.chip}>  {d.isHost ? 'host' : 'recipient'} {(d.factor * 100).toFixed(0)}%</Text> : null}
                  </Text>
                  <Text style={styles.detailNumber}>{d.number}</Text>
                </View>
                <View>
                  <Text style={styles.detailNetLabel}>Net pay</Text>
                  <Text style={styles.detailNetValue}>{ugx(d.net)}</Text>
                  <Text style={styles.detailGross}>Gross {ugx(d.gross)}</Text>
                </View>
              </View>

              {d.lines.length === 0 ? (
                <Text style={styles.detailEmpty}>No deductions applied.</Text>
              ) : (
                <>
                  {d.lines.map((l, j) => (
                    <View key={j} style={styles.dLine}>
                      <Text style={styles.dLineLabel}>{l.label}</Text>
                      <Text style={styles.dLineAmount}>{ugx(l.amount)}</Text>
                    </View>
                  ))}
                  <View style={styles.dTotalLine}>
                    <Text style={styles.dTotalLabel}>Total deductions</Text>
                    <Text style={styles.dTotalAmount}>{ugx(d.total)}</Text>
                  </View>
                </>
              )}

              {!d.isHost && d.factor < 1 && (
                <Text style={styles.detailNote}>
                  Recipient view: statutory items (PAYE / NSSF / LST) are filed by the host company
                  and shown as 0 here; voluntary deductions reflect this subsidiary&apos;s {(d.factor * 100).toFixed(0)}% share.
                </Text>
              )}
            </View>
          ))}
        </View>

        {/* Footer */}
        <View style={styles.footer} fixed>
          <View style={{ flex: 1 }}>
            <Text style={styles.footerText}>{brand.footerLeft || `${company.name}, ${company.address}`}</Text>
            <Text style={styles.footerWebsite}>Confidential payroll document</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.footerText}>Generated {format(generatedAt, 'dd MMM yyyy, HH:mm')}</Text>
            <Text
              style={styles.footerText}
              render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`}
            />
          </View>
        </View>
      </Page>
    </Document>
  );
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Generate and download the branded PDF for a payroll batch.
 *
 * @param subsidiaryName resolved display name for the batch subsidiary
 *   (falls back to the name stored on the batch).
 */
export async function downloadPayrollBatchPdf(
  batch: PayrollBatch,
  payrolls: EmployeePayroll[],
  subsidiaryName?: string,
  generatedAt: Date = new Date(),
): Promise<void> {
  const name = subsidiaryName || batch.subsidiaryName || companyLabel(batch.subsidiaryId);
  const brand: FormatOverlay = {};
  const doc = (
    <PayrollBatchPdfDocument
      batch={batch}
      payrolls={payrolls}
      subsidiaryName={name}
      generatedAt={generatedAt}
      brand={brand}
    />
  );
  const blob = await pdf(doc).toBlob();
  triggerDownload(blob, `Payroll-Batch-${batch.batchNumber}.pdf`);
}

export { PayrollBatchPdfDocument };
