import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const notFound = (what = 'Recurso') => new HttpError(404, 'not_found', `${what} não encontrado.`);

export const notFoundHandler: RequestHandler = (_req, _res, next) => next(new HttpError(404, 'not_found', 'Rota não encontrada.'));

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: { code: 'validation_error', message: 'Dados inválidos.', issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) },
    });
    return;
  }
  if (err instanceof HttpError) {
    // Falhas de serviços externos ficam no log com o detalhe técnico, para investigar depois.
    if (err.status >= 500) req.log?.warn({ code: err.code, detail: (err as { detail?: string }).detail }, err.message);
    res.status(err.status).json({ error: { code: err.code, message: err.message } });
    return;
  }
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'invalid_json', message: 'JSON malformado.' } });
    return;
  }
  req.log?.error({ err }, 'erro não tratado');
  res.status(500).json({ error: { code: 'internal_error', message: 'Erro interno. Tente novamente.' } });
};
