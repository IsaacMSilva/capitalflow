import { Router } from 'express';
import { z } from 'zod';
import type { Config } from '../config.ts';
import type { DB } from '../db.ts';
import { currentUser } from '../middleware/auth.ts';
import { limiter } from '../middleware/rateLimit.ts';
import type { MarketService } from '../market/service.ts';
import { listTrades, MAX_QUANTITY, placeOrder, resetPortfolio, summary } from '../portfolio/portfolio.ts';

const orderSchema = z.object({
  symbol: z.string().trim().min(1).max(12),
  side: z.enum(['buy', 'sell'], 'Escolha comprar ou vender.'),
  quantity: z
    .number('Informe a quantidade.')
    .int('A quantidade precisa ser um número inteiro.')
    .min(1, 'Pelo menos 1 unidade.')
    .max(MAX_QUANTITY, `No máximo ${MAX_QUANTITY.toLocaleString('pt-BR')} unidades.`),
});

const tradesQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.iso.datetime({ offset: true }).optional(),
});

const resetSchema = z.object({ confirm: z.literal('ZERAR', 'Digite ZERAR para confirmar.') });

export function portfolioRoutes(db: DB, config: Config, market: MarketService) {
  const router = Router();
  const orderLimit = limiter(db, {
    name: 'orders',
    windowMs: 60 * 60_000,
    limit: config.NODE_ENV === 'test' ? 1000 : 120,
    key: (req) => (req.user ? `u:${req.user.id}` : undefined),
    message: 'Muitas ordens em pouco tempo. Aguarde alguns minutos.',
  });

  router.get('/', async (req, res) => {
    res.json(await summary(db, market, currentUser(req).id, config.STARTING_CASH));
  });

  router.get('/trades', async (req, res) => {
    const q = tradesQuery.parse(req.query);
    res.json(await listTrades(db, currentUser(req).id, q.limit, q.before));
  });

  router.post('/orders', orderLimit, async (req, res) => {
    const order = orderSchema.parse(req.body);
    const result = await placeOrder(db, market, currentUser(req).id, config.STARTING_CASH, order);
    req.log?.info({ userId: currentUser(req).id, side: result.side, symbol: result.symbol }, 'ordem executada');
    res.status(201).json(result);
  });

  router.post('/reset', orderLimit, async (req, res) => {
    resetSchema.parse(req.body);
    await resetPortfolio(db, currentUser(req).id, config.STARTING_CASH);
    res.status(204).end();
  });

  return router;
}
