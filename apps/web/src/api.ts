import type {
  Cached, CompoundResult, FixedIncomeResult, HistoryPoint, Indicators, MarketStatus, OrderResult, Portfolio, Quote, SearchResult, Trade, User,
} from './types';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly issues: { path: string; message: string }[];
  constructor(status: number, code: string, message: string, issues: { path: string; message: string }[] = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.issues = issues;
  }
}

/** Avisado quando a sessão expira, para o app voltar à tela de login. */
let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => (onUnauthorized = fn);

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, credentials: 'same-origin', headers: {} };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
    (init.headers as Record<string, string>)['Content-Type'] = 'application/json';
  }
  let res: Response;
  try {
    res = await fetch(`/api${path}`, init);
  } catch {
    throw new ApiError(0, 'network', 'Sem conexão com o servidor. Verifique sua internet.');
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/')) onUnauthorized();
    const e = data.error ?? {};
    const fallback =
      res.status === 429 ? 'Muitas requisições seguidas. Aguarde um pouco.'
      : res.status >= 500 ? 'O servidor não respondeu como esperado. Tente de novo em instantes.'
      : `Erro ${res.status}`;
    throw new ApiError(res.status, e.code ?? 'error', e.message ?? fallback, e.issues);
  }
  return data as T;
}

const enc = encodeURIComponent;

export const api = {
  me: () => request<{ user: User }>('GET', '/auth/me'),
  login: (email: string, password: string) => request<{ user: User }>('POST', '/auth/login', { email, password }),
  register: (name: string, email: string, password: string, website = '') =>
    request<{ user: User }>('POST', '/auth/register', { name, email, password, website }),
  logout: () => request<void>('POST', '/auth/logout'),
  logoutAll: () => request<void>('POST', '/auth/logout-all'),

  indicators: () => request<Cached<Indicators>>('GET', '/market/indicators'),
  status: () => request<MarketStatus>('GET', '/market/status'),
  search: (q: string) => request<Cached<SearchResult[]>>('GET', `/market/search?q=${enc(q)}`),
  quote: (symbol: string) => request<Cached<Quote>>('GET', `/market/quote/${enc(symbol)}`),
  history: (symbol: string) => request<Cached<HistoryPoint[]>>('GET', `/market/history/${enc(symbol)}`),

  compound: (input: { initial: number; monthly: number; annualRate: number; months: number; inflation?: number }) =>
    request<CompoundResult>('POST', '/simulate/compound', input),
  fixedIncome: (input: { amount: number; months: number; cdbPercent: number; lciPercent: number }) =>
    request<FixedIncomeResult>('POST', '/simulate/fixed-income', input),

  portfolio: () => request<Portfolio>('GET', '/portfolio'),
  trades: (before?: string) => request<Trade[]>('GET', `/portfolio/trades?limit=20${before ? `&before=${enc(before)}` : ''}`),
  order: (side: 'buy' | 'sell', symbol: string, quantity: number) => request<OrderResult>('POST', '/portfolio/orders', { side, symbol, quantity }),
  reset: () => request<void>('POST', '/portfolio/reset', { confirm: 'ZERAR' }),
};
