export interface User {
  id: number;
  email: string;
  name: string;
}

export interface Cached<T> {
  data: T;
  fetchedAt: string;
  stale: boolean;
}

export interface Point {
  date: string;
  value: number;
}

export interface Indicators {
  selic: Point;
  cdi: Point;
  ipca12m: Point;
  poupancaMonthly: Point;
  ipcaMonthly: Point[];
}

export interface MarketStatus {
  brapiKey: boolean;
  freeTickers: string[];
  quoteTtlMinutes: number;
}

export interface Quote {
  symbol: string;
  name: string;
  currency: string;
  price: number;
  change: number;
  changePercent: number;
  previousClose: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  marketTime: string;
}

export interface HistoryPoint {
  date: string;
  close: number;
}

export interface SearchResult {
  symbol: string;
  name: string;
  type: string;
  sector: string | null;
}

export interface Position {
  symbol: string;
  name: string;
  quantity: number;
  averagePrice: number;
  cost: number;
  price: number | null;
  changePercent: number | null;
  value: number;
  profit: number | null;
  profitPercent: number | null;
  stale: boolean;
  quoteError: string | null;
  weight: number;
}

export interface Portfolio {
  cash: number;
  initial: number;
  invested: number;
  total: number;
  profit: number;
  profitPercent: number;
  realized: number;
  since: string;
  positions: Position[];
}

export interface Trade {
  id: string;
  symbol: string;
  name: string;
  side: 'buy' | 'sell';
  quantity: number;
  price: number;
  total: number;
  realized: number | null;
  quoteTime: string | null;
  createdAt: string;
}

export interface OrderResult {
  id: string;
  symbol: string;
  side: 'buy' | 'sell';
  quantity: number;
  price: number;
  total: number;
  realized: number | null;
  cash: number;
  quoteTime: string;
}

export interface CompoundResult {
  points: { month: number; invested: number; balance: number; real: number | null }[];
  invested: number;
  final: number;
  interest: number;
  finalReal: number | null;
  monthlyRate: number;
}

export interface FixedIncomeOption {
  id: 'cdb' | 'lci' | 'tesouro-selic' | 'poupanca';
  label: string;
  annualRate: number;
  gross: number;
  tax: number;
  taxRate: number;
  net: number;
  profit: number;
  netReturn: number;
  realReturn: number;
}

export interface FixedIncomeResult {
  days: number;
  taxRate: number;
  options: FixedIncomeOption[];
  breakEvenCdb: number;
  rates: { selic: number; cdi: number; poupancaMonthly: number; ipca12m: number };
  ratesFetchedAt: string;
  stale: boolean;
}
