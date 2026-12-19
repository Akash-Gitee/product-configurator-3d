import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useConfigurator } from '../state/ConfiguratorContext';
import { activeSections } from '../state/configFactory';
import { buildQuoteRequest, PricingError, requestQuote } from '../services/pricing/client';
import { handleQuoteHttp } from '../services/pricing/engine';
import type { PricingQuoteResponse } from '../services/pricing/types';

export interface QuoteState {
  quote: PricingQuoteResponse | null;
  loading: boolean;
  error: string | null;
  localFallback: boolean;
  retry: () => void;
}

/**
 * Re-quotes (debounced) whenever a pricing-relevant part of the configuration changes.
 * Pricing never happens in components – they only display the service response.
 */
export function usePriceQuote(): QuoteState {
  const { product, config, dispatch, currency } = useConfigurator();
  const [quote, setQuote] = useState<PricingQuoteResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [localFallback, setLocalFallback] = useState(false);
  const [nonce, setNonce] = useState(0);

  const defaults = useMemo(() => Object.fromEntries(product.sections.map((s) => [s.id, s.defaultBackground])), [product]);
  const request = useMemo(
    () => buildQuoteRequest(config, activeSections(product, config).map((s) => s.id), defaults, currency),
    [config, product, defaults, currency],
  );
  // Only the request content matters – dragging an object around does not trigger a re-quote.
  const key = JSON.stringify(request);
  const requestRef = useRef(request);
  requestRef.current = request;

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    const t = window.setTimeout(() => {
      requestQuote(requestRef.current, ctrl.signal)
        .then((q) => {
          setQuote({ ...q, source: 'api' });
          setLocalFallback(false);
          setError(null);
          dispatch({
            type: 'SET_PRICING',
            pricing: { quoteId: q.quoteId, currency: q.currency, unitPrice: q.unitPrice, total: q.total, quantity: q.quantity, calculatedAt: q.calculatedAt, isMock: q.isMock },
          });
        })
        .catch((e: unknown) => {
          if ((e as Error).name === 'AbortError') return;
          const fallback = handleQuoteHttp('POST', requestRef.current);
          if (fallback.status === 200 && !('error' in fallback.json)) {
            const q = { ...fallback.json, source: 'local-fallback' as const };
            setQuote(q);
            setLocalFallback(true);
            setError(null);
            dispatch({
              type: 'SET_PRICING',
              pricing: { quoteId: q.quoteId, currency: q.currency, unitPrice: q.unitPrice, total: q.total, quantity: q.quantity, calculatedAt: q.calculatedAt, isMock: q.isMock },
            });
          } else {
            setError(e instanceof PricingError ? [e.message, ...e.details].join(' – ') : 'Could not calculate price.');
            dispatch({ type: 'SET_PRICING', pricing: null });
          }
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setLoading(false);
        });
    }, 250);
    return () => {
      window.clearTimeout(t);
      ctrl.abort();
    };
  }, [key, nonce, dispatch]);

  const retry = useCallback(() => setNonce((n) => n + 1), []);
  return { quote, loading, error, localFallback, retry };
}
