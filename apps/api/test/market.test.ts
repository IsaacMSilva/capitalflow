import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { openDatabase, type DB } from '../src/db.ts';
import { fakeMarket, testEnv } from './fakeMarket.ts';

let db: DB;
let market: ReturnType<typeof fakeMarket>;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  db = await openDatabase({ path: ':memory:' });
  market = fakeMarket();
  app = createApp(db, loadConfig(testEnv()), { fetch: market.fetcher });
});

async function signUp(target = app) {
  const agent = request.agent(target);
  const res = await agent.post('/api/auth/register').send({ name: 'Ana', email: 'ana@example.com', password: 'senha-forte-123' });
  expect(res.status).toBe(201);
  return agent;
}

describe('indicadores do Banco Central', () => {
  it('lê as séries do SGS e devolve datas ISO e números', async () => {
    const r = await request(app).get('/api/market/indicators');
    expect(r.status).toBe(200);
    expect(r.body.stale).toBe(false);
    expect(r.body.data.selic).toEqual({ date: '2026-11-05', value: 13.75 });
    expect(r.body.data.cdi.value).toBe(13.65);
    expect(r.body.data.ipca12m.value).toBe(4.63);
    expect(r.body.data.poupancaMonthly.value).toBe(0.6697);
    expect(r.body.data.ipcaMonthly).toHaveLength(12);
    expect(r.body.data.ipcaMonthly[0].date).toBe('2026-01-01');
  });

  it('guarda em cache: a segunda consulta não chama o Banco Central', async () => {
    await request(app).get('/api/market/indicators');
    const first = market.state.calls.length;
    expect(first).toBe(5);
    await request(app).get('/api/market/indicators');
    expect(market.state.calls.length).toBe(first);
  });

  it('com a fonte fora do ar, usa o último valor bom e avisa', async () => {
    await request(app).get('/api/market/indicators');
    await db.query("UPDATE market_cache SET fetched_at = now() - interval '2 days'");
    market.state.down = true;
    const r = await request(app).get('/api/market/indicators');
    expect(r.status).toBe(200);
    expect(r.body.stale).toBe(true);
    expect(r.body.data.selic.value).toBe(13.75);
  });

  it('sem cache e com a fonte fora do ar, responde 503 com mensagem clara', async () => {
    market.state.down = true;
    const r = await request(app).get('/api/market/indicators');
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe('upstream_unavailable');
    expect(r.body.error.message).toMatch(/Banco Central/);
  });

  it('recusa resposta em formato inesperado em vez de mostrar número errado', async () => {
    market.state.bcb[432] = [{ data: '05/11/2026', valor: 'abc' }];
    const r = await request(app).get('/api/market/indicators');
    expect(r.status).toBe(503);
  });

  it('informa se a chave da brapi está configurada sem revelar a chave', async () => {
    const r = await request(app).get('/api/market/status');
    expect(r.body).toMatchObject({ brapiKey: false, freeTickers: ['PETR4', 'VALE3', 'ITUB4', 'MGLU3'] });
    const withKey = createApp(db, loadConfig(testEnv({ BRAPI_API_KEY: 'chave-secreta-de-teste' })), { fetch: market.fetcher });
    const r2 = await request(withKey).get('/api/market/status');
    expect(r2.body.brapiKey).toBe(true);
    expect(JSON.stringify(r2.body)).not.toContain('chave-secreta-de-teste');
  });
});

describe('cotações da brapi', () => {
  it('exige login', async () => {
    expect((await request(app).get('/api/market/quote/PETR4')).status).toBe(401);
  });

  it('busca a cotação, normaliza o código e guarda em cache', async () => {
    const agent = await signUp();
    const r = await agent.get('/api/market/quote/petr4');
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ symbol: 'PETR4', name: 'Empresa PETR4', price: 40.6, changePercent: -3.75, currency: 'BRL' });
    await agent.get('/api/market/quote/PETR4');
    expect(market.callsTo('/stocks/quote')).toBe(1);
  });

  it('sem chave, explica quais ativos funcionam', async () => {
    const agent = await signUp();
    const r = await agent.get('/api/market/quote/WEGE3');
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe('api_key_required');
    expect(r.body.error.message).toMatch(/PETR4, VALE3, ITUB4, MGLU3/);
    expect((await agent.get('/api/market/quote/WEGE3')).status).toBe(422);
    expect(market.callsTo('/stocks/quote')).toBe(1);
  });

  it('com chave, manda o token no cabeçalho (nunca na URL)', async () => {
    const keyed = createApp(db, loadConfig(testEnv({ BRAPI_API_KEY: 'chave-de-teste' })), { fetch: market.fetcher });
    const agent = await signUp(keyed);
    const r = await agent.get('/api/market/quote/WEGE3');
    expect(r.status).toBe(200);
    const call = market.state.calls.at(-1)!;
    expect(call.auth).toBe('Bearer chave-de-teste');
    expect(call.url.search).not.toContain('chave-de-teste');
  });

  it('ativo inexistente dá 404, não entra no cache do banco e não é perguntado de novo logo em seguida', async () => {
    const agent = await signUp();
    expect((await agent.get('/api/market/quote/ABCD3')).status).toBe(404);
    expect((await agent.get('/api/market/quote/ABCD3')).status).toBe(404);
    expect(market.callsTo('/stocks/quote')).toBe(1);
    expect(await db.query("SELECT key FROM market_cache WHERE key LIKE 'quote:%'")).toEqual([]);
  });

  it('código fora do padrão da B3 é recusado sem chamar a brapi', async () => {
    const agent = await signUp();
    for (const bad of ['PETR', 'PETR4F', '..%2Fadmin', 'PETR4%3Fx=1', 'A'.repeat(50)]) {
      const r = await agent.get(`/api/market/quote/${bad}`);
      expect([400, 404]).toContain(r.status);
    }
    expect(market.state.calls.length).toBe(0);
  });

  it('respeita o teto diário de chamadas à brapi, somando todas as contas', async () => {
    const tight = createApp(db, loadConfig(testEnv({ BRAPI_DAILY_LIMIT: '2' })), { fetch: market.fetcher });
    const agent = await signUp(tight);
    expect((await agent.get('/api/market/quote/PETR4')).status).toBe(200);
    expect((await agent.get('/api/market/quote/VALE3')).status).toBe(200);
    const over = await agent.get('/api/market/quote/ITUB4');
    expect(over.status).toBe(503);
    expect(over.body.error.message).toMatch(/limite diário/);
    expect(market.callsTo('/stocks/quote')).toBe(2);
    // O que já estava em cache continua disponível.
    expect((await agent.get('/api/market/quote/PETR4')).status).toBe(200);
  });

  it('limite da brapi vira 503 com mensagem amigável', async () => {
    const agent = await signUp();
    market.state.status429 = true;
    const r = await agent.get('/api/market/quote/VALE3');
    expect(r.status).toBe(503);
    expect(r.body.error.message).toMatch(/limite de consultas/);
  });

  it('histórico vem do mais antigo para o mais recente e sem pregões vazios', async () => {
    const agent = await signUp();
    const r = await agent.get('/api/market/history/PETR4');
    expect(r.status).toBe(200);
    expect(r.body.data).toEqual([
      { date: '2026-12-07', close: 42.18 },
      { date: '2026-12-08', close: 40.59 },
    ]);
    expect(market.state.calls.at(-1)!.url.searchParams.get('range')).toBe('3mo');
  });

  it('busca ativos e esconde o mercado fracionário', async () => {
    const agent = await signUp();
    const r = await agent.get('/api/market/search').query({ q: 'petr' });
    expect(r.status).toBe(200);
    expect(r.body.data.map((a: { symbol: string }) => a.symbol)).toEqual(['PETR4', 'PETR3']);
    expect((await agent.get('/api/market/search').query({ q: 'a' })).status).toBe(400);
    expect((await agent.get('/api/market/search').query({ q: '<script>' })).status).toBe(400);
  });
});

describe('simuladores', () => {
  it('juros compostos validam a entrada', async () => {
    const agent = await signUp();
    const ok = await agent.post('/api/simulate/compound').send({ initial: 1000, monthly: 100, annualRate: 0, months: 12 });
    expect(ok.status).toBe(200);
    expect(ok.body.final).toBe(2200);
    const bad = await agent.post('/api/simulate/compound').send({ initial: -1, monthly: 'x', annualRate: 10, months: 9999 });
    expect(bad.status).toBe(400);
    expect(bad.body.error.issues.map((i: { path: string }) => i.path).sort()).toEqual(['initial', 'monthly', 'months']);
  });

  it('renda fixa usa as taxas atuais do Banco Central', async () => {
    const agent = await signUp();
    const r = await agent.post('/api/simulate/fixed-income').send({ amount: 10_000, months: 12 });
    expect(r.status).toBe(200);
    expect(r.body.rates).toEqual({ selic: 13.75, cdi: 13.65, poupancaMonthly: 0.6697, ipca12m: 4.63 });
    expect(r.body.options).toHaveLength(4);
    expect(r.body.options.find((o: { id: string }) => o.id === 'cdb').label).toBe('CDB 100% do CDI');
  });

  it('exigem login', async () => {
    expect((await request(app).post('/api/simulate/compound').send({})).status).toBe(401);
  });
});
