/**
 * Document calculation utilities for quotes and invoices.
 * Pure functions - no external dependencies, easy to unit test.
 */

/**
 * Calculate line item totals from an array of line items.
 * Each item: { quantity, unitPrice, taxRate, discount }
 * Returns { itemsWithTotals, subtotal, discountTotal, taxTotal, grandTotal }
 */
export function calculateLineItems(items) {
  const itemsWithTotals = items.map((item) => {
    const quantity = Number(item.quantity) || 0;
    const unitPrice = Number(item.unitPrice) || 0;
    const taxRate = Number(item.taxRate) || 0;
    const discount = Number(item.discount) || 0;

    const lineSubtotal = quantity * unitPrice;
    const lineDiscount = lineSubtotal * (discount / 100);
    const taxable = lineSubtotal - lineDiscount;
    const tax = taxable * (taxRate / 100);
    const lineTotal = taxable + tax;

    return {
      ...item,
      quantity,
      unitPrice,
      taxRate,
      discount,
      lineSubtotal,
      lineDiscount,
      taxable,
      tax,
      lineTotal,
    };
  });

  const subtotal = itemsWithTotals.reduce((sum, it) => sum + it.lineSubtotal - it.lineDiscount, 0);
  const discountTotal = itemsWithTotals.reduce((sum, it) => sum + it.lineDiscount, 0);
  const taxTotal = itemsWithTotals.reduce((sum, it) => sum + it.tax, 0);
  const grandTotal = subtotal + taxTotal;

  return {
    items: itemsWithTotals,
    subtotal: round2(subtotal),
    discountTotal: round2(discountTotal),
    taxTotal: round2(taxTotal),
    grandTotal: round2(grandTotal),
  };
}

/**
 * Apply a document-level discount percentage to a subtotal.
 */
export function applyDocumentDiscount(subtotal, discountPercent) {
  const discount = Number(discountPercent) || 0;
  const discountTotal = subtotal * (discount / 100);
  return {
    discountTotal: round2(discountTotal),
    subtotalAfterDiscount: round2(subtotal - discountTotal),
  };
}

/**
 * Round a number to 2 decimal places.
 */
export function round2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Generate the next document number in the format PREFIX-000001.
 */
export function nextDocumentNumber(existingNumbers, prefix) {
  let next = 1;
  for (const num of existingNumbers || []) {
    if (!num) continue;
    const m = String(num).match(new RegExp(`^${prefix}-(\\d+)$`));
    if (m) {
      const n = parseInt(m[1], 10);
      if (n >= next) next = n + 1;
    }
  }
  return `${prefix}-${String(next).padStart(6, '0')}`;
}

/**
 * Generate an employee number in KD#### format.
 */
export function nextEmployeeNumber(existingNumbers) {
  let next = 1;
  for (const num of existingNumbers || []) {
    if (!num) continue;
    const m = String(num).match(/^KD(\d+)$/i);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n >= next) next = n + 1;
    }
  }
  return `KD${String(next).padStart(4, '0')}`;
}

/**
 * South African payroll statutory calculations.
 * NOTE: PAYE uses SARS progressive tables which are NOT implemented here.
 * UIF is 1% of remuneration capped at UIF_MAX_EARNINGS (employee + employer).
 */
export function calculatePayslip({
  basicSalary = 0,
  allowances = 0,
  overtime = 0,
  bonus = 0,
  commission = 0,
  deductions = 0,
  uifRate = 0.01,
  uifMaxEarnings = 17712,
  payeRate = 0, // placeholder - must be verified against SARS tables
}) {
  const basic = Number(basicSalary) || 0;
  const allow = Number(allowances) || 0;
  const ot = Number(overtime) || 0;
  const bon = Number(bonus) || 0;
  const comm = Number(commission) || 0;
  const ded = Number(deductions) || 0;

  const grossEarnings = round2(basic + allow + ot + bon + comm);
  const uifEarnings = Math.min(grossEarnings, uifMaxEarnings);
  const uifEmployee = round2(uifEarnings * uifRate);
  const uifEmployer = round2(uifEarnings * uifRate);
  const paye = round2(grossEarnings * payeRate);
  const totalDeductions = round2(ded + uifEmployee + paye);
  const netPay = round2(grossEarnings - totalDeductions);

  return {
    basic_salary: round2(basic),
    allowances: round2(allow),
    overtime: round2(ot),
    bonus: round2(bon),
    commission: round2(comm),
    gross_earnings: grossEarnings,
    paye,
    uif_employee: uifEmployee,
    uif_employer: uifEmployer,
    total_deductions: totalDeductions,
    net_pay: netPay,
    statutory_note: 'PAYE calculation not yet implemented - verify against current SARS tables before use.',
  };
}
