import type { CartAdapter } from './types';
import { MockCartAdapter } from './mockCartAdapter';
import { ShopifyAjaxCartAdapter } from './shopifyAjaxCartAdapter';

let adapter: CartAdapter | null = null;

/** Adapter selection is configuration, not code: VITE_CART_ADAPTER=mock | shopify-ajax */
export function getCartAdapter(): CartAdapter {
  if (!adapter) {
    const mode = (import.meta.env.VITE_CART_ADAPTER as string | undefined) ?? 'mock';
    adapter = mode === 'shopify-ajax' ? new ShopifyAjaxCartAdapter() : new MockCartAdapter();
  }
  return adapter;
}

export type { Cart, CartAdapter, CartLine, CartLineInput } from './types';
