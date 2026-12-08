import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Capi, type CapiMood } from './Capi';

export type GuidePage = 'home' | 'simulators' | 'portfolio' | 'asset';

interface Step {
  /** Seletor do elemento destacado. Sem alvo, a Capi só fala. */
  target?: string;
  title: string;
  text: string;
  mood?: CapiMood;
  /** Pula o passo se o elemento não existir. */
  optional?: boolean;
}

const STEPS: Record<GuidePage, Step[]> = {
  home: [
    { title: 'Oi, eu sou a Capi!', mood: 'wave', text: 'Sou uma capivara tranquila, do tipo que não se desespera quando a bolsa cai. Vou te mostrar o capitalflow em menos de um minuto.' },
    { target: '[data-tour="rates"]', title: 'As taxas de hoje', text: 'Esta faixa mostra Selic, CDI, inflação e poupança, direto do Banco Central. Ela acompanha você em todas as telas.' },
    { target: '[data-tour="rate-cards"]', title: 'O que cada taxa quer dizer', text: 'Cada cartão explica a taxa em português claro. O gráfico de barras mostra a inflação mês a mês.' },
    { target: '[data-tour="wallet-card"]', title: 'Sua carteira de treino', text: 'Você começa com R$ 100 mil de mentira para comprar ações da B3 pelo preço real. Errar aqui não custa nada.' },
    { target: '[data-tour="tools"]', title: 'Simuladores', text: 'Descubra quanto seu dinheiro vira com aportes mensais e qual renda fixa rende mais no prazo que você quer.' },
    { target: '[data-tour="nav"]', title: 'Navegação', mood: 'happy', text: 'Painel, Simuladores e Carteira ficam sempre aqui em cima. Se ficar com dúvida, clique em mim no cantinho da tela.' },
  ],
  simulators: [
    { target: '[data-tour="sim-tabs"]', title: 'Dois simuladores', mood: 'wave', text: 'Juros compostos mostra como o dinheiro cresce com o tempo. Comparar renda fixa coloca as aplicações lado a lado.' },
    { target: '[data-tour="sim-form"]', title: 'Mude os números', text: 'Tudo recalcula sozinho enquanto você digita. Pode escrever no jeito brasileiro: 1.500,50.' },
    { target: '[data-tour="sim-result"]', title: 'O resultado', mood: 'happy', text: 'Passe o mouse no gráfico para ver mês a mês. Na renda fixa, eu já desconto o imposto de renda certo para o prazo e a inflação.' },
  ],
  portfolio: [
    { target: '[data-tour="kpis"]', title: 'Quanto você tem', mood: 'wave', text: 'Patrimônio é o caixa mais o valor das ações pela cotação de agora. O lucro realizado é o que você já embolsou vendendo.' },
    { target: '[data-tour="key-note"]', title: 'Ativos liberados', optional: true, text: 'Sem a chave da brapi, só alguns ativos de teste funcionam. Os links levam direto para eles.' },
    { target: '[data-tour="search"]', title: 'Encontre um ativo', text: 'Busque pelo código (PETR4) ou pelo nome da empresa e abra a página dele para comprar.' },
    { target: '[data-tour="positions"]', title: 'Suas posições', text: 'Cada linha mostra quantas ações você tem, o preço médio que pagou e quanto está ganhando ou perdendo.' },
    { target: '[data-tour="allocation"]', title: 'Alocação', text: 'A rosca mostra como o dinheiro está dividido. Concentrar tudo num ativo só é arriscado.' },
    { target: '[data-tour="history"]', title: 'Histórico', mood: 'happy', text: 'Toda compra e venda fica registrada, com o resultado de cada venda.' },
  ],
  asset: [
    { target: '[data-tour="quote"]', title: 'A cotação', mood: 'wave', text: 'Preço, variação do dia e a hora da cotação. O plano gratuito da brapi tem atraso, então os preços podem estar até 30 minutos atrás.' },
    { target: '[data-tour="chart"]', title: 'Os últimos 3 meses', text: 'O fechamento de cada pregão. Passe o mouse para ver o preço de cada dia.' },
    { target: '[data-tour="ticket"]', title: 'Comprar ou vender', mood: 'happy', text: 'Escolha a quantidade e confirme. A ordem sai pelo preço do servidor; não dá para inventar preço. Bons treinos!' },
  ],
};

const storageKey = (user: number, page: GuidePage) => `capitalflow:tour:${user}:${page}`;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Espera a página marcar que terminou de carregar (data-page-ready). */
function whenReady(cb: () => void) {
  let tries = 0;
  const timer = setInterval(() => {
    if (document.querySelector('[data-page-ready]') || ++tries > 30) {
      clearInterval(timer);
      cb();
    }
  }, 150);
  return () => clearInterval(timer);
}

const visible = (el: Element | null): el is HTMLElement => {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth;
};

export function Guide({ userId, page }: { userId: number; page: GuidePage | null }) {
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [talking, setTalking] = useState(false);
  const next = useRef<HTMLButtonElement>(null);

  const begin = useCallback((p: GuidePage) => {
    setSteps(STEPS[p].filter((s) => !s.optional || visible(document.querySelector(s.target!))));
    setIndex(0);
  }, []);
  const start = useCallback(() => { if (page) whenReady(() => begin(page)); }, [page, begin]);

  const close = useCallback(() => {
    if (page) localStorage.setItem(storageKey(userId, page), 'done');
    setSteps(null);
    setRect(null);
  }, [page, userId]);

  // Primeira visita a cada tipo de página: a Capi se apresenta sozinha.
  useEffect(() => {
    setSteps(null);
    if (!page || localStorage.getItem(storageKey(userId, page))) return;
    let cancel = () => {};
    const t = setTimeout(() => { cancel = whenReady(() => begin(page)); }, 500);
    return () => { clearTimeout(t); cancel(); };
  }, [page, userId, begin]);

  // Outros pontos do app podem pedir o tour (ex.: botão "Fazer o tour").
  useEffect(() => {
    window.addEventListener('capitalflow:tour', start);
    return () => window.removeEventListener('capitalflow:tour', start);
  }, [start]);

  const step = steps?.[index];

  // Ao trocar de passo: rola até o alvo, a Capi "fala" e o foco vai para o botão principal.
  useEffect(() => {
    if (!step) return;
    const el = step.target ? document.querySelector(step.target) : null;
    const behavior = reduced() ? 'auto' : 'smooth';
    if (visible(el)) {
      // No celular o balão ocupa a parte de baixo: o alvo sobe para o topo, logo abaixo da barra.
      if (innerWidth <= 860) scrollTo({ top: el.getBoundingClientRect().top + scrollY - 80, behavior });
      else el.scrollIntoView({ block: 'center', behavior });
    }
    setTalking(true);
    const t = setTimeout(() => setTalking(false), 1600);
    next.current?.focus({ preventScroll: true });
    return () => clearTimeout(t);
  }, [step]);

  // Acompanha a posição do alvo enquanto a página rola ou muda de tamanho.
  useLayoutEffect(() => {
    if (!step?.target) {
      setRect(null);
      return;
    }
    let raf = 0;
    let last = '';
    const loop = () => {
      const el = document.querySelector(step.target!);
      const r = visible(el) ? el.getBoundingClientRect() : null;
      const sig = r ? `${r.x}|${r.y}|${r.width}|${r.height}` : '';
      if (sig !== last) {
        last = sig;
        setRect(r);
      }
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [step]);

  useEffect(() => {
    if (!steps) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [steps, close]);

  if (!page) return null;

  if (!steps || !step) {
    return (
      <button className="guide-fab" data-tour="help" onClick={start} aria-label="Pedir ajuda à Capi" title="Ajuda da Capi">
        <Capi size={58} mood="idle" />
        <span className="guide-fab-label">Ajuda</span>
      </button>
    );
  }

  const last = index === steps.length - 1;
  // Se o alvo estiver no canto inferior direito, a Capi muda para a esquerda para não cobrir.
  const dockLeft = !!rect && rect.right > innerWidth - 440 && rect.bottom > innerHeight - 300;
  const mood: CapiMood = talking ? 'talk' : step.mood ?? 'idle';
  const pad = 8;

  return (
    <>
      <div className={`guide-veil ${rect ? 'guide-veil-off' : ''}`} aria-hidden="true" />
      {rect && (
        <div className="guide-spot" aria-hidden="true"
          style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }} />
      )}
      <section className={`guide ${dockLeft ? 'guide-left' : ''}`} role="dialog" aria-modal="false" aria-labelledby="guide-title" aria-describedby="guide-text">
        <div className="guide-bubble" key={`${page}-${index}`}>
          <div className="guide-progress" aria-hidden="true">
            {steps.map((_, i) => <i key={i} className={i <= index ? 'on' : ''} />)}
          </div>
          <p className="guide-count">Passo {index + 1} de {steps.length}</p>
          <h2 id="guide-title">{step.title}</h2>
          <p id="guide-text" aria-live="polite">{step.text}</p>
          <div className="guide-actions">
            <button className="btn btn-quiet" onClick={close}>{last ? 'Fechar' : 'Pular tour'}</button>
            <span>
              {index > 0 && <button className="btn" onClick={() => setIndex(index - 1)}>Voltar</button>}
              <button ref={next} className="btn btn-primary" onClick={() => (last ? close() : setIndex(index + 1))}>
                {last ? 'Entendi!' : 'Próximo'}
              </button>
            </span>
          </div>
        </div>
        <Capi size={96} mood={mood} className="guide-robot" />
      </section>
    </>
  );
}

/** Abre o tour da página atual a partir de qualquer botão. */
export const startTour = () => window.dispatchEvent(new Event('capitalflow:tour'));
