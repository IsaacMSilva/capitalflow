import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import type { Cached, HistoryPoint, MarketStatus, Portfolio, Quote } from '../types';
import { linkProps } from '../router';
import { dateBr, dateTime, int, money, pct, signedMoney, tone } from '../format';
import { LineChart } from '../components/Charts';
import { Capi } from '../components/Capi';
import { ErrorNote, Icon, PageSkeleton, Spinner, useToast } from '../components/ui';

export function AssetPage({ symbol, status }: { symbol: string; status: MarketStatus | null }) {
  const [quote, setQuote] = useState<Cached<Quote> | null>(null);
  const [history, setHistory] = useState<HistoryPoint[] | null>(null);
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  const refreshPortfolio = useCallback(() => api.portfolio().then(setPortfolio), []);

  useEffect(() => {
    api.quote(symbol).then(setQuote, (e) => setError(e instanceof ApiError ? e : new ApiError(0, 'error', String(e))));
    api.history(symbol).then((h) => setHistory(h.data), () => setHistory([]));
    refreshPortfolio().catch(() => {});
  }, [symbol, refreshPortfolio]);

  if (error) {
    const needsKey = error.code === 'api_key_required';
    return (
      <div className="page" data-page-ready="">
        <a {...linkProps('/carteira')} className="back"><Icon name="back" size={16} /> Carteira</a>
        <div className="card blocked">
          <Capi size={96} mood="think" />
          <div>
            <h1 className="page-title">{symbol}</h1>
            <p>{error.message}</p>
            {needsKey && status && (
              <p>
                Experimente: {status.freeTickers.map((t, i) => <span key={t}>{i > 0 && ', '}<a {...linkProps(`/ativos/${t}`)}>{t}</a></span>)}.
                Para liberar todos os ativos, quem administra o servidor cria uma chave gratuita em brapi.dev e configura a variável BRAPI_API_KEY.
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }
  if (!quote) return <PageSkeleton />;

  const q = quote.data;
  const position = portfolio?.positions.find((x) => x.symbol === symbol);
  const first = history?.[0];
  const period = first && history!.length > 1 ? ((q.price / first.close) - 1) * 100 : null;

  return (
    <div className="page" data-page-ready="">
      <a {...linkProps('/carteira')} className="back"><Icon name="back" size={16} /> Carteira</a>
      <header className="asset-head" data-tour="quote">
        <div>
          <h1 className="page-title"><span className="ticker ticker-lg">{q.symbol}</span> {q.name}</h1>
          <p className="asset-price">
            <b>{money(q.price)}</b>
            <span className={`delta ${tone(q.change)}`}>{signedMoney(q.change)} ({pct(q.changePercent, 2, true)}) hoje</span>
          </p>
          <p className="muted small">
            Cotação de {dateTime(q.marketTime)} pela brapi (pode ter atraso de até 30 minutos)
            {quote.stale ? '. A brapi não respondeu agora; este é o último valor conhecido.' : '.'}
          </p>
        </div>
        <dl className="mini-stats">
          {q.dayLow !== null && q.dayHigh !== null && <div><dt>Mínima / máxima</dt><dd>{money(q.dayLow)} / {money(q.dayHigh)}</dd></div>}
          {q.previousClose !== null && <div><dt>Fechamento anterior</dt><dd>{money(q.previousClose)}</dd></div>}
          {period !== null && <div><dt>Em 3 meses</dt><dd className={tone(period)}>{pct(period, 2, true)}</dd></div>}
        </dl>
      </header>

      <div className="asset-grid">
        <section className="card" data-tour="chart">
          <h2>Fechamento dos últimos 3 meses</h2>
          {history === null ? <div className="center-pad"><Spinner /></div> : history.length < 2 ? (
            <p className="muted">Histórico indisponível no momento.</p>
          ) : (
            <LineChart
              ariaLabel={`Preço de fechamento de ${q.symbol} nos últimos 3 meses`}
              labels={history.map((h) => dateBr(h.date).slice(0, 5))}
              format={(n) => money(n)}
              series={[{ name: 'Fechamento', color: period !== null && period < 0 ? 'var(--loss)' : 'var(--teal)', values: history.map((h) => h.close), fill: true }]}
            />
          )}
        </section>

        <OrderTicket quote={q} stale={quote.stale} portfolio={portfolio} held={position?.quantity ?? 0} onDone={() => { refreshPortfolio().catch(() => {}); api.quote(symbol).then(setQuote, () => {}); }} />
      </div>

      {position && (
        <section className="card position-card">
          <h2>Sua posição</h2>
          <dl className="mini-stats">
            <div><dt>Quantidade</dt><dd>{int(position.quantity)}</dd></div>
            <div><dt>Preço médio</dt><dd>{money(position.averagePrice)}</dd></div>
            <div><dt>Valor hoje</dt><dd>{money(position.value)}</dd></div>
            <div><dt>Resultado</dt><dd className={tone(position.profit)}>{position.profit === null ? '—' : `${signedMoney(position.profit)} (${pct(position.profitPercent ?? 0, 2, true)})`}</dd></div>
          </dl>
        </section>
      )}
    </div>
  );
}

function OrderTicket({ quote, stale, portfolio, held, onDone }: { quote: Quote; stale: boolean; portfolio: Portfolio | null; held: number; onDone: () => void }) {
  const toast = useToast();
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [qty, setQty] = useState('10');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const n = Number(qty);
  const valid = Number.isInteger(n) && n > 0;
  const total = valid ? n * quote.price : 0;
  const cash = portfolio?.cash ?? 0;
  const maxBuy = Math.floor(cash / quote.price);
  const problem =
    !valid ? 'Digite uma quantidade inteira, maior que zero.'
    : side === 'buy' && portfolio && total > cash ? `Saldo insuficiente: dá para comprar até ${int(maxBuy)}.`
    : side === 'sell' && n > held ? (held ? `Você tem ${int(held)} para vender.` : 'Você ainda não tem este ativo.')
    : null;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.order(side, quote.symbol, n);
      toast(`${r.side === 'buy' ? 'Compra' : 'Venda'} de ${int(r.quantity)} ${r.symbol} a ${money(r.price)} feita.`);
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, 'error', 'Não foi possível enviar a ordem.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card ticket" data-tour="ticket">
      <div className="ticket-sides" role="radiogroup" aria-label="Tipo de ordem">
        <button role="radio" aria-checked={side === 'buy'} className={side === 'buy' ? 'on buy' : ''} onClick={() => setSide('buy')}>Comprar</button>
        <button role="radio" aria-checked={side === 'sell'} className={side === 'sell' ? 'on sell' : ''} onClick={() => setSide('sell')}>Vender</button>
      </div>
      <label className="field">
        Quantidade
        <span className="stepper">
          <button type="button" aria-label="Menos uma" onClick={() => setQty(String(Math.max(1, (valid ? n : 1) - 1)))}><Icon name="minus" size={16} /></button>
          <input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, '').slice(0, 7))} aria-invalid={!!problem} />
          <button type="button" aria-label="Mais uma" onClick={() => setQty(String((valid ? n : 0) + 1))}><Icon name="plus" size={16} /></button>
        </span>
      </label>
      <div className="ticket-quick">
        {side === 'buy'
          ? [0.25, 0.5, 1].map((f) => <button key={f} type="button" className="chip" disabled={maxBuy < 1} onClick={() => setQty(String(Math.max(1, Math.floor(maxBuy * f))))}>{f === 1 ? 'Máximo' : `${f * 100}% do caixa`}</button>)
          : held > 0 && [0.5, 1].map((f) => <button key={f} type="button" className="chip" onClick={() => setQty(String(Math.max(1, Math.floor(held * f))))}>{f === 1 ? 'Tudo' : 'Metade'}</button>)}
      </div>
      <dl className="ticket-sum">
        <div><dt>Preço agora</dt><dd>{money(quote.price)}</dd></div>
        <div><dt>Total estimado</dt><dd><b>{money(total)}</b></dd></div>
        <div><dt>Caixa disponível</dt><dd>{portfolio ? money(cash) : '—'}</dd></div>
      </dl>
      {problem && valid && <p className="field-error">{problem}</p>}
      <ErrorNote error={error} />
      <button className={`btn btn-lg ${side === 'buy' ? 'btn-primary' : 'btn-sell'}`} disabled={!!problem || busy || stale} onClick={submit}>
        {busy ? <Spinner /> : `${side === 'buy' ? 'Comprar' : 'Vender'} ${valid ? int(n) : ''} ${quote.symbol}`}
      </button>
      <p className="muted small">Ordem a mercado: executa pelo último preço disponível no servidor, sem corretagem nem emolumentos. O dinheiro é fictício.</p>
    </section>
  );
}
