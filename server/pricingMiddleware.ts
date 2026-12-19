import type { Connect, Plugin } from 'vite';
import { handleQuoteHttp } from '../src/services/pricing/engine.ts';

/**
 * Serves the mock pricing API (POST /api/pricing/quote) from the Vite dev and preview servers,
 * so the browser talks to it over real HTTP exactly as it would to a production backend.
 * On Vercel the same engine is served by api/pricing/quote.ts.
 */
function middleware(): Connect.NextHandleFunction {
  return (req, res, next) => {
    if (!req.url?.startsWith('/api/pricing/quote')) return next();
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 100_000) req.destroy();
    });
    req.on('end', () => {
      let body: unknown = null;
      try {
        body = raw ? JSON.parse(raw) : null;
      } catch {
        body = null;
      }
      // Small artificial latency so loading states are visible and realistic.
      setTimeout(() => {
        const { status, json } = handleQuoteHttp(req.method ?? 'GET', body);
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(json));
      }, 150);
    });
  };
}

export function mockPricingApi(): Plugin {
  return {
    name: 'mock-pricing-api',
    configureServer(server) {
      server.middlewares.use(middleware());
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware());
    },
  };
}
