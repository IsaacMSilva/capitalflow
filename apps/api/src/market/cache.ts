import type { DB } from '../db.ts';
import { UpstreamError } from './http.ts';

export interface Cached<T> {
  data: T;
  fetchedAt: string;
  /** true quando a fonte falhou e o valor é o último que deu certo. */
  stale: boolean;
}

// Pedidos iguais ao mesmo tempo, na mesma instância, viram uma única chamada externa.
const inflight = new Map<string, Promise<unknown>>();

/**
 * Busca no cache; se passou do prazo, chama a fonte e guarda o resultado.
 * Se a fonte estiver fora do ar, devolve o último valor bom marcado como "stale".
 * Só respostas válidas são guardadas: erros (ativo inexistente, chave ausente) nunca entram no cache.
 */
export async function cached<T>(db: DB, key: string, ttlMs: number, load: () => Promise<T>): Promise<Cached<T>> {
  const row = await db.one<{ payload: T; fetched_at: Date; age_ms: number }>(
    `SELECT payload, fetched_at, (EXTRACT(EPOCH FROM now() - fetched_at) * 1000)::float8 AS age_ms
     FROM market_cache WHERE key = $1`,
    [key],
  );
  if (row && Number(row.age_ms) < ttlMs) return { data: row.payload, fetchedAt: new Date(row.fetched_at).toISOString(), stale: false };

  let pending = inflight.get(key) as Promise<T> | undefined;
  if (!pending) {
    pending = load();
    inflight.set(key, pending);
    pending.finally(() => inflight.delete(key)).catch(() => {});
  }
  try {
    const data = await pending;
    const saved = await db.one<{ fetched_at: Date }>(
      `INSERT INTO market_cache (key, payload, fetched_at) VALUES ($1, $2::jsonb, now())
       ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, fetched_at = EXCLUDED.fetched_at
       RETURNING fetched_at`,
      [key, JSON.stringify(data)],
    );
    return { data, fetchedAt: new Date(saved!.fetched_at).toISOString(), stale: false };
  } catch (err) {
    if (err instanceof UpstreamError && row) {
      return { data: row.payload, fetchedAt: new Date(row.fetched_at).toISOString(), stale: true };
    }
    throw err;
  }
}
