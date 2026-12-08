import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { openDatabase, type DB } from '../src/db.ts';
import { hashPassword, needsRehash, verifyPassword } from '../src/auth/password.ts';
import { PgStore } from '../src/middleware/rateLimit.ts';
import { fakeMarket, testEnv } from './fakeMarket.ts';

const config = loadConfig(testEnv());
const market = fakeMarket();
let db: DB;
let app: ReturnType<typeof createApp>;
let seq = 0;

// Um banco para o arquivo todo; cada teste usa e-mails próprios.
beforeAll(async () => {
  db = await openDatabase({ path: ':memory:' });
  app = createApp(db, config, { fetch: market.fetcher });
});

async function signUp() {
  const agent = request.agent(app);
  const email = `pessoa${++seq}@example.com`;
  const res = await agent.post('/api/auth/register').send({ name: 'Pessoa', email, password: 'senha-forte-123' });
  expect(res.status).toBe(201);
  return { agent, email };
}

describe('autenticação e sessões', () => {
  it('bloqueia muitas tentativas erradas na mesma conta, mesmo vindas de IPs diferentes', async () => {
    const { email } = await signUp();
    for (let i = 0; i < 5; i++) {
      const r = await request(app).post('/api/auth/login').set('X-Forwarded-For', `203.0.113.${i}`).send({ email, password: 'errada-errada' });
      expect(r.status).toBe(401);
    }
    const blocked = await request(app).post('/api/auth/login').set('X-Forwarded-For', '198.51.100.7').send({ email, password: 'senha-forte-123' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('rate_limited');
  });

  it('login certo não consome o limite da conta', async () => {
    const { email } = await signUp();
    for (let i = 0; i < 8; i++) {
      expect((await request(app).post('/api/auth/login').send({ email, password: 'senha-forte-123' })).status).toBe(200);
    }
  });

  it('recusa cadastro com o campo-armadilha preenchido (robôs)', async () => {
    const r = await request(app).post('/api/auth/register').send({ name: 'Bot', email: 'bot@example.com', password: 'senha-forte-123', website: 'http://spam.example' });
    expect(r.status).toBe(400);
    expect((await request(app).post('/api/auth/login').send({ email: 'bot@example.com', password: 'senha-forte-123' })).status).toBe(401);
  });

  it('"sair de todos os dispositivos" derruba todas as sessões', async () => {
    const { agent, email } = await signUp();
    const other = request.agent(app);
    await other.post('/api/auth/login').send({ email, password: 'senha-forte-123' });
    expect((await other.get('/api/auth/me')).status).toBe(200);
    expect((await agent.post('/api/auth/logout-all')).status).toBe(204);
    expect((await other.get('/api/auth/me')).status).toBe(401);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  it('usa o prefixo __Host- e Secure no cookie quando roda em HTTPS', async () => {
    const secureApp = createApp(db, loadConfig(testEnv({ COOKIE_SECURE: 'true' })), { fetch: market.fetcher });
    const r = await request(secureApp).post('/api/auth/register').send({ name: 'Ana', email: `seg${++seq}@example.com`, password: 'senha-forte-123' });
    const cookie = r.headers['set-cookie']![0]!;
    expect(cookie).toMatch(/^__Host-capitalflow_session=/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).not.toMatch(/Domain=/i);
  });

  it('ignora cookies de sessão inventados', async () => {
    const r = await request(app).get('/api/auth/me').set('Cookie', 'capitalflow_session=inventado');
    expect(r.status).toBe(401);
  });
});

describe('senhas', () => {
  it('usa scrypt com o custo mínimo da OWASP e detecta hashes antigos', async () => {
    const hash = await hashPassword('uma senha qualquer');
    expect(hash.startsWith('scrypt$131072$8$1$')).toBe(true);
    expect(await verifyPassword('uma senha qualquer', hash)).toBe(true);
    expect(await verifyPassword('outra', hash)).toBe(false);
    expect(needsRehash(hash)).toBe(false);
    expect(needsRehash('scrypt$32768$8$1$c2FsdA==$aGFzaA==')).toBe(true);
  });

  it('recusa hashes adulterados com custo absurdo', async () => {
    expect(await verifyPassword('x', 'scrypt$1099511627776$8$1$c2FsdA==$aGFzaA==')).toBe(false);
  });
});

describe('rate limit compartilhado no banco', () => {
  it('soma tentativas de "servidores" diferentes e não guarda a chave em texto', async () => {
    const a = new PgStore(db, 'teste');
    const b = new PgStore(db, 'teste');
    a.init({ windowMs: 60_000 } as never);
    b.init({ windowMs: 60_000 } as never);
    await a.increment('203.0.113.9');
    const r = await b.increment('203.0.113.9');
    expect(r.totalHits).toBe(2);
    const stored = await db.query<{ key: string }>('SELECT key FROM rate_limits');
    expect(stored.every((s) => /^[0-9a-f]{64}$/.test(s.key))).toBe(true);
  });
});

describe('cabeçalhos', () => {
  it('não deixa respostas da API em cache e desliga recursos do navegador', async () => {
    const r = await request(app).get('/api/health');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['permissions-policy']).toMatch(/camera=\(\)/);
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['content-security-policy']).toMatch(/frame-ancestors 'none'/);
    expect(r.headers['x-powered-by']).toBeUndefined();
  });
});

describe('autenticação básica', () => {
  it('cadastra, mantém a sessão por cookie httpOnly e faz logout', async () => {
    const agent = request.agent(app);
    const reg = await agent.post('/api/auth/register').send({ name: 'Ana', email: 'ANA.CASE@example.com', password: 'senha-forte-123' });
    expect(reg.status).toBe(201);
    expect(reg.body.user.email).toBe('ana.case@example.com');
    const cookie = reg.headers['set-cookie']![0]!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect((await agent.get('/api/auth/me')).body.user.name).toBe('Ana');
    expect((await agent.post('/api/auth/logout')).status).toBe(204);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  it('valida o cadastro e não aceita e-mail repetido', async () => {
    const bad = await request(app).post('/api/auth/register').send({ name: 'A', email: 'x', password: '123' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.issues.map((i: { path: string }) => i.path).sort()).toEqual(['email', 'name', 'password']);
    await request(app).post('/api/auth/register').send({ name: 'Bia', email: 'bia@example.com', password: 'senha-forte-123' });
    const dup = await request(app).post('/api/auth/register').send({ name: 'Bia', email: 'Bia@Example.com', password: 'senha-forte-123' });
    expect(dup.status).toBe(409);
  });

  it('senha errada e e-mail inexistente dão a mesma resposta', async () => {
    const { email } = await signUp();
    const wrong = await request(app).post('/api/auth/login').send({ email, password: 'errada-errada' });
    const missing = await request(app).post('/api/auth/login').send({ email: 'ninguem@example.com', password: 'errada-errada' });
    expect(wrong.status).toBe(401);
    expect(wrong.body).toEqual(missing.body);
  });
});

describe('CSRF', () => {
  it('bloqueia escrita vinda de outro site e aceita o próprio site', async () => {
    const { agent } = await signUp();
    const evil = await agent.post('/api/portfolio/orders').set('Origin', 'https://site-malicioso.example').send({ side: 'buy', symbol: 'PETR4', quantity: 1 });
    expect(evil.status).toBe(403);
    const ok = await agent.post('/api/portfolio/orders').set('Origin', 'http://localhost:5173').send({ side: 'buy', symbol: 'PETR4', quantity: 1 });
    expect(ok.status).toBe(201);
  });
});

describe('dados externos', () => {
  it('não repassa o corpo cru das respostas de terceiros', async () => {
    const { agent } = await signUp();
    const r = await agent.get('/api/market/quote/WEGE3');
    expect(r.status).toBe(422);
    expect(JSON.stringify(r.body)).not.toContain('MISSING_TOKEN');
    expect(Object.keys(r.body.error).sort()).toEqual(['code', 'message']);
  });

  it('só chama os hosts configurados, nunca um endereço vindo do usuário', async () => {
    const { agent } = await signUp();
    market.state.calls.length = 0;
    await agent.get('/api/market/quote/' + encodeURIComponent('http://169.254.169.254/latest'));
    await agent.get('/api/market/search').query({ q: 'http://evil.example' });
    await agent.get('/api/market/quote/VALE3');
    expect(market.state.calls.every((c) => ['bcb.test', 'brapi.test'].includes(c.url.hostname))).toBe(true);
  });

  it('JSON malformado e rotas desconhecidas não viram erro 500', async () => {
    const bad = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email":');
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('invalid_json');
    expect((await request(app).get('/api/nada')).status).toBe(404);
  });
});
