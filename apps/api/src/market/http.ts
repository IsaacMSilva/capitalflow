import { HttpError } from '../errors.ts';

export type Fetcher = typeof fetch;

/** A fonte externa (Banco Central ou brapi) não respondeu direito. O cache pode cobrir com o último valor bom. */
export class UpstreamError extends HttpError {
  /** Detalhe técnico só para o log do servidor (nunca vai na resposta). */
  readonly detail?: string;
  constructor(message: string, detail?: string) {
    super(503, 'upstream_unavailable', message);
    this.detail = detail;
  }
}

const MAX_BYTES = 2_000_000;

/**
 * GET com tempo limite e teto de tamanho. Devolve o status e o JSON (ou null se não for JSON).
 * As URLs são montadas pelo próprio servidor a partir de bases fixas na configuração:
 * nada do que o usuário digita vira host ou caminho livre (sem SSRF).
 */
export async function getJson(
  fetcher: Fetcher,
  url: URL,
  source: string,
  headers: Record<string, string> = {},
  timeoutMs = 8_000,
): Promise<{ status: number; body: unknown }> {
  let res: Response;
  try {
    res = await fetcher(url, {
      headers: { accept: 'application/json', 'user-agent': 'capitalflow/1.0', ...headers },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    });
  } catch (err) {
    if (err instanceof UpstreamError) throw err;
    throw new UpstreamError(`${source} não respondeu. Tente de novo em instantes.`, `${url.host}: ${(err as Error).name}`);
  }
  if (Number(res.headers.get('content-length') ?? 0) > MAX_BYTES) {
    await res.body?.cancel();
    throw new UpstreamError(`${source} enviou uma resposta grande demais.`, `${url.host}: content-length`);
  }
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new UpstreamError(`${source} enviou uma resposta grande demais.`);
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  return { status: res.status, body };
}
