import type { Units } from './types.ts';

// Everything is stored in metres. These helpers read and show whatever a tape measure says.
export const FT = 0.3048;
export const SQFT = FT * FT;
const NUM = '(\\d+(?:\\.\\d+)?|\\.\\d+)';
const INCH = '(\\d+(?:\\.\\d+)?|\\.\\d+)?(?:[\\s-]*(\\d+)\\/(\\d+))?';

/** Parse "12' 6\"", "12 ft 6 1/2 in", "12.5", "3.8 m", "380 cm", "90 in". Returns metres, or null. */
export function parseLength(text: string, units: Units = 'imperial'): number | null {
  let s = String(text)
    .trim()
    .toLowerCase()
    .replace(/[’′]/g, "'")
    .replace(/[”″]|''/g, '"')
    .replace(',', '.')
    .replace(/[−]/g, '-')
    .replace(/\s*½/g, ' 1/2')
    .replace(/\s+/g, ' ');
  if (!s) return null;
  let sign = 1;
  if (/^[-−]/.test(s)) {
    sign = -1;
    s = s.slice(1).trim();
  }
  let m: RegExpMatchArray | null;
  if ((m = s.match(new RegExp(`^${NUM}\\s*(mm|cm|m)$`)))) {
    return sign * Number(m[1]) * { mm: 0.001, cm: 0.01, m: 1 }[m[2] as 'mm' | 'cm' | 'm'];
  }
  if ((m = s.match(new RegExp(`^${NUM}\\s*(?:'|ft|feet|foot)\\s*(?:${INCH}\\s*(?:"|in|inch|inches)?)?$`)))) {
    return sign * (Number(m[1]) + inches(m, 2) / 12) * FT;
  }
  if ((m = s.match(new RegExp(`^${INCH}\\s*(?:"|in|inch|inches)$`))) && (m[1] || m[2])) {
    return sign * (inches(m, 1) / 12) * FT;
  }
  // In metric, a bare 365 can only mean centimetres.
  if ((m = s.match(new RegExp(`^${NUM}$`))))
    return sign * Number(m[1]) * (units === 'metric' ? (Number(m[1]) >= 100 ? 0.01 : 1) : FT);
  return null;
}
const inches = (m: RegExpMatchArray, i: number) =>
  Number(m[i] || 0) + (Number(m[i + 2]) ? Number(m[i + 1]) / Number(m[i + 2]) : 0);

export function formatLength(m: number, units: Units = 'imperial') {
  if (units === 'metric') return `${(Math.round(m * 100) / 100).toFixed(2)} m`;
  const total = Math.round((Math.abs(m) / FT) * 12 * 2) / 2; // nearest half inch
  const ft = Math.floor(total / 12),
    inch = total - ft * 12;
  const whole = Math.floor(inch),
    half = inch % 1 ? '½' : '';
  const sign = m < 0 && total > 0 ? '−' : '';
  return `${sign}${ft}′ ${whole || !half ? whole : ''}${half}″`;
}
export function formatArea(m2: number, units: Units = 'imperial') {
  return units === 'metric' ? `${m2.toFixed(1)} m²` : `${Math.round(m2 / SQFT).toLocaleString('en-CA')} sq ft`;
}
/** By-law limits are written in metres, so show those with the everyday unit beside them. */
export const formatBoth = (m: number, units: Units) =>
  units === 'metric' ? formatLength(m, 'metric') : `${formatLength(m, 'imperial')} (${formatLength(m, 'metric')})`;
export const money = (n: number) =>
  n.toLocaleString('en-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: n < 100 && n % 1 ? 2 : 0 });
