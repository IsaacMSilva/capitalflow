import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Cached, FixedIncomeResult, Indicators, Portfolio, User } from '../types';
import { linkProps } from '../router';
import { dateBr, money, monthShort, pct, signedMoney, tone } from '../format';
import { MiniBars } from '../components/Charts';
import { Capi } from '../components/Capi';
import { CountUp, ErrorNote, Icon } from '../components/ui';
import { startTour } from '../components/Guide';

export function HomePage({ user, indicators }: { user: User; indicators: Cached<Indicators> | null }) {
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null);
  const [sample, setSample] = useState<FixedIncomeResult | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    api.portfolio().then(setPortfolio, setError);
    api.fixedIncome({ amount: 10_000, months: 12, cdbPercent: 100, lciPercent: 90 }).then(setSample, () => {});
  }, []);

  const d = indicators?.data;
  const best = sample?.options[0];
  const real = d ? ((1 + d.cdi.value / 100) / (1 + d.ipca12m.value / 100) - 1) * 100 : null;

  return (
    <div className="page" data-page-ready={portfolio ? '' : undefined}>
      <header className="page-head">
        <div>
          <h1 className="page-title">Olá, {user.name.split(' ')[0]}</h1>
          <p className="page-sub">
            {d ? <>Taxas do Banco Central atualizadas. O CDI está rendendo <b>{real !== null ? pct(real) : '—'}</b> acima da inflação dos últimos 12 meses.</> : 'Buscando as taxas do Banco Central…'}
          </p>
        </div>
        <button className="btn btn-quiet" onClick={startTour}><Icon name="help" size={16} /> Fazer o tour</button>
      </header>

      <ErrorNote error={error} />

      <section className="rates-grid" data-tour="rate-cards" aria-label="Taxas de hoje">
        <RateCard name="Selic" value={d?.selic.value} note={d ? `Meta definida pelo Copom, vigente desde ${dateBr(d.selic.date)}.` : ''}
          explain="A taxa básica de juros. Quando ela sobe, a renda fixa rende mais e o crédito fica mais caro." />
        <RateCard name="CDI" value={d?.cdi.value} note={d ? `Ao ano, em ${dateBr(d.cdi.date)}.` : ''}
          explain="A referência da maioria dos CDBs, LCIs e LCAs. Um CDB de 100% do CDI rende exatamente isso, antes do IR." />
        <RateCard name="IPCA 12 meses" value={d?.ipca12m.value} note={d ? `Acumulado até ${dateBr(d.ipca12m.date).slice(3)}.` : ''}
          explain="A inflação oficial. Para ganhar de verdade, o investimento precisa render mais que ela." />
        <RateCard name="Poupança" value={d?.poupancaMonthly.value} digits={4} note="Rendimento do último mês, sem IR."
          explain="Rende 0,5% ao mês mais a TR quando a Selic passa de 8,5% ao ano; abaixo disso, 70% da Selic mais a TR." />
        {d && (
          <article className="card ipca-card">
            <h2>Inflação mês a mês</h2>
            <MiniBars values={d.ipcaMonthly.map((p) => p.value)} labels={d.ipcaMonthly.map((p) => monthShort(p.date))} format={(n) => pct(n)}
              ariaLabel={`IPCA mensal: ${d.ipcaMonthly.map((p) => `${monthShort(p.date)} ${pct(p.value)}`).join(', ')}`} />
            <p className="muted small">IPCA de cada mês, em %. Passe o mouse para ver o valor.</p>
          </article>
        )}
      </section>

      <div className="home-split">
        <section className="card wallet-card" data-tour="wallet-card">
          <header className="card-head">
            <h2><Icon name="wallet" /> Sua carteira de treino</h2>
            <a {...linkProps('/carteira')} className="btn btn-quiet btn-sm">Abrir carteira <Icon name="arrow" size={15} /></a>
          </header>
          {portfolio ? (
            <>
              <p className="big-number"><CountUp value={portfolio.total} format={money} /></p>
              <p className={`delta ${tone(portfolio.profit)}`}>
                {signedMoney(portfolio.profit)} ({pct(portfolio.profitPercent, 2, true)}) desde o início
              </p>
              <dl className="mini-stats">
                <div><dt>Em ações</dt><dd>{money(portfolio.invested)}</dd></div>
                <div><dt>Em caixa</dt><dd>{money(portfolio.cash)}</dd></div>
                <div><dt>Ativos</dt><dd>{portfolio.positions.length}</dd></div>
              </dl>
              {portfolio.positions.length === 0 && (
                <div className="nudge">
                  <Capi size={52} mood="think" />
                  <p>Você tem {money(portfolio.cash)} fictícios parados. Que tal <a {...linkProps('/ativos/PETR4')}>olhar a PETR4</a> e fazer sua primeira compra?</p>
                </div>
              )}
            </>
          ) : (
            <div className="skel skel-block" />
          )}
        </section>

        <section className="card tools-card" data-tour="tools">
          <h2><Icon name="calc" /> Simuladores</h2>
          <a {...linkProps('/simuladores/juros')} className="tool-link">
            <b>Quanto meu dinheiro vira?</b>
            <span>Juros compostos com aportes mensais, já descontando a inflação.</span>
            <Icon name="arrow" />
          </a>
          <a {...linkProps('/simuladores/renda-fixa')} className="tool-link">
            <b>Qual renda fixa rende mais?</b>
            <span>CDB, LCI/LCA, Tesouro Selic e poupança lado a lado, com o IR certo para o prazo.</span>
            <Icon name="arrow" />
          </a>
          {best && (
            <p className="tools-fact">
              Hoje, R$ 10 mil por 1 ano renderiam mais em <b>{best.label}</b>: {money(best.net)} líquidos.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

function RateCard({ name, value, note, explain, digits = 2 }: { name: string; value?: number; note: string; explain: string; digits?: number }) {
  return (
    <article className="card rate-card">
      <h2>{name}</h2>
      <p className="rate-value">{value === undefined ? '—' : <CountUp value={value} format={(n) => pct(n, digits)} />}</p>
      <p className="muted small">{note}</p>
      <p className="rate-explain">{explain}</p>
    </article>
  );
}
