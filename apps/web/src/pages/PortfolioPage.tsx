import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import type { MarketStatus, Portfolio, Trade } from '../types';
import { linkProps } from '../router';
import { dateTime, int, money, pct, signedMoney, tone } from '../format';
import { Donut } from '../components/Charts';
import { AssetSearch } from '../components/AssetSearch';
import { Capi } from '../components/Capi';
import { CountUp, Dialog, ErrorNote, Icon, PageSkeleton, Spinner, useToast } from '../components/ui';

const PALETTE = ['#1f7a8c', '#7a4e9e', '#2f8f5b', '#c9762b', '#3d5a99', '#b3476b', '#5e8c31', '#8a6d3b'];

export function PortfolioPage({ status }: { status: MarketStatus | null }) {
  const toast = useToast();
  const [p, setP] = useState<Portfolio | null>(null);
  const [trades, setTrades] = useState<Trade[] | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [resetting, setResetting] = useState(false);

  const load = useCallback(async () => {
    try {
      const [portfolio, t] = await Promise.all([api.portfolio(), api.trades()]);
      setP(portfolio);
      setTrades(t);
      setMore(t.length === 20);
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const loadMore = async () => {
    if (!trades?.length) return;
    const next = await api.trades(trades.at(-1)!.createdAt);
    setTrades([...trades, ...next]);
    setMore(next.length === 20);
  };

  if (!p) return error ? <div className="page"><ErrorNote error={error} /></div> : <PageSkeleton />;

  const slices = [
    ...p.positions.map((x, i) => ({ label: x.symbol, value: x.value, color: PALETTE[i % PALETTE.length]! })),
    ...(p.cash > 0 ? [{ label: 'Caixa', value: p.cash, color: '#c8d3cc' }] : []),
  ];

  return (
    <div className="page" data-page-ready="">
      <header className="page-head">
        <div>
          <h1 className="page-title">Carteira de treino</h1>
          <p className="page-sub">Dinheiro fictício, cotações reais da B3. Desde {dateTime(p.since).slice(0, 10)}.</p>
        </div>
        <button className="btn btn-quiet" onClick={() => setResetting(true)}><Icon name="refresh" size={16} /> Zerar carteira</button>
      </header>

      {status && !status.brapiKey && (
        <p className="callout" data-tour="key-note">
          <Icon name="info" size={16} />
          <span>
            Este servidor está sem a chave da brapi, então só dá para negociar os ativos de teste: {status.freeTickers.map((t, i) => (
              <span key={t}>{i > 0 && ', '}<a {...linkProps(`/ativos/${t}`)}>{t}</a></span>
            ))}. Com uma chave gratuita, todos os ativos da B3 ficam liberados.
          </span>
        </p>
      )}

      <section className="kpis" data-tour="kpis">
        <div className="kpi kpi-main">
          <span>Patrimônio</span>
          <b><CountUp value={p.total} format={money} /></b>
          <small className={tone(p.profit)}>{signedMoney(p.profit)} ({pct(p.profitPercent, 2, true)})</small>
        </div>
        <div className="kpi"><span>Em ações</span><b>{money(p.invested)}</b></div>
        <div className="kpi"><span>Em caixa</span><b>{money(p.cash)}</b></div>
        <div className="kpi"><span>Lucro já realizado</span><b className={tone(p.realized)}>{signedMoney(p.realized)}</b><small>nas vendas</small></div>
      </section>

      <div className="portfolio-grid">
        <section className="card" data-tour="positions">
          <header className="card-head">
            <h2><Icon name="list" /> Posições</h2>
          </header>
          <AssetSearch freeTickers={status?.freeTickers ?? []} hasKey={!!status?.brapiKey} />
          {p.positions.length === 0 ? (
            <div className="empty">
              <Capi size={80} mood="think" />
              <p><b>Nenhuma ação ainda.</b> Busque um ativo acima ou comece pela <a {...linkProps('/ativos/PETR4')}>PETR4</a>.</p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr><th>Ativo</th><th className="num">Qtd.</th><th className="num">Preço médio</th><th className="num">Cotação</th><th className="num">Valor</th><th className="num">Resultado</th></tr>
                </thead>
                <tbody>
                  {p.positions.map((x) => (
                    <tr key={x.symbol}>
                      <td>
                        <a {...linkProps(`/ativos/${x.symbol}`)} className="ticker-link">
                          <span className="ticker">{x.symbol}</span>
                          <small>{x.name}</small>
                        </a>
                      </td>
                      <td className="num">{int(x.quantity)}</td>
                      <td className="num">{money(x.averagePrice)}</td>
                      <td className="num">
                        {x.price === null ? <span className="muted" title={x.quoteError ?? ''}>sem cotação</span> : (
                          <>
                            {money(x.price)}
                            <small className={tone(x.changePercent)}>{pct(x.changePercent ?? 0, 2, true)} hoje</small>
                          </>
                        )}
                      </td>
                      <td className="num">{money(x.value)}<small>{pct(x.weight, 1)} da carteira</small></td>
                      <td className={`num ${tone(x.profit)}`}>
                        {x.profit === null ? '—' : <>{signedMoney(x.profit)}<small>{pct(x.profitPercent ?? 0, 2, true)}</small></>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card" data-tour="allocation">
          <h2><Icon name="pie" /> Alocação</h2>
          <Donut slices={slices} format={money} center="Patrimônio" />
        </section>
      </div>

      <section className="card" data-tour="history">
        <h2><Icon name="clock" /> Histórico de ordens</h2>
        {!trades?.length ? <p className="muted">As compras e vendas que você fizer aparecem aqui.</p> : (
          <>
            <ul className="trades">
              {trades.map((t) => (
                <li key={t.id}>
                  <span className={`side side-${t.side}`}>{t.side === 'buy' ? 'Compra' : 'Venda'}</span>
                  <a {...linkProps(`/ativos/${t.symbol}`)} className="ticker">{t.symbol}</a>
                  <span>{int(t.quantity)} × {money(t.price)}</span>
                  <b>{money(t.total)}</b>
                  <span className={tone(t.realized)}>{t.realized === null ? '' : `resultado ${signedMoney(t.realized)}`}</span>
                  <time className="muted small" dateTime={t.createdAt}>{dateTime(t.createdAt)}</time>
                </li>
              ))}
            </ul>
            {more && <button className="btn btn-quiet" onClick={() => loadMore().catch((e) => toast(e.message, 'error'))}>Carregar mais</button>}
          </>
        )}
      </section>

      <ResetDialog open={resetting} onClose={() => setResetting(false)} onDone={() => { setResetting(false); toast('Carteira zerada. Bom recomeço!'); load(); }} />
    </div>
  );
}

function ResetDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => { if (open) { setTyped(''); setError(null); } }, [open]);
  return (
    <Dialog open={open} onClose={onClose} title="Zerar a carteira">
      <p className="dialog-text">Isso apaga todas as posições e o histórico de ordens e devolve o dinheiro fictício inicial. Não dá para desfazer.</p>
      <label className="field">
        Digite ZERAR para confirmar
        <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      </label>
      <ErrorNote error={error} />
      <div className="dialog-actions">
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn btn-danger" disabled={typed !== 'ZERAR' || busy}
          onClick={async () => {
            setBusy(true);
            try { await api.reset(); onDone(); } catch (e) { setError(e); } finally { setBusy(false); }
          }}>
          {busy ? <Spinner /> : 'Zerar carteira'}
        </button>
      </div>
    </Dialog>
  );
}
