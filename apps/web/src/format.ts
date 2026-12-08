const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brlShort = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 });
const num = new Intl.NumberFormat('pt-BR');

export const money = (n: number) => brl.format(n);
export const moneyShort = (n: number) => (Math.abs(n) >= 100_000 ? brlShort.format(n) : brl.format(n));
export const int = (n: number) => num.format(n);

/** 13.65 → "13,65%". Com sinal: "+2,10%". */
export const pct = (n: number, digits = 2, signed = false) =>
  `${signed && n > 0 ? '+' : ''}${n.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;

export const signedMoney = (n: number) => `${n > 0 ? '+' : ''}${brl.format(n)}`;

export const tone = (n: number | null | undefined) => (n == null || n === 0 ? '' : n > 0 ? 'gain' : 'loss');

/** "2026-11-05" → "05/11/2026" (sem passar por Date, para não mudar de dia por fuso). */
export const dateBr = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
};

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const monthShort = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]}/${iso.slice(2, 4)}`;

export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Meses em texto: 30 → "2 anos e 6 meses". */
export function duration(months: number) {
  const y = Math.floor(months / 12);
  const m = months % 12;
  const parts = [];
  if (y) parts.push(`${y} ${y === 1 ? 'ano' : 'anos'}`);
  if (m) parts.push(`${m} ${m === 1 ? 'mês' : 'meses'}`);
  return parts.join(' e ') || '0 meses';
}

/**
 * Lê números digitados do jeito brasileiro: "1.234,56", "1.000" (mil), "12,5", e também "1234.56".
 * Ponto seguido de exatamente 3 dígitos é separador de milhar; vírgula é sempre decimal.
 */
export function parseNumber(s: string): number {
  const t = s.trim().replace(/\s|R\$|%/g, '');
  if (!t || !/^-?[\d.,]+$/.test(t)) return NaN;
  if (t.includes(',')) return Number(t.replace(/\./g, '').replace(',', '.'));
  if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) return Number(t.replace(/\./g, ''));
  return Number(t);
}

/** Rótulo curto para eixos de gráfico: "R$ 50 mil", "R$ 1,2 mi". */
export const moneyAxis = (n: number) => (Math.abs(n) >= 1000 ? brlShort.format(n) : brl.format(n));
