import { describe, expect, it } from 'vitest';
import { annualFromMonthly, compareFixedIncome, compound, daysFromMonths, incomeTaxRate, monthlyFromAnnual } from '../src/sim/finance.ts';

const RATES = { selic: 13.75, cdi: 13.65, poupancaMonthly: 0.6697, ipca12m: 4.63 };

describe('taxas', () => {
  it('converte taxa anual em mensal e de volta', () => {
    expect(monthlyFromAnnual(12.682503)).toBeCloseTo(0.01, 6); // 1% a.m. = 12,68% a.a.
    expect(annualFromMonthly(1)).toBeCloseTo(12.682503, 5);
    expect(monthlyFromAnnual(0)).toBe(0);
  });

  it('aplica a tabela regressiva do IR nos limites certos', () => {
    expect(incomeTaxRate(180)).toBe(22.5);
    expect(incomeTaxRate(181)).toBe(20);
    expect(incomeTaxRate(360)).toBe(20);
    expect(incomeTaxRate(361)).toBe(17.5);
    expect(incomeTaxRate(720)).toBe(17.5);
    expect(incomeTaxRate(721)).toBe(15);
    expect(daysFromMonths(12)).toBe(365);
    expect(daysFromMonths(24)).toBe(731);
  });
});

describe('juros compostos', () => {
  it('sem juros, o saldo é só o que foi aportado', () => {
    const r = compound({ initial: 1000, monthly: 100, annualRate: 0, months: 12 });
    expect(r.final).toBe(2200);
    expect(r.invested).toBe(2200);
    expect(r.interest).toBe(0);
    expect(r.points).toHaveLength(13);
  });

  it('confere com a fórmula fechada do valor futuro', () => {
    const m = 0.01;
    const n = 120;
    const expected = 5000 * (1 + m) ** n + (300 * ((1 + m) ** n - 1)) / m;
    const r = compound({ initial: 5000, monthly: 300, annualRate: annualFromMonthly(1), months: n });
    expect(r.final).toBeCloseTo(expected, 1);
    expect(r.invested).toBe(5000 + 300 * n);
    expect(r.interest).toBeCloseTo(expected - r.invested, 1);
  });

  it('mostra o valor descontado da inflação quando ela é informada', () => {
    const r = compound({ initial: 1000, monthly: 0, annualRate: 10, months: 12, inflation: 10 });
    expect(r.final).toBeCloseTo(1100, 2);
    expect(r.finalReal).toBeCloseTo(1000, 2);
    expect(compound({ initial: 1000, monthly: 0, annualRate: 10, months: 12 }).finalReal).toBeNull();
  });
});

describe('comparador de renda fixa', () => {
  it('cobra IR do CDB e do Tesouro e isenta LCI/LCA e poupança', () => {
    const r = compareFixedIncome({ amount: 10_000, months: 12, cdbPercent: 100, lciPercent: 90 }, RATES);
    const by = Object.fromEntries(r.options.map((o) => [o.id, o]));
    expect(r.taxRate).toBe(17.5); // 365 dias
    expect(by.cdb!.gross).toBeCloseTo(11_365, 0);
    expect(by.cdb!.tax).toBeCloseTo(1365 * 0.175, 0);
    expect(by.lci!.tax).toBe(0);
    expect(by.poupanca!.tax).toBe(0);
    expect(by['tesouro-selic']!.taxRate).toBe(17.5);
    expect(by.poupanca!.gross).toBeCloseTo(10_000 * 1.006697 ** 12, 1);
  });

  it('ordena do maior para o menor valor líquido', () => {
    const r = compareFixedIncome({ amount: 10_000, months: 24, cdbPercent: 110, lciPercent: 85 }, RATES);
    const nets = r.options.map((o) => o.net);
    expect([...nets].sort((a, b) => b - a)).toEqual(nets);
  });

  it('desconta a inflação no retorno real', () => {
    const r = compareFixedIncome({ amount: 10_000, months: 12, cdbPercent: 100, lciPercent: 90 }, RATES);
    const lci = r.options.find((o) => o.id === 'lci')!;
    expect(lci.realReturn).toBeCloseTo(((lci.net / 10_000) / 1.0463 - 1) * 100, 1);
    expect(lci.realReturn).toBeLessThan(lci.netReturn);
  });

  it('calcula o CDB que empata com a LCI depois do imposto', () => {
    const r = compareFixedIncome({ amount: 10_000, months: 36, cdbPercent: 100, lciPercent: 90 }, RATES);
    const again = compareFixedIncome({ amount: 10_000, months: 36, cdbPercent: r.breakEvenCdb, lciPercent: 90 }, RATES);
    const cdb = again.options.find((o) => o.id === 'cdb')!;
    const lci = again.options.find((o) => o.id === 'lci')!;
    expect(Math.abs(cdb.net - lci.net)).toBeLessThan(1);
    // Com juros compostos o empate fica abaixo da conta simples 90 / (1 − 0,15).
    expect(r.breakEvenCdb).toBeGreaterThan(90);
    expect(r.breakEvenCdb).toBeLessThan(90 / 0.85);
  });
});
