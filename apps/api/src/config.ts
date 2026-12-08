import { z } from 'zod';

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3333),
  // Postgres (Neon na Vercel). Sem ela, o app usa o PGlite gravando em DATABASE_PATH.
  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, 'precisa começar com postgres://')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  DATABASE_PATH: z.string().min(1).default('./data/pg'),
  // Definida automaticamente pela Vercel; lá o banco local não persiste, então DATABASE_URL é obrigatória.
  VERCEL: z.string().optional(),
  // Origens aceitas em requisições que alteram dados (proteção contra CSRF).
  APP_ORIGINS: z
    .string()
    .default('http://localhost:5173,http://localhost:3333')
    .transform((s) => s.split(',').map((o) => o.trim()).filter(Boolean)),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  SESSION_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  // Fontes de dados. As URLs só mudam nos testes; a chave da brapi é opcional.
  BCB_BASE_URL: z.url().default('https://api.bcb.gov.br'),
  BRAPI_BASE_URL: z.url().default('https://brapi.dev'),
  BRAPI_API_KEY: optionalString,
  QUOTE_TTL_MINUTES: z.coerce.number().min(1).max(24 * 60).default(15),
  // Teto de chamadas à brapi por dia, somando todas as contas (protege a cota do plano contratado).
  BRAPI_DAILY_LIMIT: z.coerce.number().int().min(1).max(1_000_000).default(300),
  INDICATORS_TTL_MINUTES: z.coerce.number().min(5).max(7 * 24 * 60).default(360),
  STARTING_CASH: z.coerce.number().int().min(1_000).max(100_000_000).default(100_000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // Pasta com o build do front-end; quando existe, a API também serve o site.
  WEB_DIST: z.string().optional(),
});

export type Config = z.infer<typeof schema> & { cookieSecure: boolean };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    // Só o nome da variável e o problema: nunca o valor (pode ser uma senha ou chave).
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuração inválida: ${issues}`);
  }
  const c = parsed.data;
  if (c.VERCEL && !c.DATABASE_URL) throw new Error('Configuração inválida: DATABASE_URL é obrigatória na Vercel.');
  return {
    ...c,
    // Na Vercel tudo é HTTPS: cookies Secure, HSTS e upgrade-insecure-requests ficam ligados.
    cookieSecure: c.COOKIE_SECURE ?? (c.NODE_ENV === 'production' || !!c.VERCEL),
  };
}
