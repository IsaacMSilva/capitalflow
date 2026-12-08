import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { openDatabase, type DB } from '../src/db.ts';
import { fakeMarket, testEnv } from './fakeMarket.ts';

let db: DB;
let market: ReturnType<typeof fakeMarket>;
let app: ReturnType<typeof createApp>;
let seq = 0;

beforeEach(async () => {
  db = await openDatabase({ path: ':memory:' });
  market = fakeMarket();
  app = createApp(db, loadConfig(testEnv({ STARTING_CASH: '10000' })), { fetch: market.fetcher });
});

async function signUp() {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/register').send({ name: 'Ana', email: `ana${++seq}@example.com`, password: 'senha-forte-123' });
  expect(res.status).toBe(201);
  return agent;
}

type Agent = Awaited<ReturnType<typeof signUp>>;
const order = (agent: Agent, side: 'buy' | 'sell', symbol: string, quantity: number, extra: object = {}) =>
  agent.post('/api/portfolio/orders').send({ side, symbol, quantity, ...extra });

/** Faz o cache da cotação vencer e muda o preço na "brapi". */
async function setPrice(symbol: string, price: number) {
  market.state.prices.set(symbol, price);
  await db.query("UPDATE market_cache SET fetched_at = now() - interval '1 day' WHERE key = $1", [`quote:${symbol}`]);
}

describe('carteira de treino', () => {
  it('começa com o dinheiro fictício inicial', async () => {
    const agent = await signUp();
    const r = await agent.get('/api/portfolio');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ cash: 10_000, initial: 10_000, invested: 0, total: 10_000, profit: 0, positions: [] });
  });

  it('compra pelo preço do servidor, ignorando um preço enviado pelo navegador', async () => {
    const agent = await signUp();
    const r = await order(agent, 'buy', 'petr4', 10, { price: 0.01 });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ symbol: 'PETR4', price: 40.6, total: 406, cash: 9594 });
    const p = (await agent.get('/api/portfolio')).body;
    expect(p.cash).toBe(9594);
    expect(p.positions[0]).toMatchObject({ symbol: 'PETR4', quantity: 10, averagePrice: 40.6, value: 406, profit: 0 });
    expect(p.total).toBe(10_000);
  });

  it('calcula preço médio, lucro realizado e lucro em aberto', async () => {
    const agent = await signUp();
    await order(agent, 'buy', 'VALE3', 10); // 10 × 58,24 = 582,40
    await setPrice('VALE3', 60);
    await order(agent, 'buy', 'VALE3', 10); // 10 × 60 = 600
    let p = (await agent.get('/api/portfolio')).body;
    expect(p.positions[0].averagePrice).toBeCloseTo(59.12, 2);

    await setPrice('VALE3', 65);
    const sell = await order(agent, 'sell', 'VALE3', 5);
    expect(sell.status).toBe(201);
    expect(sell.body.realized).toBeCloseTo(5 * 65 - 295.6, 2); // custo de 5 unidades a 59,12

    p = (await agent.get('/api/portfolio')).body;
    expect(p.positions[0]).toMatchObject({ quantity: 15, price: 65, value: 975 });
    expect(p.positions[0].cost).toBeCloseTo(886.8, 2);
    expect(p.realized).toBeCloseTo(29.4, 2);
    expect(p.total).toBeCloseTo(p.cash + 975, 2);
    expect(p.profit).toBeCloseTo(p.total - 10_000, 2);
  });

  it('vender tudo remove a posição e zera o custo', async () => {
    const agent = await signUp();
    await order(agent, 'buy', 'ITUB4', 3);
    await order(agent, 'sell', 'ITUB4', 3);
    const p = (await agent.get('/api/portfolio')).body;
    expect(p.positions).toEqual([]);
    expect(p.cash).toBe(10_000);
  });

  it('recusa compra sem saldo e venda sem ações, sem mexer na carteira', async () => {
    const agent = await signUp();
    const tooMuch = await order(agent, 'buy', 'PETR4', 1000);
    expect(tooMuch.status).toBe(400);
    expect(tooMuch.body.error.code).toBe('insufficient_funds');
    const noShares = await order(agent, 'sell', 'PETR4', 1);
    expect(noShares.status).toBe(400);
    expect(noShares.body.error.code).toBe('insufficient_position');
    await order(agent, 'buy', 'PETR4', 2);
    expect((await order(agent, 'sell', 'PETR4', 3)).body.error.message).toMatch(/só 2/);
    expect((await agent.get('/api/portfolio')).body.cash).toBeCloseTo(10_000 - 81.2, 2);
  });

  it('valida a ordem', async () => {
    const agent = await signUp();
    for (const body of [
      { side: 'buy', symbol: 'PETR4', quantity: 1.5 },
      { side: 'buy', symbol: 'PETR4', quantity: 0 },
      { side: 'buy', symbol: 'PETR4', quantity: -3 },
      { side: 'buy', symbol: 'PETR4', quantity: '10' },
      { side: 'short', symbol: 'PETR4', quantity: 1 },
    ]) {
      const r = await agent.post('/api/portfolio/orders').send(body);
      expect(r.status).toBe(400);
    }
    expect((await order(agent, 'buy', 'XXXX', 1)).body.error.code).toBe('invalid_symbol');
  });

  it('duas compras ao mesmo tempo não gastam o mesmo dinheiro', async () => {
    const agent = await signUp();
    await setPrice('PETR4', 1000);
    await agent.get('/api/market/quote/PETR4'); // aquece o cache
    const results = await Promise.all(Array.from({ length: 6 }, () => order(agent, 'buy', 'PETR4', 3))); // 3.000 cada
    const ok = results.filter((r) => r.status === 201).length;
    expect(ok).toBe(3);
    const p = (await agent.get('/api/portfolio')).body;
    expect(p.cash).toBe(1000);
    expect(p.positions[0].quantity).toBe(9);
  });

  it('não negocia com cotação desatualizada', async () => {
    const agent = await signUp();
    await agent.get('/api/market/quote/PETR4');
    await db.query("UPDATE market_cache SET fetched_at = now() - interval '1 day'");
    market.state.down = true;
    const r = await order(agent, 'buy', 'PETR4', 1);
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe('stale_quote');
  });

  it('mostra a posição pelo custo quando a cotação falha', async () => {
    const agent = await signUp();
    await order(agent, 'buy', 'PETR4', 1);
    await db.query('DELETE FROM market_cache');
    market.state.down = true;
    const p = (await agent.get('/api/portfolio')).body;
    expect(p.positions[0]).toMatchObject({ price: null, value: 40.6, profit: null });
    expect(p.positions[0].quoteError).toMatch(/não respondeu/);
  });

  it('lista o histórico do mais recente para o mais antigo, com paginação', async () => {
    const agent = await signUp();
    await order(agent, 'buy', 'PETR4', 1);
    await order(agent, 'buy', 'VALE3', 1);
    await order(agent, 'sell', 'PETR4', 1);
    const all = (await agent.get('/api/portfolio/trades')).body;
    expect(all.map((t: { symbol: string; side: string }) => `${t.side}:${t.symbol}`)).toEqual(['sell:PETR4', 'buy:VALE3', 'buy:PETR4']);
    expect(all[0].realized).toBe(0);
    expect(all[1].realized).toBeNull();
    const page = (await agent.get('/api/portfolio/trades').query({ limit: 2 })).body;
    expect(page).toHaveLength(2);
    const rest = (await agent.get('/api/portfolio/trades').query({ before: page[1].createdAt })).body;
    expect(rest.map((t: { id: string }) => t.id)).toEqual([all[2].id]);
    expect((await agent.get('/api/portfolio/trades').query({ before: 'ontem' })).status).toBe(400);
  });

  it('zerar a carteira exige confirmação e apaga só os dados de quem pediu', async () => {
    const ana = await signUp();
    const bia = await signUp();
    await order(ana, 'buy', 'PETR4', 5);
    await order(bia, 'buy', 'VALE3', 5);
    expect((await ana.post('/api/portfolio/reset').send({})).status).toBe(400);
    expect((await ana.post('/api/portfolio/reset').send({ confirm: 'ZERAR' })).status).toBe(204);
    const a = (await ana.get('/api/portfolio')).body;
    expect(a).toMatchObject({ cash: 10_000, positions: [] });
    expect((await ana.get('/api/portfolio/trades')).body).toEqual([]);
    const b = (await bia.get('/api/portfolio')).body;
    expect(b.positions).toHaveLength(1);
  });

  it('uma conta não vê nem vende ações de outra', async () => {
    const ana = await signUp();
    const bia = await signUp();
    await order(ana, 'buy', 'PETR4', 5);
    expect((await bia.get('/api/portfolio')).body.positions).toEqual([]);
    expect((await bia.get('/api/portfolio/trades')).body).toEqual([]);
    expect((await order(bia, 'sell', 'PETR4', 1)).status).toBe(400);
  });

  it('exige login', async () => {
    expect((await request(app).get('/api/portfolio')).status).toBe(401);
    expect((await request(app).post('/api/portfolio/orders').send({ side: 'buy', symbol: 'PETR4', quantity: 1 })).status).toBe(401);
  });
});
