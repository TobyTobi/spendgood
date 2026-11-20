import { describe, expect, it } from 'vitest';
import { divideCeil, formatMoney, parseMoney, percent, percentChange, sum, toDecimalString } from '@/lib/money';

describe('parseMoney', () => {
  it('parses plain and formatted values into integer cents', () => {
    expect(parseMoney('12')).toBe(1200);
    expect(parseMoney('12.3')).toBe(1230);
    expect(parseMoney('12.34')).toBe(1234);
    expect(parseMoney('1,234.56')).toBe(123456);
    expect(parseMoney('$1,234.56')).toBe(123456);
    expect(parseMoney('-0.01')).toBe(-1);
    expect(parseMoney('(45.10)')).toBe(-4510);
    expect(parseMoney(1450.5)).toBe(145050);
  });
  it('avoids floating point error (0.1 + 0.2 problem)', () => {
    expect(parseMoney('0.1')! + parseMoney('0.2')!).toBe(parseMoney('0.3'));
    expect(sum([parseMoney('19.99')!, parseMoney('0.01')!])).toBe(2000);
  });
  it('rejects invalid input and more than 2 decimals', () => {
    expect(parseMoney('abc')).toBeNull();
    expect(parseMoney('1.234')).toBeNull();
    expect(parseMoney('')).toBeNull();
    expect(parseMoney('1e5')).toBeNull();
    expect(parseMoney(null)).toBeNull();
  });
});

describe('toDecimalString', () => {
  it('formats cents with exactly two decimals', () => {
    expect(toDecimalString(0)).toBe('0.00');
    expect(toDecimalString(5)).toBe('0.05');
    expect(toDecimalString(123456)).toBe('1234.56');
    expect(toDecimalString(-1230)).toBe('-12.30');
  });
  it('round-trips with parseMoney', () => {
    for (const c of [1, 99, 100, 101, 999999, -42]) expect(parseMoney(toDecimalString(c))).toBe(c);
  });
});

describe('percent and percentChange', () => {
  it('returns null on division by zero', () => {
    expect(percent(100, 0)).toBeNull();
    expect(percentChange(100, 0)).toBeNull();
  });
  it('rounds half away from zero to one decimal', () => {
    expect(percent(1, 3)).toBe(33.3);
    expect(percent(2, 3)).toBe(66.7);
    expect(percent(-1, 8)).toBe(-12.5);
    expect(percent(7000, 10000)).toBe(70);
  });
  it('computes change relative to the absolute previous value', () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(50, 100)).toBe(-50);
    expect(percentChange(-50, -100)).toBe(50);
  });
});

describe('divideCeil / formatMoney', () => {
  it('rounds required savings up so targets are met', () => {
    expect(divideCeil(1000, 3)).toBe(334);
    expect(divideCeil(900, 3)).toBe(300);
    expect(divideCeil(500, 0)).toBe(500);
  });
  it('formats with currency and sign', () => {
    expect(formatMoney(123456, 'USD')).toContain('1,234.56');
    expect(formatMoney(-500, 'USD').startsWith('-')).toBe(true);
    expect(formatMoney(500, 'USD', { signed: true }).startsWith('+')).toBe(true);
  });
});
