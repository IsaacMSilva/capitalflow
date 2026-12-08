import { Router } from 'express';
import { z } from 'zod';
import type { Config } from '../config.ts';
import type { DB } from '../db.ts';
import { limiter } from '../middleware/rateLimit.ts';
import type { MarketService } from '../market/service.ts';
import { compareFixedIncome, compound } from '../sim/finance.ts';

const money = (max: number) => z.number().finite().min(0, 'Não pode ser negativo.').max(max, `No máximo ${max.toLocaleString('pt-BR')}.`);

const compoundSchema = z.object({
  initial: money(1_000_000_000),
  monthly: money(10_000_000),
  annualRate: z.number().finite().min(-50).max(200),
  months: z.number().int().min(1, 'Pelo menos 1 mês.').max(600, 'No máximo 600 meses (50 anos).'),
  inflation: z.number().finite().min(-20).max(100).optional(),
});

const fixedIncomeSchema = z.object({
  amount: z.number().finite().min(1, 'Informe um valor.').max(1_000_000_000),
  months: z.number().int().min(1, 'Pelo menos 1 mês.').max(360, 'No máximo 360 meses (30 anos).'),
  cdbPercent: z.number().finite().min(1).max(300).default(100),
  lciPercent: z.number().finite().min(1).max(300).default(90),
});

export function simulateRoutes(db: DB, config: Config, market: MarketService) {
  const router = Router();
  const limit = limiter(db, {
    name: 'simulate',
    windowMs: 60_000,
    limit: config.NODE_ENV === 'test' ? 1000 : 60,
    key: (req) => (req.user ? `u:${req.user.id}` : undefined),
    message: 'Muitas simulações seguidas. Aguarde um minuto.',
  });

  router.post('/compound', limit, (req, res) => {
    res.json(compound(compoundSchema.parse(req.body)));
  });

  router.post('/fixed-income', limit, async (req, res) => {
    const input = fixedIncomeSchema.parse(req.body);
    const ind = await market.indicators();
    const rates = {
      selic: ind.data.selic.value,
      cdi: ind.data.cdi.value,
      poupancaMonthly: ind.data.poupancaMonthly.value,
      ipca12m: ind.data.ipca12m.value,
    };
    res.json({ ...compareFixedIncome(input, rates), rates, ratesFetchedAt: ind.fetchedAt, stale: ind.stale });
  });

  return router;
}
