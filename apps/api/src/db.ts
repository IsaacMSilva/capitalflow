import { mkdirSync } from 'node:fs';
import pg from 'pg';

/**
 * Acesso ao Postgres. Em produção (Vercel) usa o Neon via DATABASE_URL.
 * Sem DATABASE_URL, usa o PGlite: o mesmo Postgres compilado para WebAssembly,
 * rodando dentro do processo (em memória nos testes, numa pasta local no dev e no Docker).
 * Todas as consultas usam parâmetros ($1, $2…); nada é concatenado no SQL.
 */
export interface DB {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | undefined>;
  /** Executa vários comandos sem parâmetros (usado nas migrações). */
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: DB) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const MIGRATIONS: string[] = [
  `CREATE TABLE users (
     id            SERIAL PRIMARY KEY,
     email         TEXT NOT NULL,
     name          TEXT NOT NULL,
     password_hash TEXT NOT NULL,
     created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE UNIQUE INDEX users_email ON users (lower(email));
   CREATE TABLE sessions (
     id         TEXT PRIMARY KEY,               -- SHA-256 do token; o token em si nunca é salvo
     user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     expires_at TIMESTAMPTZ NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE INDEX sessions_user ON sessions(user_id);
   CREATE INDEX sessions_expires ON sessions(expires_at);
   -- Contadores do rate limit, compartilhados entre todas as instâncias do servidor.
   CREATE TABLE rate_limits (
     key      TEXT PRIMARY KEY,                 -- SHA-256 de "regra:IP" ou "regra:e-mail"
     hits     INTEGER NOT NULL,
     reset_at TIMESTAMPTZ NOT NULL
   );
   CREATE INDEX rate_limits_reset ON rate_limits(reset_at);
   -- Respostas do Banco Central e da brapi guardadas por alguns minutos (economiza cota e deixa o app rápido).
   CREATE TABLE market_cache (
     key        TEXT PRIMARY KEY,
     payload    JSONB NOT NULL,
     fetched_at TIMESTAMPTZ NOT NULL
   );
   -- Carteira de treino. Todo valor em dinheiro é guardado em centavos (inteiro), sem erro de arredondamento.
   CREATE TABLE portfolios (
     user_id       INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
     cash_cents    BIGINT NOT NULL CHECK (cash_cents >= 0),
     initial_cents BIGINT NOT NULL,
     created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
     reset_at      TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE TABLE positions (
     user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     symbol     TEXT NOT NULL,
     name       TEXT NOT NULL,
     quantity   INTEGER NOT NULL CHECK (quantity > 0),
     cost_cents BIGINT NOT NULL CHECK (cost_cents >= 0),   -- quanto foi pago pelas ações que ainda estão na carteira
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (user_id, symbol)
   );
   CREATE TABLE trades (
     id             TEXT PRIMARY KEY,
     user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     symbol         TEXT NOT NULL,
     name           TEXT NOT NULL,
     side           TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
     quantity       INTEGER NOT NULL CHECK (quantity > 0),
     price_cents    BIGINT NOT NULL CHECK (price_cents > 0),
     total_cents    BIGINT NOT NULL,
     realized_cents BIGINT,                     -- lucro ou prejuízo realizado (só em vendas)
     quote_time     TIMESTAMPTZ,                -- horário da cotação usada na ordem
     created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE INDEX trades_user ON trades(user_id, created_at DESC);`,
];

// Número arbitrário que identifica o lock das migrações (evita duas instâncias migrando ao mesmo tempo).
const MIGRATION_LOCK = 7_364_202;

async function migrate(db: DB) {
  await db.transaction(async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK]);
    await tx.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)');
    const row = await tx.one<{ version: number }>('SELECT version FROM schema_version');
    let version = row?.version ?? 0;
    if (!row) await tx.query('INSERT INTO schema_version (version) VALUES (0)');
    for (; version < MIGRATIONS.length; version++) {
      await tx.exec(MIGRATIONS[version]!);
      await tx.query('UPDATE schema_version SET version = $1', [version + 1]);
    }
  });
}

/** Postgres de verdade (Neon). Pool pequeno: em serverless cada instância atende poucas requisições por vez. */
function fromPool(pool: pg.Pool): DB {
  const wrap = (client: pg.Pool | pg.PoolClient, inTx: boolean): DB => ({
    async query(sql, params = []) {
      return (await client.query(sql, params)).rows;
    },
    async one(sql, params = []) {
      return (await client.query(sql, params)).rows[0];
    },
    async exec(sql) {
      await client.query(sql);
    },
    async transaction(fn) {
      if (inTx) return fn(wrap(client, true));
      const conn = await pool.connect();
      try {
        await conn.query('BEGIN');
        const result = await fn(wrap(conn, true));
        await conn.query('COMMIT');
        return result;
      } catch (err) {
        await conn.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        conn.release();
      }
    },
    async close() {
      if (!inTx) await pool.end();
    },
  });
  return wrap(pool, false);
}

interface PGliteLike {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<unknown>;
  transaction<T>(fn: (tx: { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>; exec(sql: string): Promise<unknown> }) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

function fromPGlite(lite: PGliteLike): DB {
  const wrap = (client: Pick<PGliteLike, 'query' | 'exec'>, inTx: boolean): DB => ({
    async query<T>(sql: string, params: unknown[] = []) {
      return (await client.query<T>(sql, params)).rows;
    },
    async one<T>(sql: string, params: unknown[] = []) {
      return (await client.query<T>(sql, params)).rows[0];
    },
    async exec(sql) {
      await client.exec(sql);
    },
    async transaction(fn) {
      return inTx ? fn(wrap(client, true)) : lite.transaction((tx) => fn(wrap(tx, true)));
    },
    async close() {
      if (!inTx) await lite.close();
    },
  });
  return wrap(lite, false);
}

/**
 * Abre o banco e aplica as migrações.
 * - url começando com postgres:// → Neon/Postgres;
 * - ':memory:' → PGlite em memória (testes);
 * - outro caminho → PGlite gravando naquela pasta (desenvolvimento e Docker).
 */
export async function openDatabase(target: { url?: string; path: string }): Promise<DB> {
  let db: DB;
  if (target.url) {
    const pool = new pg.Pool({
      connectionString: target.url,
      max: 3,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    });
    db = fromPool(pool);
  } else {
    // Import dinâmico: o PGlite não entra no pacote publicado na Vercel.
    const { PGlite } = await import('@electric-sql/pglite');
    if (target.path !== ':memory:') mkdirSync(target.path, { recursive: true });
    const lite = target.path === ':memory:' ? new PGlite() : new PGlite(target.path);
    db = fromPGlite(lite as unknown as PGliteLike);
  }
  await migrate(db);
  return db;
}
