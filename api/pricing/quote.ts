import { handleQuoteHttp } from '../../src/services/pricing/engine';

/**
 * Vercel serverless function (Web-standard Request/Response signature).
 * Serves the same mock pricing engine as the local Vite middleware.
 */
export async function POST(request: Request): Promise<Response> {
  const body = await request.json().catch(() => null);
  const { status, json } = handleQuoteHttp('POST', body);
  return Response.json(json, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function GET(): Response {
  const { status, json } = handleQuoteHttp('GET', null);
  return Response.json(json, { status });
}
