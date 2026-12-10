import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  calculateLineItems,
  applyDocumentDiscount,
  round2,
  nextDocumentNumber,
  nextEmployeeNumber,
  calculatePayslip,
} from '../src/lib/calculations.js';

describe('calculateLineItems', () => {
  it('calculates subtotals, discounts, tax, and grand total', () => {
    const result = calculateLineItems([
      { quantity: 2, unitPrice: 100, taxRate: 15, discount: 10 },
      { quantity: 1, unitPrice: 50, taxRate: 15, discount: 0 },
    ]);

    assert.strictEqual(result.subtotal, 230);
    assert.strictEqual(result.discountTotal, 20);
    assert.strictEqual(result.taxTotal, 34.5);
    assert.strictEqual(result.grandTotal, 264.5);
    assert.strictEqual(result.items.length, 2);
    assert.strictEqual(result.items[0].lineTotal, 207);
    assert.strictEqual(result.items[1].lineTotal, 57.5);
  });

  it('handles empty items array', () => {
    const result = calculateLineItems([]);
    assert.strictEqual(result.subtotal, 0);
    assert.strictEqual(result.grandTotal, 0);
    assert.deepStrictEqual(result.items, []);
  });

  it('handles zero tax and discount', () => {
    const result = calculateLineItems([{ quantity: 3, unitPrice: 10, taxRate: 0, discount: 0 }]);
    assert.strictEqual(result.subtotal, 30);
    assert.strictEqual(result.taxTotal, 0);
    assert.strictEqual(result.grandTotal, 30);
  });
});

describe('applyDocumentDiscount', () => {
  it('applies percentage discount', () => {
    const result = applyDocumentDiscount(1000, 10);
    assert.strictEqual(result.discountTotal, 100);
    assert.strictEqual(result.subtotalAfterDiscount, 900);
  });

  it('handles zero discount', () => {
    const result = applyDocumentDiscount(500, 0);
    assert.strictEqual(result.discountTotal, 0);
    assert.strictEqual(result.subtotalAfterDiscount, 500);
  });
});

describe('round2', () => {
  it('rounds to 2 decimals', () => {
    assert.strictEqual(round2(1.005), 1.01);
    assert.strictEqual(round2(2.345), 2.35);
    assert.strictEqual(round2(3.1), 3.1);
  });
});

describe('nextDocumentNumber', () => {
  it('generates sequential numbers', () => {
    assert.strictEqual(nextDocumentNumber([], 'INV'), 'INV-000001');
    assert.strictEqual(nextDocumentNumber(['INV-000001'], 'INV'), 'INV-000002');
    assert.strictEqual(nextDocumentNumber(['INV-000001', 'INV-000005'], 'INV'), 'INV-000006');
  });

  it('ignores non-matching numbers', () => {
    assert.strictEqual(nextDocumentNumber(['Q-000001'], 'INV'), 'INV-000001');
  });
});

describe('nextEmployeeNumber', () => {
  it('generates KD#### employee numbers', () => {
    assert.strictEqual(nextEmployeeNumber([]), 'KD0001');
    assert.strictEqual(nextEmployeeNumber(['KD0001']), 'KD0002');
    assert.strictEqual(nextEmployeeNumber(['KD0001', 'KD0010']), 'KD0011');
    assert.strictEqual(nextEmployeeNumber(['KD0001', 'KD0002', 'KD0003']), 'KD0004');
  });
});

describe('calculatePayslip', () => {
  it('calculates gross earnings, UIF, and net pay', () => {
    const result = calculatePayslip({
      basicSalary: 10000,
      allowances: 2000,
      overtime: 500,
      bonus: 0,
      commission: 0,
      deductions: 0,
    });

    assert.strictEqual(result.gross_earnings, 12500);
    assert.strictEqual(result.uif_employee, 125);
    assert.strictEqual(result.uif_employer, 125);
    assert.strictEqual(result.total_deductions, 125);
    assert.strictEqual(result.net_pay, 12375);
  });

  it('caps UIF at max earnings', () => {
    const result = calculatePayslip({
      basicSalary: 50000,
      allowances: 0,
      overtime: 0,
      bonus: 0,
      commission: 0,
      deductions: 0,
    });
    assert.strictEqual(result.uif_employee, 177.12);
    assert.strictEqual(result.net_pay, 50000 - 177.12);
  });

  it('includes statutory warning note', () => {
    const result = calculatePayslip({ basicSalary: 10000 });
    assert.ok(result.statutory_note.includes('PAYE'));
  });
});
