export const MONEY_SCALE = 10_000;
export const MAX_MONEY = 10_000_000_000_000;
export const UNITS = ['Cr', 'Lakh', 'Million', 'Units'] as const;
export type Unit = (typeof UNITS)[number];

export function parseMoney(input: string): number | null {
  const match = /^(\d+)(?:\.(\d{1,4}))?$/.exec(input.trim());
  if (!match) return null;
  const amount = Number(match[1]) * MONEY_SCALE + Number((match[2] ?? '').padEnd(4, '0'));
  return Number.isSafeInteger(amount) && amount <= MAX_MONEY ? amount : null;
}

export function moneyValue(amount: number): string {
  const whole = Math.floor(amount / MONEY_SCALE);
  const fraction = String(amount % MONEY_SCALE)
    .padStart(4, '0')
    .replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}

export function formatMoney(amount: number, unit?: Unit | null): string {
  const [whole, fraction] = moneyValue(amount).split('.');
  const formatted = Number(whole).toLocaleString(unit === 'Cr' || unit === 'Lakh' ? 'en-IN' : 'en-US');
  return `${formatted}${fraction ? `.${fraction}` : ''}${unit ? ` ${unit}` : ''}`;
}
