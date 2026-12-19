import type { Cart, CartAdapter, CartLine, CartLineInput } from './types';

const KEY = 'canopy-configurator:mock-cart';

/**
 * MOCK cart – persists to localStorage and mimics Shopify's AJAX cart semantics
 * (identical variant + identical properties ⇒ quantities merge into one line).
 * It is NOT connected to any Shopify store.
 */
export class MockCartAdapter implements CartAdapter {
  readonly name = 'Mock cart (localStorage)';
  readonly isMock = true;

  private read(): CartLine[] {
    try {
      return JSON.parse(localStorage.getItem(KEY) || '[]') as CartLine[];
    } catch {
      return [];
    }
  }

  private write(lines: CartLine[]): Cart {
    try {
      localStorage.setItem(KEY, JSON.stringify(lines));
    } catch {
      // Drop thumbnails and retry if storage is full.
      localStorage.setItem(KEY, JSON.stringify(lines.map(({ thumbnail: _t, ...l }) => l)));
    }
    return this.toCart(lines);
  }

  private toCart(lines: CartLine[]): Cart {
    return {
      id: 'mock-cart',
      lines,
      itemCount: lines.reduce((n, l) => n + l.quantity, 0),
      estimatedTotal: Math.round(lines.reduce((s, l) => s + l.quotedUnitPrice * l.quantity, 0) * 100) / 100,
      currency: lines[0]?.currency ?? 'USD',
    };
  }

  async getCart(): Promise<Cart> {
    return this.toCart(this.read());
  }

  async addLine(input: CartLineInput): Promise<Cart> {
    await new Promise((r) => setTimeout(r, 300)); // simulate network latency
    const lines = this.read();
    // A Shopify cart has exactly one currency, so the mock refuses to mix them.
    const existing = lines[0]?.currency;
    if (existing && existing !== input.currency) {
      throw new Error(`Your cart is priced in ${existing}. Switch the currency back to ${existing} or empty the cart before adding a ${input.currency} item.`);
    }
    const same = lines.find((l) => l.merchandiseId === input.merchandiseId && JSON.stringify(l.properties) === JSON.stringify(input.properties));
    if (same) {
      same.quantity += input.quantity;
      same.quotedUnitPrice = input.quotedUnitPrice;
    } else lines.push({ ...input, lineId: `line_${Date.now().toString(36)}`, addedAt: new Date().toISOString() });
    return this.write(lines);
  }

  async removeLine(lineId: string): Promise<Cart> {
    return this.write(this.read().filter((l) => l.lineId !== lineId));
  }

  async clear(): Promise<Cart> {
    return this.write([]);
  }
}
