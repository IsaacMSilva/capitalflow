import type { Config } from '../config.ts';
import type { DB } from '../db.ts';
import { HttpError } from '../errors.ts';
import { loadIndicators, type Indicators } from './bcb.ts';
import { loadHistory, loadQuote, searchAssets, SYMBOL, type BrapiOptions } from './brapi.ts';
import { cached } from './cache.ts';
import { UpstreamError, type Fetcher } from './http.ts';
import { PgStore } from '../middleware/rateLimit.ts';

const MIN = 60_000;
const NEGATIVE_TTL = 10 * MIN;

/** Ponto único de acesso aos dados de mercado, sempre passando pelo cache. */
export function marketService(db: DB, config: Config, fetcher: Fetcher) {
  // Orçamento diário de chamadas à brapi, compartilhado por todas as contas e instâncias (contador no banco).
  // Estourou: as cotações já guardadas continuam valendo e as novas esperam o dia seguinte.
  const budget = new PgStore(db, 'brapi-upstream');
  budget.init({ windowMs: 24 * 60 * MIN } as Parameters<PgStore['init']>[0]);
  const budgeted: Fetcher = async (input, init) => {
    const { totalHits } = await budget.increment('global');
    if (totalHits > config.BRAPI_DAILY_LIMIT) {
      throw new UpstreamError('O limite diário de consultas de cotação deste app foi atingido. Tente de novo amanhã.', 'BRAPI_DAILY_LIMIT');
    }
    return fetcher(input, init);
  };
  const brapi: BrapiOptions = { fetcher: budgeted, baseUrl: config.BRAPI_BASE_URL, apiKey: config.BRAPI_API_KEY };

  // Respostas definitivas de erro ("ativo não existe", "precisa de chave") valem por 10 minutos nesta instância:
  // evita gastar a cota da brapi repetindo a mesma pergunta. Nunca vão para o cache do banco.
  const negative = new Map<string, { err: HttpError; until: number }>();
  const remembered = async <T>(key: string, run: () => Promise<T>): Promise<T> => {
    const hit = negative.get(key);
    if (hit && hit.until > Date.now()) throw hit.err;
    try {
      return await run();
    } catch (err) {
      if (err instanceof HttpError && (err.code === 'not_found' || err.code === 'api_key_required')) {
        if (negative.size > 500) negative.clear();
        negative.set(key, { err, until: Date.now() + NEGATIVE_TTL });
      }
      throw err;
    }
  };

  const symbolOf = (raw: string) => {
    const s = raw.trim().toUpperCase();
    if (!SYMBOL.test(s)) throw new HttpError(400, 'invalid_symbol', 'Código de ativo inválido. Use o formato da B3, como PETR4 ou BOVA11.');
    return s;
  };

  return {
    symbolOf,
    indicators: () => cached<Indicators>(db, 'bcb:indicators', config.INDICATORS_TTL_MINUTES * MIN, () => loadIndicators(fetcher, config.BCB_BASE_URL)),
    quote: (raw: string) => {
      const symbol = symbolOf(raw);
      return remembered(`quote:${symbol}`, () => cached(db, `quote:${symbol}`, config.QUOTE_TTL_MINUTES * MIN, () => loadQuote(brapi, symbol)));
    },
    history: (raw: string) => {
      const symbol = symbolOf(raw);
      return remembered(`history:${symbol}`, () => cached(db, `history:${symbol}`, 6 * 60 * MIN, () => loadHistory(brapi, symbol)));
    },
    search: (query: string) => cached(db, `search:${query.toLowerCase()}`, 24 * 60 * MIN, () => searchAssets(brapi, query)),
  };
}

export type MarketService = ReturnType<typeof marketService>;
