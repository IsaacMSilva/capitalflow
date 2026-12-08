import { z } from 'zod';
import { getJson, UpstreamError, type Fetcher } from './http.ts';

/**
 * Séries do SGS (Sistema Gerenciador de Séries Temporais) do Banco Central.
 * API pública, sem chave: https://dadosabertos.bcb.gov.br
 */
export const SERIES = {
  selic: 432, //       Meta Selic definida pelo Copom, % ao ano
  cdi: 4389, //        CDI anualizado (base 252 dias úteis), % ao ano
  ipca12m: 13522, //   IPCA acumulado em 12 meses, %
  ipcaMonthly: 433, // IPCA do mês, %
  poupanca: 195, //    Rendimento da poupança no período de um mês (depósitos a partir de 04/05/2012), %
} as const;

const sgsRow = z.object({
  data: z.string().regex(/^\d{2}\/\d{2}\/\d{4}$/),
  valor: z.string().regex(/^-?\d+(\.\d+)?$/),
});

export interface Point {
  date: string; // AAAA-MM-DD
  value: number;
}

export interface Indicators {
  selic: Point;
  cdi: Point;
  ipca12m: Point;
  poupancaMonthly: Point;
  ipcaMonthly: Point[]; // últimos 12 meses, do mais antigo ao mais recente
}

const toIso = (br: string) => {
  const [d, m, y] = br.split('/');
  return `${y}-${m}-${d}`;
};

const brDate = (d: Date) =>
  `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;

/**
 * Últimos `n` valores de uma série. Consulta por período (dataInicial/dataFinal) em vez de
 * /ultimos/N: em 12/2026 o endereço /ultimos às vezes respondia "304" sem corpo ou dados velhos,
 * enquanto a consulta por período vinha sempre completa. O resultado é ordenado pela data.
 */
async function lastValues(fetcher: Fetcher, base: string, code: number, n: number, windowDays: number, now = new Date()): Promise<Point[]> {
  const url = new URL(`/dados/serie/bcdata.sgs.${code}/dados`, base);
  url.searchParams.set('formato', 'json');
  url.searchParams.set('dataInicial', brDate(new Date(now.getTime() - windowDays * 86_400_000)));
  url.searchParams.set('dataFinal', brDate(now));
  const { status, body } = await getJson(fetcher, url, 'O Banco Central');
  const parsed = z.array(sgsRow).min(1).safeParse(body);
  if (status !== 200 || !parsed.success) {
    throw new UpstreamError('O Banco Central não devolveu os indicadores. Tente de novo em instantes.', `SGS ${code}: HTTP ${status}`);
  }
  return parsed.data
    .map((r) => ({ date: toIso(r.data), value: Number(r.valor) }))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-n);
}

export async function loadIndicators(fetcher: Fetcher, base: string): Promise<Indicators> {
  const [selic, cdi, ipca12m, poupanca, ipcaMonthly] = await Promise.all([
    // Séries diárias: 45 dias bastam para pegar o último dia útil. Mensais: 15 meses (o IPCA sai com atraso).
    lastValues(fetcher, base, SERIES.selic, 1, 45),
    lastValues(fetcher, base, SERIES.cdi, 1, 45),
    lastValues(fetcher, base, SERIES.ipca12m, 1, 460),
    lastValues(fetcher, base, SERIES.poupanca, 1, 45),
    lastValues(fetcher, base, SERIES.ipcaMonthly, 12, 460),
  ]);
  return {
    selic: selic.at(-1)!,
    cdi: cdi.at(-1)!,
    ipca12m: ipca12m.at(-1)!,
    poupancaMonthly: poupanca.at(-1)!,
    ipcaMonthly,
  };
}
