/**
 * Cálculos financeiros puros (sem banco, sem rede): fáceis de testar e de conferir à mão.
 * Taxas entram em % (13.65 = 13,65%). Valores em reais.
 */

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Taxa mensal equivalente a uma taxa anual composta: (1 + a)^(1/12) − 1. */
export const monthlyFromAnnual = (annualPct: number) => Math.pow(1 + annualPct / 100, 1 / 12) - 1;

/** Taxa anual equivalente a uma taxa mensal composta: (1 + m)^12 − 1. */
export const annualFromMonthly = (monthlyPct: number) => (Math.pow(1 + monthlyPct / 100, 12) - 1) * 100;

/** Dias corridos aproximados de um prazo em meses (média de 30,4375 dias por mês). */
export const daysFromMonths = (months: number) => Math.round(months * 30.4375);

/**
 * Tabela regressiva do Imposto de Renda sobre renda fixa (Lei 11.033/2004):
 * até 180 dias 22,5%; até 360 dias 20%; até 720 dias 17,5%; acima disso 15%.
 */
export function incomeTaxRate(days: number): number {
  if (days <= 180) return 22.5;
  if (days <= 360) return 20;
  if (days <= 720) return 17.5;
  return 15;
}

export interface CompoundInput {
  initial: number;
  monthly: number;
  annualRate: number;
  months: number;
  /** Inflação anual esperada, para mostrar o valor em "dinheiro de hoje". Opcional. */
  inflation?: number;
}

export interface CompoundPoint {
  month: number;
  invested: number;
  balance: number;
  real: number | null;
}

/** Juros compostos com aporte no fim de cada mês. */
export function compound(input: CompoundInput) {
  const r = monthlyFromAnnual(input.annualRate);
  const inf = input.inflation === undefined ? null : monthlyFromAnnual(input.inflation);
  let balance = input.initial;
  let invested = input.initial;
  const points: CompoundPoint[] = [{ month: 0, invested: round2(invested), balance: round2(balance), real: inf === null ? null : round2(balance) }];
  for (let m = 1; m <= input.months; m++) {
    balance = balance * (1 + r) + input.monthly;
    invested += input.monthly;
    points.push({
      month: m,
      invested: round2(invested),
      balance: round2(balance),
      real: inf === null ? null : round2(balance / Math.pow(1 + inf, m)),
    });
  }
  const last = points.at(-1)!;
  return {
    points,
    invested: last.invested,
    final: last.balance,
    interest: round2(last.balance - last.invested),
    finalReal: last.real,
    monthlyRate: r * 100,
  };
}

export interface Rates {
  selic: number; //        % a.a.
  cdi: number; //          % a.a.
  poupancaMonthly: number; // % a.m.
  ipca12m: number; //      % em 12 meses
}

export interface FixedIncomeInput {
  amount: number;
  months: number;
  cdbPercent: number; // % do CDI
  lciPercent: number; // % do CDI
}

export interface FixedIncomeOption {
  id: 'cdb' | 'lci' | 'tesouro-selic' | 'poupanca';
  label: string;
  annualRate: number;
  gross: number;
  tax: number;
  taxRate: number;
  net: number;
  profit: number;
  netReturn: number; // % no período
  realReturn: number; // % no período, já descontada a inflação
}

/** Compara aplicações de renda fixa pelo mesmo valor e prazo, usando as taxas atuais. */
export function compareFixedIncome(input: FixedIncomeInput, rates: Rates) {
  const days = daysFromMonths(input.months);
  const years = input.months / 12;
  const inflation = Math.pow(1 + rates.ipca12m / 100, years);
  const taxRate = incomeTaxRate(days);

  const option = (id: FixedIncomeOption['id'], label: string, annualRate: number, taxed: boolean, gross: number): FixedIncomeOption => {
    const profit = gross - input.amount;
    const rate = taxed && profit > 0 ? taxRate : 0;
    const tax = profit > 0 ? (profit * rate) / 100 : 0;
    const net = gross - tax;
    return {
      id,
      label,
      annualRate: round2(annualRate),
      gross: round2(gross),
      tax: round2(tax),
      taxRate: rate,
      net: round2(net),
      profit: round2(net - input.amount),
      netReturn: round2((net / input.amount - 1) * 100),
      realReturn: round2((net / input.amount / inflation - 1) * 100),
    };
  };
  const grow = (annual: number) => input.amount * Math.pow(1 + annual / 100, years);

  const cdbRate = (rates.cdi * input.cdbPercent) / 100;
  const lciRate = (rates.cdi * input.lciPercent) / 100;
  const poupancaGross = input.amount * Math.pow(1 + rates.poupancaMonthly / 100, input.months);

  const options = [
    option('cdb', `CDB ${input.cdbPercent}% do CDI`, cdbRate, true, grow(cdbRate)),
    option('lci', `LCI/LCA ${input.lciPercent}% do CDI`, lciRate, false, grow(lciRate)),
    option('tesouro-selic', 'Tesouro Selic', rates.selic, true, grow(rates.selic)),
    option('poupanca', 'Poupança', annualFromMonthly(rates.poupancaMonthly), false, poupancaGross),
  ].sort((a, b) => b.net - a.net);

  // Percentual do CDI que um CDB precisa pagar para empatar com a LCI/LCA depois do imposto (busca binária).
  const lciNet = grow(lciRate);
  const cdbNet = (pct: number) => {
    const gross = grow((rates.cdi * pct) / 100);
    return gross - Math.max(0, gross - input.amount) * (taxRate / 100);
  };
  let lo = 0;
  let hi = 1000;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (cdbNet(mid) < lciNet) lo = mid;
    else hi = mid;
  }
  return { days, taxRate, options, breakEvenCdb: round2(hi) };
}
