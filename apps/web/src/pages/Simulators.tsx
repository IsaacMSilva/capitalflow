import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../api';
import type { Cached, CompoundResult, FixedIncomeResult, Indicators } from '../types';
import { linkProps } from '../router';
import { dateTime, duration, money, moneyAxis, moneyShort, parseNumber, pct } from '../format';
import { LineChart } from '../components/Charts';
import { Capi } from '../components/Capi';
import { CountUp, ErrorNote, Icon, Spinner } from '../components/ui';

export function SimulatorsPage({ tab, indicators }: { tab: 'juros' | 'renda-fixa'; indicators: Cached<Indicators> | null }) {
  return (
    <div className="page" data-page-ready="">
      <header className="page-head">
        <div>
          <h1 className="page-title">Simuladores</h1>
          <p className="page-sub">Contas feitas com as taxas de hoje do Banco Central. Mude os números e veja o resultado na hora.</p>
        </div>
      </header>
      <nav className="tabs" aria-label="Escolha o simulador" data-tour="sim-tabs">
        <a {...linkProps('/simuladores/juros')} className={tab === 'juros' ? 'on' : ''} aria-current={tab === 'juros' ? 'page' : undefined}>Juros compostos</a>
        <a {...linkProps('/simuladores/renda-fixa')} className={tab === 'renda-fixa' ? 'on' : ''} aria-current={tab === 'renda-fixa' ? 'page' : undefined}>Comparar renda fixa</a>
      </nav>
      {tab === 'juros' ? <CompoundSim indicators={indicators} /> : <FixedIncomeSim />}
    </div>
  );
}

type Preset = 'cdi' | 'selic' | 'poupanca' | 'custom';

/** Campo de dinheiro/percentual que aceita "1.234,56". */
function NumberField({ label, value, onChange, suffix, prefix, hint, invalid }: {
  label: string; value: string; onChange: (v: string) => void; suffix?: string; prefix?: string; hint?: string; invalid?: string;
}) {
  return (
    <label className="field">
      {label}
      <span className="affix">
        {prefix && <span className="affix-p">{prefix}</span>}
        <input inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!invalid} />
        {suffix && <span className="affix-s">{suffix}</span>}
      </span>
      {invalid ? <small className="field-error">{invalid}</small> : hint ? <small className="hint">{hint}</small> : null}
    </label>
  );
}

function useDebounced<T>(value: T, ms = 350) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function CompoundSim({ indicators }: { indicators: Cached<Indicators> | null }) {
  const [initial, setInitial] = useState('1.000');
  const [monthly, setMonthly] = useState('500');
  const [years, setYears] = useState(10);
  const [preset, setPreset] = useState<Preset>('cdi');
  const [custom, setCustom] = useState('10');
  const [deflate, setDeflate] = useState(true);
  const [result, setResult] = useState<CompoundResult | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const d = indicators?.data;
  const presets: { id: Preset; label: string; rate: number | null }[] = [
    { id: 'cdi', label: '100% do CDI', rate: d?.cdi.value ?? null },
    { id: 'selic', label: 'Selic', rate: d?.selic.value ?? null },
    { id: 'poupanca', label: 'Poupança', rate: d ? (Math.pow(1 + d.poupancaMonthly.value / 100, 12) - 1) * 100 : null },
    { id: 'custom', label: 'Outra taxa', rate: null },
  ];
  const rate = preset === 'custom' ? parseNumber(custom) : presets.find((p) => p.id === preset)!.rate;
  const input = useMemo(
    () => ({
      initial: parseNumber(initial),
      monthly: parseNumber(monthly),
      annualRate: rate ?? NaN,
      months: years * 12,
      inflation: deflate && d ? d.ipca12m.value : undefined,
    }),
    [initial, monthly, rate, years, deflate, d],
  );
  const debounced = useDebounced(input);

  useEffect(() => {
    if (![debounced.initial, debounced.monthly, debounced.annualRate].every(Number.isFinite)) return;
    let cancelled = false;
    setBusy(true);
    api.compound(debounced).then(
      (r) => { if (!cancelled) { setResult(r); setError(null); } },
      (e) => { if (!cancelled) setError(e); },
    ).finally(() => !cancelled && setBusy(false));
    return () => { cancelled = true; };
  }, [debounced]);

  const issue = (f: string) => error?.issues.find((i) => i.path === f)?.message;
  const bad = (v: number) => (Number.isFinite(v) ? undefined : 'Digite um número.');
  const labels = result?.points.map((p) => (p.month % 12 === 0 ? `ano ${p.month / 12}` : `${Math.floor(p.month / 12)}a ${p.month % 12}m`)) ?? [];
  const share = result && result.final > 0 ? (result.interest / result.final) * 100 : 0;

  return (
    <div className="sim">
      <form className="card sim-form" onSubmit={(e) => e.preventDefault()} data-tour="sim-form">
        <NumberField label="Valor inicial" prefix="R$" value={initial} onChange={setInitial} invalid={bad(input.initial) ?? issue('initial')} />
        <NumberField label="Aporte por mês" prefix="R$" value={monthly} onChange={setMonthly} invalid={bad(input.monthly) ?? issue('monthly')} />
        <fieldset className="field">
          <legend>Rendimento</legend>
          <div className="chips" role="radiogroup">
            {presets.map((p) => (
              <button type="button" key={p.id} role="radio" aria-checked={preset === p.id} className={`chip ${preset === p.id ? 'on' : ''}`} onClick={() => setPreset(p.id)}>
                {p.label}
                {p.rate !== null && <small>{pct(p.rate)}</small>}
              </button>
            ))}
          </div>
          {preset === 'custom' && <NumberField label="Taxa ao ano" suffix="% a.a." value={custom} onChange={setCustom} invalid={bad(parseNumber(custom)) ?? issue('annualRate')} />}
        </fieldset>
        <label className="field">
          Prazo: <b>{duration(years * 12)}</b>
          <input type="range" min={1} max={40} value={years} onChange={(e) => setYears(Number(e.target.value))} />
        </label>
        <label className="check">
          <input type="checkbox" checked={deflate} onChange={(e) => setDeflate(e.target.checked)} disabled={!d} />
          Mostrar em dinheiro de hoje (descontando IPCA de {d ? pct(d.ipca12m.value) : '—'} ao ano)
        </label>
        <p className="muted small">Valores antes do imposto de renda. A taxa e a inflação ficam fixas no prazo todo, o que na vida real não acontece.</p>
      </form>

      <section className="card sim-result" aria-live="polite" data-tour="sim-result">
        {error && !error.issues.length && <ErrorNote error={error} />}
        {!result ? <div className="center-pad"><Spinner /></div> : (
          <>
            <div className="sim-headline">
              <div>
                <span className="muted">Em {duration(years * 12)} você teria</span>
                <p className="big-number"><CountUp value={result.final} format={money} /></p>
                {result.finalReal !== null && <p className="muted">Equivale a <b>{money(result.finalReal)}</b> em dinheiro de hoje.</p>}
              </div>
              {busy && <Spinner label="Recalculando" />}
            </div>
            <div className="split-bar" aria-label={`${pct(100 - share, 0)} do valor final veio dos aportes e ${pct(share, 0)} dos juros`}>
              <span className="split-own" style={{ width: `${100 - share}%` }}>Você guardou {moneyShort(result.invested)}</span>
              <span className="split-interest" style={{ width: `${share}%` }}>{share > 18 ? `Juros ${moneyShort(result.interest)}` : ''}</span>
            </div>
            <LineChart
              ariaLabel={`Evolução do saldo por ${duration(years * 12)}`}
              labels={labels}
              ticks={Math.min(6, years + 1)}
              format={moneyAxis}
              fromZero
              series={[
                { name: 'Saldo', color: 'var(--teal)', values: result.points.map((p) => p.balance), fill: true },
                { name: 'Você guardou', color: 'var(--gold-deep)', values: result.points.map((p) => p.invested), dashed: true },
                ...(result.finalReal !== null ? [{ name: 'Em dinheiro de hoje', color: 'var(--plum)', values: result.points.map((p) => p.real ?? 0) }] : []),
              ]}
            />
            <p className="muted small">Taxa mensal equivalente: {pct(result.monthlyRate, 4)} ao mês.</p>
          </>
        )}
      </section>
    </div>
  );
}

const TERMS = [6, 12, 24, 36, 60];
const COLORS: Record<string, string> = { cdb: 'var(--teal)', lci: 'var(--plum)', 'tesouro-selic': 'var(--forest-2)', poupanca: 'var(--gold-deep)' };

function FixedIncomeSim() {
  const [amount, setAmount] = useState('10.000');
  const [months, setMonths] = useState(12);
  const [cdb, setCdb] = useState('100');
  const [lci, setLci] = useState('90');
  const [result, setResult] = useState<FixedIncomeResult | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  const input = useMemo(() => ({ amount: parseNumber(amount), months, cdbPercent: parseNumber(cdb), lciPercent: parseNumber(lci) }), [amount, months, cdb, lci]);
  const debounced = useDebounced(input);

  useEffect(() => {
    if (![debounced.amount, debounced.cdbPercent, debounced.lciPercent].every(Number.isFinite)) return;
    let cancelled = false;
    api.fixedIncome(debounced).then(
      (r) => { if (!cancelled) { setResult(r); setError(null); } },
      (e) => { if (!cancelled) setError(e); },
    );
    return () => { cancelled = true; };
  }, [debounced]);

  const issue = (f: string) => error?.issues.find((i) => i.path === f)?.message;
  const bad = (v: number) => (Number.isFinite(v) ? undefined : 'Digite um número.');
  const maxProfit = result ? Math.max(...result.options.map((o) => o.profit), 1) : 1;
  const best = result?.options[0];
  const lciOpt = result?.options.find((o) => o.id === 'lci');

  return (
    <div className="sim">
      <form className="card sim-form" onSubmit={(e) => e.preventDefault()} data-tour="sim-form">
        <NumberField label="Quanto investir" prefix="R$" value={amount} onChange={setAmount} invalid={bad(input.amount) ?? issue('amount')} />
        <fieldset className="field">
          <legend>Por quanto tempo</legend>
          <div className="chips" role="radiogroup">
            {TERMS.map((t) => (
              <button type="button" key={t} role="radio" aria-checked={months === t} className={`chip ${months === t ? 'on' : ''}`} onClick={() => setMonths(t)}>
                {duration(t)}
              </button>
            ))}
          </div>
        </fieldset>
        <NumberField label="O CDB paga" suffix="% do CDI" value={cdb} onChange={setCdb} invalid={bad(input.cdbPercent) ?? issue('cdbPercent')} />
        <NumberField label="A LCI/LCA paga" suffix="% do CDI" value={lci} onChange={setLci} invalid={bad(input.lciPercent) ?? issue('lciPercent')}
          hint="LCI e LCA têm prazo mínimo de carência; confira o de cada título." />
      </form>

      <section className="card sim-result" aria-live="polite" data-tour="sim-result">
        {error && !error.issues.length && <ErrorNote error={error} />}
        {!result ? <div className="center-pad"><Spinner /></div> : (
          <>
            {best && (
              <div className="verdict">
                <Capi size={70} mood="happy" />
                <p>
                  Em {duration(months)}, quem rende mais é <b>{best.label}</b>: {money(best.net)} no bolso, {pct(best.netReturn, 2)} líquido
                  {best.realReturn > 0 ? <> e {pct(best.realReturn, 2)} acima da inflação.</> : <>, mas {pct(Math.abs(best.realReturn), 2)} abaixo da inflação.</>}
                </p>
              </div>
            )}
            <ol className="ranking">
              {result.options.map((o, i) => (
                <li key={o.id} style={{ animationDelay: `${i * 70}ms` }}>
                  <div className="ranking-top">
                    <b>{o.label}</b>
                    <span className="muted">{pct(o.annualRate)} ao ano</span>
                    <strong>{money(o.net)}</strong>
                  </div>
                  <div className="ranking-bar"><span style={{ width: `${Math.max(2, (o.profit / maxProfit) * 100)}%`, background: COLORS[o.id] }} /></div>
                  <div className="ranking-detail muted small">
                    <span>Bruto {money(o.gross)}</span>
                    <span>{o.taxRate ? `IR ${pct(o.taxRate, 1)}: −${money(o.tax)}` : 'Isento de IR'}</span>
                    <span>Lucro {money(o.profit)}</span>
                    <span className={o.realReturn >= 0 ? 'gain' : 'loss'}>Real {pct(o.realReturn, 2, true)}</span>
                  </div>
                </li>
              ))}
            </ol>
            {lciOpt && (
              <p className="callout">
                <Icon name="info" size={16} />
                <span>Para empatar com a LCI/LCA de {pct(input.lciPercent, 0)} do CDI neste prazo, um CDB precisa pagar pelo menos <b>{pct(result.breakEvenCdb, 1)} do CDI</b>.</span>
              </p>
            )}
            <p className="muted small">
              Prazo de {result.days} dias corridos, IR de {pct(result.taxRate, 1)} pela tabela regressiva. Taxas do Banco Central de {dateTime(result.ratesFetchedAt)}
              {result.stale ? ' (Banco Central fora do ar; usando os últimos valores)' : ''}. Não inclui IOF (zero após 30 dias), taxa de custódia do Tesouro nem variação futura das taxas.
            </p>
          </>
        )}
      </section>
    </div>
  );
}
