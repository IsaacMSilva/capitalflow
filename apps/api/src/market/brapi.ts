import { z } from 'zod';
import { HttpError } from '../errors.ts';
import { getJson, UpstreamError, type Fetcher } from './http.ts';

/**
 * Cotações da B3 pela brapi.dev (https://brapi.dev/docs).
 * Sem chave, a brapi libera só alguns ativos de teste; com BRAPI_API_KEY, todos.
 */
export const FREE_TICKERS = ['PETR4', 'VALE3', 'ITUB4', 'MGLU3'] as const;

/** Código de negociação da B3: 4 letras + 1 ou 2 dígitos (PETR4, BOVA11, AAPL34). Sem o "F" do fracionário. */
export const SYMBOL = /^[A-Z]{4}\d{1,2}$/;

export interface BrapiOptions {
  fetcher: Fetcher;
  baseUrl: string;
  apiKey?: string;
}

export interface Quote {
  symbol: string;
  name: string;
  currency: string;
  price: number;
  change: number;
  changePercent: number;
  previousClose: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  marketTime: string;
}

export interface HistoryPoint {
  date: string; // AAAA-MM-DD
  close: number;
}

export interface SearchResult {
  symbol: string;
  name: string;
  type: string;
  sector: string | null;
}

const num = z.number().finite();
const quoteData = z.object({
  shortName: z.string().nullish(),
  longName: z.string().nullish(),
  currency: z.string().nullish(),
  regularMarketPrice: num.positive(),
  regularMarketChange: num.nullish(),
  regularMarketChangePercent: num.nullish(),
  regularMarketPreviousClose: num.nullish(),
  regularMarketDayHigh: num.nullish(),
  regularMarketDayLow: num.nullish(),
  regularMarketTime: z.string().nullish(),
});
const quoteBody = z.object({ results: z.array(z.object({ symbol: z.string(), data: quoteData.nullish() })) });
const historyBody = z.object({
  results: z.array(
    z.object({
      data: z
        .object({ historicalDataPrice: z.array(z.object({ date: z.number(), close: num.nullish() })) })
        .nullish(),
    }),
  ),
});
const searchBody = z.object({
  results: z.array(
    z.object({
      symbol: z.string(),
      name: z.string().nullish(),
      longName: z.string().nullish(),
      assetType: z.string().nullish(),
      sector: z.string().nullish(),
      isActive: z.boolean().nullish(),
    }),
  ),
});

function headers(o: BrapiOptions): Record<string, string> {
  return o.apiKey ? { authorization: `Bearer ${o.apiKey}` } : {};
}

/** Traduz os erros da brapi em mensagens que a pessoa entende. Nunca repassa a resposta crua. */
function failure(status: number, body: unknown, symbol: string, o: BrapiOptions): never {
  const code = (body as { code?: unknown } | null)?.code;
  if (status === 401 || status === 403) {
    if (!o.apiKey || code === 'MISSING_TOKEN') {
      throw new HttpError(
        422,
        'api_key_required',
        `${symbol} precisa da chave da brapi, que ainda não foi configurada. Sem a chave, use ${FREE_TICKERS.join(', ')}.`,
      );
    }
    throw new UpstreamError('A brapi recusou a chave configurada. Confira a BRAPI_API_KEY.');
  }
  if (status === 404) throw new HttpError(404, 'not_found', `Não encontramos o ativo ${symbol} na B3.`);
  if (status === 429) throw new UpstreamError('O limite de consultas da brapi foi atingido. Tente de novo mais tarde.');
  throw new UpstreamError('A brapi não respondeu direito. Tente de novo em instantes.', `brapi ${symbol}: HTTP ${status}`);
}

export async function loadQuote(o: BrapiOptions, symbol: string): Promise<Quote> {
  const url = new URL('/api/v2/stocks/quote', o.baseUrl);
  url.searchParams.set('symbols', symbol);
  const { status, body } = await getJson(o.fetcher, url, 'A brapi', headers(o));
  if (status !== 200) failure(status, body, symbol, o);
  const parsed = quoteBody.safeParse(body);
  if (!parsed.success) throw new UpstreamError('A brapi devolveu uma cotação em formato inesperado.');
  const hit = parsed.data.results.find((r) => r.symbol === symbol);
  if (!hit?.data) throw new HttpError(404, 'not_found', `Não encontramos o ativo ${symbol} na B3.`);
  const d = hit.data;
  if (d.currency && d.currency !== 'BRL') throw new HttpError(422, 'unsupported_asset', 'Só ativos negociados em reais são aceitos.');
  return {
    symbol,
    name: d.longName || d.shortName || symbol,
    currency: 'BRL',
    price: d.regularMarketPrice,
    change: d.regularMarketChange ?? 0,
    changePercent: d.regularMarketChangePercent ?? 0,
    previousClose: d.regularMarketPreviousClose ?? null,
    dayHigh: d.regularMarketDayHigh ?? null,
    dayLow: d.regularMarketDayLow ?? null,
    marketTime: d.regularMarketTime && !Number.isNaN(Date.parse(d.regularMarketTime)) ? new Date(d.regularMarketTime).toISOString() : new Date().toISOString(),
  };
}

/** Fechamentos diários dos últimos 3 meses (o máximo do plano gratuito da brapi). */
export async function loadHistory(o: BrapiOptions, symbol: string): Promise<HistoryPoint[]> {
  const url = new URL('/api/v2/stocks/historical', o.baseUrl);
  url.searchParams.set('symbols', symbol);
  url.searchParams.set('range', '3mo');
  url.searchParams.set('interval', '1d');
  const { status, body } = await getJson(o.fetcher, url, 'A brapi', headers(o));
  if (status !== 200) failure(status, body, symbol, o);
  const parsed = historyBody.safeParse(body);
  if (!parsed.success) throw new UpstreamError('A brapi devolveu o histórico em formato inesperado.');
  const prices = parsed.data.results[0]?.data?.historicalDataPrice ?? [];
  return prices
    .filter((p): p is { date: number; close: number } => typeof p.close === 'number' && p.close > 0)
    .map((p) => ({ date: new Date(p.date * 1000).toISOString().slice(0, 10), close: p.close }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Busca por código ou nome. Não precisa de chave. */
export async function searchAssets(o: BrapiOptions, query: string): Promise<SearchResult[]> {
  const url = new URL('/api/v2/tickers', o.baseUrl);
  url.searchParams.set('search', query);
  url.searchParams.set('limit', '20');
  const { status, body } = await getJson(o.fetcher, url, 'A brapi', headers(o));
  if (status === 429) throw new UpstreamError('O limite de consultas da brapi foi atingido. Tente de novo mais tarde.');
  if (status !== 200) throw new UpstreamError('A busca de ativos não respondeu. Tente de novo em instantes.');
  const parsed = searchBody.safeParse(body);
  if (!parsed.success) throw new UpstreamError('A brapi devolveu a busca em formato inesperado.');
  return parsed.data.results
    .filter((r) => SYMBOL.test(r.symbol) && r.isActive !== false)
    .slice(0, 12)
    .map((r) => ({ symbol: r.symbol, name: r.longName || r.name || r.symbol, type: r.assetType ?? 'stock', sector: r.sector ?? null }));
}
