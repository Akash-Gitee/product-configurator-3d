/**
 * iframe embedding support. The configurator can be embedded on any page; it posts events to
 * the parent window ONLY for origins listed in VITE_EMBED_PARENT_ORIGINS (never to "*"), so
 * configuration data is not leaked to arbitrary embedders.
 */

export const isEmbedded = (() => {
  try {
    return window.self !== window.top || new URLSearchParams(location.search).has('embed');
  } catch {
    return true; // cross-origin access to window.top throws → we are framed
  }
})();

const allowedOrigins = ((import.meta.env.VITE_EMBED_PARENT_ORIGINS as string | undefined) ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

function parentOrigin(): string | null {
  try {
    const ref = document.referrer ? new URL(document.referrer).origin : null;
    if (ref && allowedOrigins.includes(ref)) return ref;
  } catch {
    /* ignore */
  }
  return null;
}

export type EmbedEvent =
  | { type: 'canopy:ready' }
  | { type: 'canopy:cart:add'; configRef: string; variantId: string; quantity: number; quotedTotal: number; currency: string }
  | { type: 'canopy:price'; total: number; currency: string };

export function postToParent(event: EmbedEvent) {
  if (!isEmbedded || window.parent === window) return;
  const origin = parentOrigin();
  if (origin) window.parent.postMessage(event, origin);
}
