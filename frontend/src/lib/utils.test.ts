import { describe, it, expect } from 'vitest';
import { formatCurrency, formatDate, employeeInitials } from '@/lib/utils';

describe('formatCurrency', () => {
  it('formats ZAR currency correctly', () => {
    const r = formatCurrency(1250.5, 'ZAR');
    expect(r).toContain('R');
    expect(r).toMatch(/\d/);
    expect(formatCurrency(0, 'ZAR')).toContain('R');
    expect(formatCurrency(1000000, 'ZAR')).toMatch(/\d{3}/);
  });

  it('handles negative values', () => {
    const result = formatCurrency(-500, 'ZAR');
    expect(result).toContain('-');
    expect(result).toContain('500');
  });
});

describe('formatDate', () => {
  it('formats a date string', () => {
    const result = formatDate('2026-12-09T10:00:00Z');
    expect(result).toContain('Dec');
    expect(result).toContain('2026');
  });
});

describe('employeeInitials', () => {
  it('returns initials', () => {
    expect(employeeInitials('Henry', 'Ndlovu')).toBe('HN');
    expect(employeeInitials('Henry', '')).toBe('H');
    expect(employeeInitials('', 'Ndlovu')).toBe('N');
    expect(employeeInitials('', '')).toBe('');
  });
});
