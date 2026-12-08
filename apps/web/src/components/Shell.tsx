import { useState, type ReactNode } from 'react';
import type { Cached, Indicators, User } from '../types';
import { linkProps, type Route } from '../router';
import { dateBr, pct } from '../format';
import { Logo } from './Logo';
import { Dialog, Icon, type IconName } from './ui';

interface Props {
  user: User;
  route: Route;
  indicators: Cached<Indicators> | null;
  onLogout: (everywhere: boolean) => void;
  children: ReactNode;
}

const NAV: { href: string; label: string; icon: IconName; match: Route['name'][] }[] = [
  { href: '/', label: 'Painel', icon: 'home', match: ['home'] },
  { href: '/simuladores', label: 'Simuladores', icon: 'calc', match: ['simulators'] },
  { href: '/carteira', label: 'Carteira', icon: 'wallet', match: ['portfolio', 'asset'] },
];

export function Shell({ user, route, indicators, onLogout, children }: Props) {
  const [leaving, setLeaving] = useState(false);
  return (
    <div className="shell">
      <a href="#main" className="skip">Pular para o conteúdo</a>
      <header className="topnav">
        <div className="topnav-inner">
          <a {...linkProps('/')} className="topnav-logo" aria-label="capitalflow, ir para o painel"><Logo /></a>
          <nav aria-label="Navegação principal" className="topnav-links" data-tour="nav">
            {NAV.map((n) => {
              const on = n.match.includes(route.name);
              return (
                <a key={n.href} {...linkProps(n.href)} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined}>
                  <Icon name={n.icon} size={17} />
                  <span>{n.label}</span>
                </a>
              );
            })}
          </nav>
          <button className="topnav-user" onClick={() => setLeaving(true)} title="Sair">
            <span className="avatar" aria-hidden="true">{user.name.slice(0, 1).toUpperCase()}</span>
            <span className="topnav-user-name">{user.name.split(' ')[0]}</span>
            <Icon name="out" size={16} />
          </button>
        </div>
        <RateStrip indicators={indicators} />
      </header>
      <Dialog open={leaving} onClose={() => setLeaving(false)} title="Sair da conta">
        <p className="dialog-text">Sair só deste aparelho ou de todos? Use "todos" se você entrou num computador que não é seu ou desconfia que alguém acessou sua conta.</p>
        <div className="dialog-actions">
          <button className="btn" onClick={() => onLogout(true)}>Sair de todos os aparelhos</button>
          <button className="btn btn-primary" onClick={() => onLogout(false)}>Sair deste aparelho</button>
        </div>
      </Dialog>
      <main id="main" className="content" tabIndex={-1}>{children}</main>
      <footer className="foot">
        <p>
          Ferramenta educativa. Os valores da carteira são fictícios e nada aqui é recomendação de investimento.
          Taxas: Banco Central do Brasil (SGS). Cotações: brapi.dev, com atraso.
        </p>
      </footer>
    </div>
  );
}

/** Faixa fixa com as taxas do dia, logo abaixo da navegação. */
export function RateStrip({ indicators }: { indicators: Cached<Indicators> | null }) {
  if (!indicators) return <div className="ratestrip ratestrip-empty" aria-hidden="true" />;
  const d = indicators.data;
  const items = [
    { k: 'Selic', v: pct(d.selic.value), when: `meta desde ${dateBr(d.selic.date)}` },
    { k: 'CDI', v: pct(d.cdi.value), when: `ao ano, ${dateBr(d.cdi.date)}` },
    { k: 'IPCA 12 meses', v: pct(d.ipca12m.value), when: `até ${dateBr(d.ipca12m.date).slice(3)}` },
    { k: 'Poupança', v: pct(d.poupancaMonthly.value, 4), when: 'no último mês' },
  ];
  return (
    <div className="ratestrip" data-tour="rates">
      <div className="ratestrip-inner">
        {items.map((i) => (
          <span key={i.k} className="rate">
            <span className="rate-k">{i.k}</span>
            <b>{i.v}</b>
            <small>{i.when}</small>
          </span>
        ))}
        {indicators.stale && <span className="rate rate-stale"><Icon name="clock" size={14} /> Banco Central fora do ar; mostrando os últimos valores</span>}
      </div>
    </div>
  );
}
