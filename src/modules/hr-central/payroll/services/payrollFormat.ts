/**
 * How a payroll PDF may be dressed. ZeusOS has no report-format settings yet,
 * so the generators pass an empty overlay and the built-in look applies.
 */
export interface FormatOverlay {
  /** Accent colour (hex). */
  accent?: string;
  /** Footer text, left side. */
  footerLeft?: string;
}
