import type { Fetcher } from '../src/market/http.ts';

/**
 * Substituto do Banco Central e da brapi nos testes: responde no mesmo formato das APIs reais
 * (conferido em 08/12/2026), para os testes nunca dependerem da internet nem gastarem cota.
 */
export function fakeMarket() {
  const state = {
    prices: new Map<string, number>([
      ['PETR4', 40.6],
      ['VALE3', 58.24],
      ['ITUB4', 38.1],
    ]),
    /** Símbolos que só funcionam com chave (simula o plano gratuito). */
    needsKey: new Set<string>(['WEGE3']),
    down: false,
    status429: false,
    calls: [] as { url: URL; auth: string | null }[],
    bcb: {
      432: [{ data: '05/11/2026', valor: '13.75' }],
      4389: [{ data: '05/12/2026', valor: '13.65' }],
      13522: [{ data: '01/10/2026', valor: '4.63' }],
      195: [{ data: '07/12/2026', dataFim: '07/01/2027', valor: '0.6697' }],
      433: Array.from({ length: 12 }, (_, i) => ({ data: `01/${String(i + 1).padStart(2, '0')}/2026`, valor: (0.1 + i * 0.05).toFixed(2) })),
    } as Record<number, unknown[]>,
  };

  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  const fetcher: Fetcher = async (input, init) => {
    const url = new URL(String(input));
    const auth = new Headers(init?.headers).get('authorization');
    state.calls.push({ url, auth });
    if (state.down) throw new TypeError('fetch failed');
    if (state.status429) return json(429, { error: true, message: 'Too many requests' });

    if (url.hostname === 'bcb.test') {
      const code = Number(/bcdata\.sgs\.(\d+)\//.exec(url.pathname)?.[1]);
      const rows = state.bcb[code];
      if (!rows) return new Response('<html>Requisição inválida!</html>', { status: 400 });
      if (!url.searchParams.get('dataInicial') || !url.searchParams.get('dataFinal')) return json(400, { erro: 'datas' });
      // A API real devolve em ordem crescente, mas a ordem não é garantida: embaralha para testar.
      return json(200, [...rows].reverse());
    }

    if (url.hostname === 'brapi.test') {
      const symbol = url.searchParams.get('symbols') ?? '';
      if (url.pathname === '/api/v2/tickers') {
        const q = (url.searchParams.get('search') ?? '').toUpperCase();
        const all = [
          { symbol: 'PETR4', name: 'PETROBRAS', longName: 'Petroleo Brasileiro SA Pfd', assetType: 'stock', sector: 'Energy Minerals', isActive: true },
          { symbol: 'PETR4F', name: 'PETROBRAS', longName: 'Petroleo Brasileiro SA Pfd', assetType: 'stock', sector: 'Energy Minerals', isActive: true },
          { symbol: 'PETR3', name: 'PETROBRAS', longName: 'Petroleo Brasileiro SA', assetType: 'stock', sector: 'Energy Minerals', isActive: true },
        ];
        return json(200, { results: all.filter((a) => a.symbol.startsWith(q) || a.name.includes(q)) });
      }
      if (!auth && state.needsKey.has(symbol)) {
        return json(401, { error: true, message: 'Token de autenticação não fornecido.', code: 'MISSING_TOKEN' });
      }
      const price = state.prices.get(symbol) ?? (auth && state.needsKey.has(symbol) ? 52.3 : undefined);
      if (price === undefined) return json(404, { error: true, message: `Não encontramos a ação ${symbol}` });
      if (url.pathname === '/api/v2/stocks/quote') {
        return json(200, {
          results: [
            {
              requestedSymbol: symbol,
              symbol,
              changed: false,
              data: {
                shortName: symbol,
                longName: `Empresa ${symbol}`,
                currency: 'BRL',
                regularMarketPrice: price,
                regularMarketChange: -1.58,
                regularMarketChangePercent: -3.75,
                regularMarketPreviousClose: 42.18,
                regularMarketDayHigh: 41.09,
                regularMarketDayLow: 40.22,
                regularMarketTime: '2026-12-08T16:57:30.000Z',
                logourl: `https://icons.brapi.dev/icons/${symbol}.svg`,
              },
            },
          ],
          requestedAt: '2026-12-08T16:58:41.423Z',
          took: 0,
        });
      }
      if (url.pathname === '/api/v2/stocks/historical') {
        // A brapi devolve do mais recente para o mais antigo.
        return json(200, {
          results: [
            {
              symbol,
              data: {
                usedInterval: '1d',
                usedRange: '3mo',
                historicalDataPrice: [
                  { date: 1796698800, open: 40.89, high: 41.09, low: 40.22, close: 40.59, volume: 1 },
                  { date: 1796612400, open: 42.19, high: 42.68, low: 42.03, close: 42.18, volume: 1 },
                  { date: 1796353200, open: 41.18, high: 41.84, low: 41.12, close: null, volume: 0 },
                ],
              },
            },
          ],
        });
      }
    }
    return json(404, { error: true });
  };

  const callsTo = (path: string) => state.calls.filter((c) => c.url.pathname.includes(path)).length;
  return { fetcher, state, callsTo };
}

export const testEnv = (extra: Record<string, string> = {}) => ({
  NODE_ENV: 'test',
  APP_ORIGINS: 'http://localhost:5173',
  BCB_BASE_URL: 'https://bcb.test',
  BRAPI_BASE_URL: 'https://brapi.test',
  ...extra,
});
