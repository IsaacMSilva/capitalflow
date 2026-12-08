import { useEffect, useState } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'simulators'; tab: 'juros' | 'renda-fixa' }
  | { name: 'portfolio' }
  | { name: 'asset'; symbol: string }
  | { name: 'notFound' };

export function parse(path: string): Route {
  if (path === '/' || path === '') return { name: 'home' };
  if (/^\/simuladores\/?$/.test(path) || /^\/simuladores\/juros\/?$/.test(path)) return { name: 'simulators', tab: 'juros' };
  if (/^\/simuladores\/renda-fixa\/?$/.test(path)) return { name: 'simulators', tab: 'renda-fixa' };
  if (/^\/carteira\/?$/.test(path)) return { name: 'portfolio' };
  const m = /^\/ativos\/([A-Za-z]{4}\d{1,2})\/?$/.exec(path);
  if (m) return { name: 'asset', symbol: m[1]!.toUpperCase() };
  return { name: 'notFound' };
}

export function navigate(path: string) {
  if (path === location.pathname) return;
  history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(location.pathname));
  useEffect(() => {
    const onPop = () => setRoute(parse(location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  return route;
}

/** Intercepta cliques em <a> internos para navegar sem recarregar a página. */
export function linkProps(href: string) {
  return {
    href,
    onClick: (e: React.MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      navigate(href);
    },
  };
}
