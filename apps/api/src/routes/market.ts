import { Router } from 'express';
import { z } from 'zod';
import type { Config } from '../config.ts';
import type { DB } from '../db.ts';
import { requireAuth } from '../middleware/auth.ts';
import { limiter } from '../middleware/rateLimit.ts';
import { FREE_TICKERS } from '../market/brapi.ts';
import type { MarketService } from '../market/service.ts';

const searchQuery = z.object({
  q: z
    .string()
    .trim()
    .min(2, 'Digite pelo menos 2 letras.')
    .max(30)
    .regex(/^[\p{L}\p{N} .&-]+$/u, 'Use só letras, números e espaços.'),
});

export function marketRoutes(db: DB, config: Config, market: MarketService) {
  const router = Router();
  const test = config.NODE_ENV === 'test';
  // Indicadores são públicos (aparecem na tela de entrada): limite por IP.
  const publicLimit = limiter(db, { name: 'market-public', windowMs: 60_000, limit: test ? 1000 : 60, message: 'Muitas consultas. Aguarde um minuto.' });
  // Cotações custam cota da brapi: limite por conta.
  const userLimit = limiter(db, {
    name: 'market-user',
    windowMs: 10 * 60_000,
    limit: test ? 1000 : 300,
    key: (req) => (req.user ? `u:${req.user.id}` : undefined),
    message: 'Muitas consultas de mercado. Aguarde alguns minutos.',
  });

  router.get('/indicators', publicLimit, async (_req, res) => {
    res.json(await market.indicators());
  });

  router.get('/status', publicLimit, (_req, res) => {
    res.json({ brapiKey: !!config.BRAPI_API_KEY, freeTickers: FREE_TICKERS, quoteTtlMinutes: config.QUOTE_TTL_MINUTES });
  });

  router.get('/search', requireAuth, userLimit, async (req, res) => {
    const { q } = searchQuery.parse(req.query);
    res.json(await market.search(q));
  });

  router.get('/quote/:symbol', requireAuth, userLimit, async (req, res) => {
    res.json(await market.quote(String(req.params.symbol)));
  });

  router.get('/history/:symbol', requireAuth, userLimit, async (req, res) => {
    res.json(await market.history(String(req.params.symbol)));
  });

  return router;
}
