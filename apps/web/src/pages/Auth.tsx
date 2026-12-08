import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import type { Cached, Indicators, User } from '../types';
import { Icon } from '../components/ui';
import { Capi } from '../components/Capi';
import { Logo } from '../components/Logo';
import { dateBr, money, pct } from '../format';

export function AuthPage({ onAuth, indicators }: { onAuth: (u: User) => void; indicators: Cached<Indicators> | null }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get('email')), password = String(f.get('password'));
    setBusy(true);
    setError(null);
    try {
      const { user } = mode === 'login' ? await api.login(email, password) : await api.register(String(f.get('name')), email, password, String(f.get('website') ?? ''));
      onAuth(user);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'unknown', 'Algo deu errado.'));
    } finally {
      setBusy(false);
    }
  }

  const issue = (field: string) => error?.issues.find((i) => i.path === field)?.message;
  const register = mode === 'register';

  return (
    <main className="auth">
      <section className="auth-story">
        <Logo light />
        <h2 className="auth-pitch">Treine seus investimentos com dinheiro de mentira e taxas de verdade.</h2>
        <p className="auth-lede">
          Compare CDB, LCI, Tesouro Selic e poupança com as taxas de hoje do Banco Central, projete seus aportes e monte uma carteira de ações da B3 com R$ 100 mil fictícios.
        </p>
        <GrowthHero indicators={indicators} />
      </section>

      <section className="auth-panel">
        <div className="auth-card" key={mode}>
          <div className="auth-hello">
            <Capi size={64} mood="wave" />
            <p className="auth-hello-bubble">{register ? 'Oba! Crie sua conta e eu te mostro tudo por aqui.' : 'Oi, eu sou a Capi. Entre e vamos fazer esse dinheiro render.'}</p>
          </div>
          <h1>{register ? 'Criar conta' : 'Entrar'}</h1>
          <p className="auth-sub">{register ? 'Leva menos de um minuto e não pede nenhum dado bancário.' : 'Bom te ver de novo.'}</p>
          <form onSubmit={submit} noValidate>
            {register && (
              <label>
                Nome
                <input name="name" autoComplete="name" required minLength={2} aria-invalid={!!issue('name')} placeholder="Como quer ser chamado" />
                {issue('name') && <small className="field-error">{issue('name')}</small>}
              </label>
            )}
            {register && (
              // Armadilha para robôs: invisível e fora da ordem de tabulação; pessoas nunca preenchem.
              <div className="visually-hidden" aria-hidden="true">
                <label>
                  Site
                  <input name="website" tabIndex={-1} autoComplete="off" />
                </label>
              </div>
            )}
            <label>
              E-mail
              <input name="email" type="email" autoComplete="email" required aria-invalid={!!issue('email')} placeholder="voce@exemplo.com" />
              {issue('email') && <small className="field-error">{issue('email')}</small>}
            </label>
            <label>
              Senha
              <input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} required
                minLength={register ? 10 : 1} aria-invalid={!!issue('password')} />
              {register && !issue('password') && <small className="hint">Pelo menos 10 caracteres.</small>}
              {issue('password') && <small className="field-error">{issue('password')}</small>}
            </label>
            {error && !error.issues.length && <p className="error-note" role="alert"><Icon name="alert" size={16} /> {error.message}</p>}
            <button className="btn btn-primary btn-lg" disabled={busy}>
              {busy ? <><span className="spinner spinner-sm" aria-hidden="true" /> Aguarde…</> : register ? 'Criar conta' : 'Entrar'}
            </button>
          </form>
          <p className="auth-switch">
            {register ? 'Já tem conta?' : 'Ainda não tem conta?'}{' '}
            <button className="link" onClick={() => { setMode(register ? 'login' : 'register'); setError(null); }}>
              {register ? 'Entrar' : 'Criar conta grátis'}
            </button>
          </p>
        </div>
      </section>
    </main>
  );
}

/**
 * O destaque da tela de entrada: quanto R$ 1.000 por mês viram em 10 anos no CDI de hoje,
 * desenhado como uma curva que cresce, com a Capi sentada no topo.
 */
function GrowthHero({ indicators }: { indicators: Cached<Indicators> | null }) {
  const cdi = indicators?.data.cdi.value ?? null;
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setShown(true), 150);
    return () => clearTimeout(t);
  }, []);

  const months = 120;
  const r = cdi === null ? 0 : Math.pow(1 + cdi / 100, 1 / 12) - 1;
  const balances: number[] = [];
  let b = 0;
  for (let m = 0; m <= months; m++) {
    balances.push(b);
    b = b * (1 + r) + 1000;
  }
  const final = balances.at(-1)!;
  const invested = 1000 * months;
  const W = 520, H = 220;
  const max = Math.max(final, invested) * 1.05 || 1;
  const pts = balances.map((v, i) => [(i / months) * W, H - (v / max) * H] as const);
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const [capiX, capiY] = pts.at(-1)!;

  return (
    <figure className={`hero ${shown ? 'hero-on' : ''}`}>
      <div className="hero-numbers">
        <span>R$ 1.000 por mês, por 10 anos, no CDI de hoje</span>
        <b>{cdi === null ? '—' : money(Math.round(final))}</b>
        <small>
          {cdi === null
            ? 'Carregando a taxa do Banco Central…'
            : `${money(invested)} saíram do seu bolso; o resto são juros a ${pct(cdi)} ao ano (antes do IR, CDI de ${dateBr(indicators!.data.cdi.date)}).`}
        </small>
      </div>
      <svg className="hero-chart" viewBox={`0 -90 ${W} ${H + 100}`} aria-hidden="true">
        <line className="hero-invested" x1="0" y1={H} x2={W} y2={H - (invested / max) * H} />
        <path className="hero-area" d={`${d} L${W} ${H} L0 ${H}Z`} />
        <path className="hero-line" d={d} pathLength={1} />
        <g className="hero-capi" style={{ transform: `translate(${capiX - 74}px, ${capiY - 88}px)` }}>
          <Capi size={92} mood="happy" />
        </g>
      </svg>
      <figcaption className="hero-legend">
        <span><i className="hero-key-line" /> saldo com juros</span>
        <span><i className="hero-key-dash" /> só o que você guardou</span>
      </figcaption>
    </figure>
  );
}
