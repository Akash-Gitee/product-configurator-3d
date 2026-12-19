/**
 * Commerce-agnostic cart contract. UI code only talks to CartAdapter; the concrete adapter
 * (mock or Shopify) is chosen in services/cart/index.ts.
 */

export interface CartLineInput {
  /** Shopify ProductVariant GID (merchandise id in Storefront API terms). */
  merchandiseId: string;
  productId: string;
  quantity: number;
  /** Shopify line-item properties. Keys starting with "_" are hidden from the customer at checkout. */
  properties: Record<string, string>;
  title: string;
  variantTitle: string;
  /** Price quoted by the pricing service – informational only, never authoritative at checkout. */
  quotedUnitPrice: number;
  currency: string;
  thumbnail?: string;
}

export interface CartLine extends CartLineInput {
  lineId: string;
  addedAt: string;
}

export interface Cart {
  id: string;
  lines: CartLine[];
  itemCount: number;
  estimatedTotal: number;
  currency: string;
}

export interface CartAdapter {
  readonly name: string;
  readonly isMock: boolean;
  getCart(): Promise<Cart>;
  addLine(input: CartLineInput): Promise<Cart>;
  removeLine(lineId: string): Promise<Cart>;
  clear(): Promise<Cart>;
}
