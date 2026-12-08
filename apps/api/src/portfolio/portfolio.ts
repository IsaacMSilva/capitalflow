import { randomUUID } from 'node:crypto';
import type { DB } from '../db.ts';
import { HttpError } from '../errors.ts';
import type { MarketService } from '../market/service.ts';

export const MAX_POSITIONS = 30;
export const MAX_TRADES = 5_000;
export const MAX_QUANTITY = 1_000_000;

const cents = (reais: number) => Math.round(reais * 100);
const reais = (c: number) => c / 100;

interface PositionRow {
  symbol: string;
  name: string;
  quantity: number;
  cost_cents: number;
}

/** Cria a carteira na primeira visita, com o dinheiro fictício inicial. */
export async function ensurePortfolio(db: DB, userId: number, startingCash: number) {
  await db.query(
    'INSERT INTO portfolios (user_id, cash_cents, initial_cents) VALUES ($1, $2, $2) ON CONFLICT (user_id) DO NOTHING',
    [userId, cents(startingCash)],
  );
}

/** Resumo da carteira com cada posição avaliada pela cotação mais recente disponível. */
export async function summary(db: DB, market: MarketService, userId: number, startingCash: number) {
  await ensurePortfolio(db, userId, startingCash);
  const p = await db.one<{ cash: number; initial: number; reset_at: Date }>(
    'SELECT cash_cents::float8 AS cash, initial_cents::float8 AS initial, reset_at FROM portfolios WHERE user_id = $1',
    [userId],
  );
  const rows = await db.query<PositionRow>(
    'SELECT symbol, name, quantity, cost_cents::float8 AS cost_cents FROM positions WHERE user_id = $1 ORDER BY symbol',
    [userId],
  );
  const realized = await db.one<{ total: number }>(
    'SELECT COALESCE(SUM(realized_cents), 0)::float8 AS total FROM trades WHERE user_id = $1 AND created_at >= $2',
    [userId, p!.reset_at],
  );

  // Cotações em paralelo; se uma falhar, a posição aparece pelo custo e marcada como "sem cotação".
  const positions = await Promise.all(
    rows.map(async (r) => {
      const quantity = Number(r.quantity);
      const cost = Number(r.cost_cents);
      let price: number | null = null;
      let changePercent: number | null = null;
      let quoteError: string | null = null;
      let stale = false;
      try {
        const q = await market.quote(r.symbol);
        price = q.data.price;
        changePercent = q.data.changePercent;
        stale = q.stale;
      } catch (err) {
        quoteError = err instanceof HttpError ? err.message : 'Cotação indisponível.';
      }
      const valueCents = price === null ? cost : Math.round(price * 100) * quantity;
      return {
        symbol: r.symbol,
        name: r.name,
        quantity,
        averagePrice: reais(cost / quantity),
        cost: reais(cost),
        price,
        changePercent,
        value: reais(valueCents),
        profit: price === null ? null : reais(valueCents - cost),
        profitPercent: price === null || cost === 0 ? null : ((valueCents - cost) / cost) * 100,
        stale,
        quoteError,
      };
    }),
  );

  const invested = positions.reduce((s, x) => s + cents(x.value), 0);
  const cash = Number(p!.cash);
  const initial = Number(p!.initial);
  const total = cash + invested;
  return {
    cash: reais(cash),
    initial: reais(initial),
    invested: reais(invested),
    total: reais(total),
    profit: reais(total - initial),
    profitPercent: ((total - initial) / initial) * 100,
    realized: reais(Number(realized!.total)),
    since: new Date(p!.reset_at).toISOString(),
    positions: positions.map((x) => ({ ...x, weight: total > 0 ? (cents(x.value) / total) * 100 : 0 })),
  };
}

export interface OrderInput {
  symbol: string;
  side: 'buy' | 'sell';
  quantity: number;
}

/**
 * Executa uma ordem a mercado pela última cotação da brapi.
 * O preço vem sempre do servidor (o navegador não escolhe o preço) e tudo acontece
 * numa transação com a carteira travada (FOR UPDATE): duas ordens simultâneas não gastam o mesmo dinheiro.
 */
export async function placeOrder(db: DB, market: MarketService, userId: number, startingCash: number, order: OrderInput) {
  const symbol = market.symbolOf(order.symbol);
  const quote = await market.quote(symbol);
  if (quote.stale) {
    throw new HttpError(503, 'stale_quote', 'A cotação não pôde ser atualizada agora. Tente de novo em instantes.');
  }
  const priceCents = cents(quote.data.price);
  const total = priceCents * order.quantity;
  await ensurePortfolio(db, userId, startingCash);

  return db.transaction(async (tx) => {
    const p = await tx.one<{ cash: number }>('SELECT cash_cents::float8 AS cash FROM portfolios WHERE user_id = $1 FOR UPDATE', [userId]);
    const cash = Number(p!.cash);
    const count = await tx.one<{ n: number }>('SELECT COUNT(*)::int AS n FROM trades WHERE user_id = $1', [userId]);
    if (Number(count!.n) >= MAX_TRADES) {
      throw new HttpError(400, 'limit_reached', `Limite de ${MAX_TRADES} ordens por conta. Zere a carteira para recomeçar.`);
    }
    const pos = await tx.one<PositionRow>(
      'SELECT symbol, name, quantity, cost_cents::float8 AS cost_cents FROM positions WHERE user_id = $1 AND symbol = $2 FOR UPDATE',
      [userId, symbol],
    );
    let realized: number | null = null;

    if (order.side === 'buy') {
      if (total > cash) throw new HttpError(400, 'insufficient_funds', 'Saldo insuficiente para esta compra.');
      if (!pos) {
        const n = await tx.one<{ n: number }>('SELECT COUNT(*)::int AS n FROM positions WHERE user_id = $1', [userId]);
        if (Number(n!.n) >= MAX_POSITIONS) {
          throw new HttpError(400, 'limit_reached', `A carteira aceita até ${MAX_POSITIONS} ativos diferentes.`);
        }
        await tx.query('INSERT INTO positions (user_id, symbol, name, quantity, cost_cents) VALUES ($1, $2, $3, $4, $5)', [
          userId,
          symbol,
          quote.data.name,
          order.quantity,
          total,
        ]);
      } else {
        if (Number(pos.quantity) + order.quantity > MAX_QUANTITY) {
          throw new HttpError(400, 'limit_reached', `No máximo ${MAX_QUANTITY.toLocaleString('pt-BR')} unidades por ativo.`);
        }
        await tx.query(
          'UPDATE positions SET quantity = quantity + $3, cost_cents = cost_cents + $4, updated_at = now() WHERE user_id = $1 AND symbol = $2',
          [userId, symbol, order.quantity, total],
        );
      }
      await tx.query('UPDATE portfolios SET cash_cents = cash_cents - $2 WHERE user_id = $1', [userId, total]);
    } else {
      const held = pos ? Number(pos.quantity) : 0;
      if (held < order.quantity) {
        throw new HttpError(400, 'insufficient_position', held ? `Você tem só ${held} unidade(s) de ${symbol}.` : `Você não tem ${symbol} na carteira.`);
      }
      const cost = Number(pos!.cost_cents);
      // Custo proporcional das unidades vendidas (preço médio); vendendo tudo, sai o custo inteiro.
      const soldCost = order.quantity === held ? cost : Math.round((cost * order.quantity) / held);
      realized = total - soldCost;
      if (order.quantity === held) {
        await tx.query('DELETE FROM positions WHERE user_id = $1 AND symbol = $2', [userId, symbol]);
      } else {
        await tx.query(
          'UPDATE positions SET quantity = quantity - $3, cost_cents = cost_cents - $4, updated_at = now() WHERE user_id = $1 AND symbol = $2',
          [userId, symbol, order.quantity, soldCost],
        );
      }
      await tx.query('UPDATE portfolios SET cash_cents = cash_cents + $2 WHERE user_id = $1', [userId, total]);
    }

    const id = randomUUID();
    await tx.query(
      `INSERT INTO trades (id, user_id, symbol, name, side, quantity, price_cents, total_cents, realized_cents, quote_time)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [id, userId, symbol, quote.data.name, order.side, order.quantity, priceCents, total, realized, quote.data.marketTime],
    );
    return {
      id,
      symbol,
      side: order.side,
      quantity: order.quantity,
      price: reais(priceCents),
      total: reais(total),
      realized: realized === null ? null : reais(realized),
      cash: reais(order.side === 'buy' ? cash - total : cash + total),
      quoteTime: quote.data.marketTime,
    };
  });
}

export async function listTrades(db: DB, userId: number, limit: number, before?: string) {
  const rows = await db.query<{
    id: string;
    symbol: string;
    name: string;
    side: 'buy' | 'sell';
    quantity: number;
    price: number;
    total: number;
    realized: number | null;
    quote_time: Date | null;
    created_at: Date;
  }>(
    `SELECT id, symbol, name, side, quantity, price_cents::float8 / 100 AS price, total_cents::float8 / 100 AS total,
            realized_cents::float8 / 100 AS realized, quote_time, created_at
     FROM trades
     WHERE user_id = $1 AND ($2::timestamptz IS NULL OR created_at < $2::timestamptz)
     ORDER BY created_at DESC, id DESC
     LIMIT $3`,
    [userId, before ?? null, limit],
  );
  return rows.map((r) => ({
    id: r.id,
    symbol: r.symbol,
    name: r.name,
    side: r.side,
    quantity: Number(r.quantity),
    price: Number(r.price),
    total: Number(r.total),
    realized: r.realized === null ? null : Number(r.realized),
    quoteTime: r.quote_time ? new Date(r.quote_time).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

/** Zera a carteira: apaga posições e ordens e devolve o dinheiro fictício inicial. */
export async function resetPortfolio(db: DB, userId: number, startingCash: number) {
  await db.transaction(async (tx) => {
    await tx.query('DELETE FROM positions WHERE user_id = $1', [userId]);
    await tx.query('DELETE FROM trades WHERE user_id = $1', [userId]);
    await tx.query(
      `INSERT INTO portfolios (user_id, cash_cents, initial_cents) VALUES ($1, $2, $2)
       ON CONFLICT (user_id) DO UPDATE SET cash_cents = $2, initial_cents = $2, reset_at = now()`,
      [userId, cents(startingCash)],
    );
  });
}
