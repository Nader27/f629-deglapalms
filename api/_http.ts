import type { ApiResult } from '../src/server/api-handlers';

/** Minimal shape of the Vercel Node request/response used by the functions in /api. */
export interface VercelReq {
  method?: string;
  body?: unknown;
  query: Record<string, string | string[] | undefined>;
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}

export interface VercelRes {
  status(code: number): VercelRes;
  json(body: unknown): void;
  setHeader(name: string, value: string): void;
}

export function param(req: VercelReq, name: string): string {
  const v = req.query[name];
  return Array.isArray(v) ? v[0] ?? '' : v ?? '';
}

export function header(req: VercelReq, name: string): string | undefined {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
}

export function clientIp(req: VercelReq): string {
  return header(req, 'x-forwarded-for')?.split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';
}

/** Rejects other HTTP methods with 405 and sends the handler result as JSON. */
export async function respond(req: VercelReq, res: VercelRes, method: 'GET' | 'POST', run: () => Promise<ApiResult>): Promise<void> {
  if (req.method !== method) {
    res.setHeader('Allow', method);
    res.status(405).json({ success: false, error: 'Method not allowed' });
    return;
  }
  const result = await run();
  res.status(result.status).json(result.body);
}
