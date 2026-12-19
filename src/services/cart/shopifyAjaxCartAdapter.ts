import type { Cart, CartAdapter, CartLineInput } from './types';
import { numericIdFromGid } from '../../config/products/canopy10x10';

interface AjaxCartItem {
  key: string;
  variant_id: number;
  product_id: number;
  quantity: number;
  title: string;
  variant_title: string | null;
  final_price: number; // cents
  properties: Record<string, string> | null;
  image: string | null;
}

/**
 * Shopify Online Store AJAX Cart API adapter (POST /cart/add.js, GET /cart.js, POST /cart/change.js).
 * Works only when the configurator is served from the store's own domain (theme app extension /
 * app proxy / same-origin page). NOTE: the price is whatever Shopify has for the variant –
 * the browser cannot and must not set prices. See README → "Shopify integration".
 * The cart's currency is the store's presentment currency (Shopify Markets), not the currency
 * chosen in the configurator's switcher; the quoted currency is kept as `_quote_currency`.
 * Untested against a live store (no store credentials were available during development).
 */
export class ShopifyAjaxCartAdapter implements CartAdapter {
  readonly name = 'Shopify AJAX cart';
  readonly isMock = false;
  constructor(private root = '/') {}

  private async call<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.root}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(init?.headers ?? {}) },
      credentials: 'same-origin',
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { description?: string } | null;
      throw new Error(body?.description ?? `Shopify cart error ${res.status}`);
    }
    return res.json() as Promise<T>;
  }

  private map(c: { token: string; items: AjaxCartItem[]; item_count: number; total_price: number; currency: string }): Cart {
    return {
      id: c.token,
      itemCount: c.item_count,
      estimatedTotal: c.total_price / 100,
      currency: c.currency,
      lines: c.items.map((i) => ({
        lineId: i.key,
        merchandiseId: `gid://shopify/ProductVariant/${i.variant_id}`,
        productId: `gid://shopify/Product/${i.product_id}`,
        quantity: i.quantity,
        properties: i.properties ?? {},
        title: i.title,
        variantTitle: i.variant_title ?? '',
        quotedUnitPrice: i.final_price / 100,
        currency: c.currency,
        thumbnail: i.image ?? undefined,
        addedAt: '',
      })),
    };
  }

  async getCart(): Promise<Cart> {
    return this.map(await this.call('cart.js'));
  }

  async addLine(input: CartLineInput): Promise<Cart> {
    await this.call('cart/add.js', {
      method: 'POST',
      body: JSON.stringify({ items: [{ id: numericIdFromGid(input.merchandiseId), quantity: input.quantity, properties: input.properties }] }),
    });
    return this.getCart();
  }

  async removeLine(lineId: string): Promise<Cart> {
    return this.map(await this.call('cart/change.js', { method: 'POST', body: JSON.stringify({ id: lineId, quantity: 0 }) }));
  }

  async clear(): Promise<Cart> {
    return this.map(await this.call('cart/clear.js', { method: 'POST' }));
  }
}
