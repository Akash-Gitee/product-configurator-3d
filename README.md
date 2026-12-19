# 10×10 Custom Logo Canopy Tent – Interactive 3D Product Configurator

A browser-based configurator for a 10×10 printed canopy tent. Customers pick product options (size, side walls, half walls), design each printable panel of the tent in a 2D editor (background colour, text, logos/images), and see every change mapped live onto the matching surface of a Three.js model. The app prices the configuration through a separate pricing API, produces a PDF production summary, and adds the configured product to a Shopify-compatible cart (mock adapter).

> **Prototype notice.** Prices come from a **mock** pricing table and the cart is a **mock** Shopify cart adapter. The reference product page (mvpvisuals.com) returned HTTP 429 to every automated request during development. Option groups therefore follow the assessment brief, and no commercial prices were copied. See [Known limitations](#known-limitations).

---

## Contents
1. [Quick start](#quick-start)
2. [Tech stack](#tech-stack)
3. [Features](#features)
4. [Architecture](#architecture)
5. [Configuration data model](#configuration-data-model)
6. [Mesh mapping strategy (supplied GLB analysis)](#mesh-mapping-strategy)
7. [2D → 3D synchronisation](#2d--3d-synchronisation)
8. [Pricing API](#pricing-api) (including [currency: USD / INR](#currency-usd--inr))
9. [Shopify integration](#shopify-integration)
10. [PDF generation](#pdf-generation)
11. [iframe embedding](#iframe-embedding)
12. [Performance & resource management](#performance--resource-management)
13. [Testing](#testing)
14. [Deployment](#deployment)
15. [Known limitations](#known-limitations)

---

## Quick start

Requirements: Node 20+ (developed on Node 26) and npm.

```bash
npm install
npm run dev            # http://localhost:5173 (use --port to change)
```

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server **plus** the mock pricing API at `POST /api/pricing/quote` |
| `npm run build` | Type-check (`tsc -b`) and production build to `dist/` |
| `npm run preview` | Serves `dist/` (the pricing API middleware is also active) |
| `npm test` | Unit tests (Vitest): pricing engine, configuration model and serialisation, mesh classifier against the real GLBs |
| `npm run test:e2e` | Playwright end-to-end tests. Start `npm run dev -- --port 5288` first, or set `E2E_PORT` |

Environment variables (see `.env.example`):

| Variable | Default | Purpose |
|---|---|---|
| `VITE_CART_ADAPTER` | `mock` | `mock` (localStorage) or `shopify-ajax` (only on a Shopify storefront domain) |
| `VITE_PRICING_ENDPOINT` | `/api/pricing/quote` | Pricing service URL |
| `VITE_EMBED_PARENT_ORIGINS` | *(empty)* | Comma-separated origins allowed to receive `postMessage` events when embedded |

## Tech stack

React 18, TypeScript (strict), Three.js r187 (GLTFLoader, OrbitControls, RoomEnvironment), the HTML5 Canvas 2D API, plain CSS, and jsPDF (lazy-loaded). The build tool is Vite. Tests use Vitest and Playwright. There is no UI kit and no canvas-editor library: the 2D editor is written directly on the Canvas API.

## Features

- **3D preview.** It loads the supplied canopy GLB and supports orbit, zoom and pan, with damping. It renders on demand, resizes responsively, and shows a loading progress bar plus an error state with retry. A day/night preview toggle shows the LED frame. You can click a tent panel to edit it. The camera orbits to the selected section and the section pulses briefly so you can see which one you are editing. A model selector switches between the three supplied GLBs.
- **13 independently designed sections.** These are 4 roof panels and 4 valances, taken from the GLB, plus 3 side walls and 2 half walls, generated procedurally. Only sections enabled by the current options are shown.
- **2D design editor.** It works on a stable logical coordinate system, for example 1200×800 for a roof panel. Features:
  - background colour: a picker plus presets, with "apply to all roof panels/valances";
  - add, edit and style text: font, size, colour, bold, italic, alignment, outline;
  - image and logo upload: PNG/JPG/WEBP/SVG, validated, max 8 MB, resized to 2048 px, SVG rasterised;
  - select, drag, resize via corner handles, rotate via the rotation handle (Shift snaps to 15°);
  - keyboard nudge, Delete key, duplicate, layer order;
  - numeric X/Y/rotation/scale fields, opacity, centre and straighten;
  - layer list, reset section, copy a design to sibling panels, undo/redo (Ctrl+Z / Ctrl+Shift+Z);
  - a print-area guide: roof panels print a triangle, and the corners outside it are shaded.
- **Product options** match the brief: 3 sizes, 5 side-wall options and 3 half-wall options. Options update the configuration, the resolved variant id, the price, the visible 3D parts (frame ghosted for "Canopy only", LED strips for "Light up", walls and half walls, double-sided inner print) and the editable sections.
- **Pricing** comes from a separate HTTP service, debounced, with loading and error states, retry, an itemised breakdown and quantity discounts.
- **Cart.** The adapter pattern keeps Shopify-specific code out of the UI. The cart line carries the variant GID, quantity and line-item properties: the visible summary, plus hidden `_config_ref`, `_quote_id` and so on. A cart drawer shows them all.
- **PDF summary.** It contains four 3D views, the options, the price breakdown, a design preview and an element table per section (content, position, size, rotation, scale), plus the uploaded artwork list. A configuration reference is on every page.
- **Persistence.** The design autosaves to localStorage. You can save and load a `.json` design file, and start a new design (Undo reverts it).
- **Responsive layout:** desktop is three columns; tablet shows the viewer on top with two columns below; mobile has a sticky viewer and Options/Design tabs. It can also run embedded in an iframe.

## Architecture

```
src/
  types/configuration.ts          Serializable schema (no Three.js / DOM types)
  config/
    productTypes.ts               ProductDefinition contract (options, sections, model assets, variant resolver)
    products/canopy10x10.ts       The canopy product: options, 13 sections, mesh ids, option→scene rules
  state/
    configFactory.ts              Create configuration / active sections
    configReducer.ts              Immutable reducer + undo/redo history (transient gestures)
    serialization.ts              Serialize, validate + restore, asset pruning, configuration reference
    ConfiguratorContext.tsx       Single source of truth (React context), autosave, UI selection state
  editor/                         2D DESIGN EDITOR
    renderDesign.ts               THE design rasteriser (editor, 3D textures and PDF all use it)
    DesignCanvas.tsx              Pointer/keyboard interaction, handles, guides
    editorGeometry.ts             Screen↔logical mapping, hit-testing, handle maths
    objectFactory.ts              New text/image objects, text measurement
  three/                          3D RENDERING LAYER (framework-free classes)
    fabricClassifier.ts           Pure triangle classifier + per-section UV generation (unit tested)
    sceneManager.ts               Renderer, camera, lights, GLB load, mesh split, materials, picking, capture, disposal
    textureManager.ts             One canvas + one CanvasTexture per section, repaint-on-change
    proceduralParts.ts            Side walls / half walls / LED strips (not in GLB)
  services/
    pricing/  types.ts (API contract) · engine.ts (pure engine + mock price table) · client.ts (HTTP)
    cart/     types.ts (CartAdapter) · mockCartAdapter.ts · shopifyAjaxCartAdapter.ts · lineItem.ts · index.ts
    pdf/      generatePdf.ts
    assets/   imageUpload.ts (validation/normalisation) · imageCache.ts (decoded image cache)
    embed.ts  iframe detection + origin-restricted postMessage
  components/                     React UI (Viewer3D, OptionsPanel, SectionList, EditorPanel, ObjectProperties,
                                  LayerList, SummaryBar, CartDrawer)
  hooks/                          usePriceQuote, useAssetVersion
server/pricingMiddleware.ts       Serves the pricing API from the Vite dev/preview servers
api/pricing/quote.ts              The same API as a Vercel serverless function
```

Layering rules:
- The **configuration** is plain JSON and the single source of truth. It never holds Three.js objects.
- React components dispatch actions. They do not compute prices or touch WebGL directly.
- `SceneManager` and `SectionTextureManager` are framework-free classes. `Viewer3D` is a thin adapter that pushes configuration changes into them.
- Product-specific rules (which options show which walls) live in the product definition, not in the scene code.

## Configuration data model

```ts
interface ProductConfiguration {
  schemaVersion: 1;
  configId: string;                         // "CFG-20261219-AB12CD"
  productId: string;                        // "gid://shopify/Product/…"
  productName: string;
  variant: string;                          // resolved Shopify-style variant GID
  quantity: number;
  selectedOptions: Record<string, string>;  // { size, sideWalls, halfWalls }
  sections: Record<SectionId, SectionConfiguration>;
  assets: Record<string, AssetRecord>;      // uploaded images (data URLs in this prototype)
  pricing: PricingSnapshot | null;          // last quote from the pricing service
  metadata: { createdAt; updatedAt; modelAssetId; source };
}

interface SectionConfiguration {
  sectionId: string;            // stable: "roof-front", "valance-left", "wall-back", "halfwall-1", …
  meshIds: string[];            // logical mesh ids, e.g. ["fabric:roof:front"]
  backgroundColor: string;      // #rrggbb
  designWidth: number;          // logical design space, e.g. 1200
  designHeight: number;         // e.g. 800
  objects: DesignObject[];
}

type DesignObject = TextDesignObject | ImageDesignObject;   // discriminated on `type`
// shared: id, positionX, positionY (centre, logical units), width, height (unscaled box),
//         rotation (deg), scale, zIndex, opacity
// text:   content, fontFamily, fontSize, fontWeight, fontStyle, color, textAlign, strokeColor, strokeWidth
// image:  assetReference (→ assets), content (original file name)
```

- A new product means a new `ProductDefinition` with its own options, sections, mesh ids and design sizes. No engine changes are needed unless the model needs a different mesh-mapping strategy.
- `deserializeConfiguration` validates input against the product definition. It checks schema version and product id, coerces unknown options to defaults, re-creates missing sections, drops invalid objects, and rejects files that reference missing assets.
- **Configuration reference** = `configId` + an FNV-1a fingerprint of the design content, for example `CFG-20261219-AB12CD-0K3J9QX`. The same design always yields the same reference, and any change yields a new one. This makes it suitable for linking an order to the exact design.

## Mesh mapping strategy

I inspected the three supplied GLBs (`Tent_8_8`, `Tent 6.5_6.5`, `Tent_5_5`, exported from Blender) by parsing their glTF JSON and binary buffers. All three have the same structure:

```
TENT_x_x
├── fabric      mesh with 2 primitives:  "fabric_Mat"  (outer, base-colour/normal/roughness textures)
│                                         "Inner_fabric" (underside, untextured)
├── leg*        frame legs   ("Metal_mat")
└── mechanism*  truss/scissor frame ("Metal_mat")
```

**The finding that drives the design:** the roof panels and valances are **not separate meshes**. The whole outer canopy is one primitive with one material and **one shared UV atlas**, laid out as a baked top-down projection. The layout also **differs between the three models**: the 5×5 has four roof triangles plus four valance strips, while the 8×8 uses a different arrangement. If one canvas texture were applied to `fabric_Mat`, a single design would smear across every surface.

**Solution (implemented in `three/fabricClassifier.ts`, run at load time):**
1. Convert the outer primitive to a triangle soup and classify each triangle geometrically:
   - **valance:** near-vertical (|nᵧ| < 0.4), at the perimeter (Chebyshev radius > 0.86 R), and below the eave line. The lower hem lip is included.
   - **apex trim:** the small vertical cap at the top centre. It is not a print surface, so it follows the front roof colour.
   - **roof:** everything else. It is split into front/right/back/left along the hip diagonals (|x| vs |z|).
2. Build one sub-mesh per logical part with stable ids: `fabric:roof:front`, `fabric:valance:left`, and so on.
3. Generate fresh **section-local UVs** in channel 0:
   - roof: `u = 0.5 + s/2R`, `v = 1 − depth/R`. The roof triangle maps onto the editor's triangle guide, base along the bottom and apex at top centre, and reads correctly from outside that side.
   - valance: `u` runs left→right as seen from outside, and `v` follows height.
4. Keep the original atlas UVs in **channel 1** so the model's fabric **normal map** still lines up (`normalMap.channel = 1`).

The unit tests run this classifier against all three real GLB files. All of them produce 4 roof panels with equal areas (within 15 %) and 4 equal valances. For example, on the 8×8 every roof panel is ≈1.84 m² of model area and every valance ≈0.88.

**Parts that are not in the GLB.** Side walls, half walls and LED strips are **procedural** (`proceduralParts.ts`). They are sized from the measured frame footprint and the bottom edge of the valances, and they are badged "Procedural preview" in the UI. Each wall has an outer face and an inner face:
- single-sided print: plain fabric inside;
- double-sided print: the same design inside, with mirrored UVs so it reads correctly from inside the tent.

**Scale:** the model is scaled so the frame footprint is exactly 10 ft (3.048 m), centred and grounded. No 10×10 GLB was supplied, so the 8×8 model (the default) is scaled up. The other two models can be selected from the viewer toolbar.

## 2D → 3D synchronisation

```
user action → dispatch(action) → reducer (immutable; untouched sections keep identity)
          → Viewer3D effect: sceneManager.updateSections(config.sections, assets)
          → SectionTextureManager.update(section): skip if same object ref (and no new images decoded)
                 → renderSectionDesign(ctx, section)   ← same function the 2D editor uses
                 → texture.needsUpdate = true          (texture/material are NOT recreated)
          → on-demand render loop draws one frame
```

- **One `HTMLCanvasElement` + one `CanvasTexture` + one `MeshStandardMaterial` per section,** created once and reused. Nothing is reallocated while dragging, so there is no GPU texture churn.
- **Texture resolution:** the longest edge is 1024 px and the logical aspect ratio is kept (roof 1024×683, valance 1024×171, wall 1024×717). Textures use sRGB colour space, mipmaps, anisotropy ≤ 8 and clamp-to-edge.
- **Orientation:** `CanvasTexture.flipY` (the default) together with the generated UVs puts canvas top at `v = 1`. Roof apexes are at the canvas top, and text reads left→right from outside on every side.
- **Drag performance:** pointer moves are coalesced per animation frame and dispatched as *transient* updates. One `CHECKPOINT` is taken at gesture start, so a whole drag is a single undo step.
- **Tone mapping:** `NeutralToneMapping` keeps printed brand colours close to their sRGB values. ACES would desaturate them.
- Uploaded images are decoded once into a shared cache. When an image finishes decoding, sections that use it are repainted.

## Pricing API

`POST /api/pricing/quote`. The code is shared between the dev/preview middleware (`server/pricingMiddleware.ts`) and the Vercel function (`api/pricing/quote.ts`). The pure engine is `src/services/pricing/engine.ts`.

Request:
```json
{
  "productId": "gid://shopify/Product/8800000000001",
  "variant": "gid://shopify/ProductVariant/45000000000000",
  "selectedOptions": { "size": "frame", "sideWalls": "one-single", "halfWalls": "none" },
  "quantity": 2,
  "customizationDetails": {
    "sections": [{ "sectionId": "roof-front", "textCount": 1, "imageCount": 1, "hasCustomBackground": true }],
    "uniqueImageAssets": 1
  }
}
```
Response (abridged):
```json
{
  "quoteId": "Q-…", "currency": "USD", "isMock": true,
  "basePrice": 549, "variantPrice": 350, "optionCharges": 229,
  "printingCharges": 12, "customizationCharges": 25,
  "unitPrice": 1165, "quantity": 2, "subtotal": 2330,
  "discountRate": 0.05, "discount": 116.5, "total": 2213.5,
  "lines": [{ "code": "BASE", "label": "Printed 10x10 canopy top", "amount": 549, "category": "base" }, "…"],
  "calculatedAt": "…", "expiresAt": "…"
}
```
The request may also carry `"currency": "USD" | "INR"`. It defaults to USD, and the response then includes `exchangeRate` (see below).

Errors: `400 VALIDATION_ERROR` with `details[]` (an unsupported currency is a validation error), `404 UNKNOWN_PRODUCT`, `405`, `500 INTERNAL`.

**Mock price table** (`MOCK_PRICING_TABLE` in `engine.ts`, illustrative only):

| Item | Price (USD) |
|---|---|
| Printed canopy top (base) | 549 |
| Frame: steel / none / light-up | +350 / +0 / +950 |
| Side walls: 1 single / 3 single / 1 double / 3 double | +229 / +629 / +329 / +899 |
| Half walls ×2: single / double | +249 / +349 |
| Artwork on a panel (text or image) | +12 per panel; colour-only panels are free |
| Logo/image setup | +25 per unique uploaded image |
| Quantity discount | 2+: 5 %, 5+: 10 %, 10+: 15 % |

The client (`usePriceQuote`) only builds the request from the configuration and displays the response. It debounces by 250 ms and aborts stale requests. Dragging objects around does not re-quote, because only the counts that affect price are part of the request key.

### Currency: USD / INR

A **USD $ / INR ₹** switcher sits in the top bar.
- **Base currency.** The mock price table is kept in USD. INR quotes are converted **on the server** (in the pricing engine) at a **fixed mock rate of 85 INR = 1 USD**. This is not a live exchange rate. Each list price is converted and rounded to whole rupees before anything is added up, so the itemised lines always sum exactly to the total. The rate and currency list live in `CURRENCIES` in `engine.ts`.
- **Formatting.** Amounts use `Intl.NumberFormat` with `en-US` for USD and `en-IN` for INR, which gives Indian digit grouping (₹1,27,415.00). Option hints are converted with the same function the engine uses.
- **Persistence.** The choice is a shopper preference, not part of the design. It is saved in localStorage, it is not in the exported design JSON, and it does not change the configuration reference. `?currency=INR` in the URL overrides the saved choice, which is useful for embedding.
- **PDF.** The standard PDF fonts cannot draw ₹, so the PDF writes the ISO code (`INR 1,27,415.00`) and states the conversion rate.
- **Cart.** The line carries `_quote_currency`. A Shopify cart holds exactly one currency, so the mock cart refuses to add a USD line to an INR cart (and the reverse) with a clear message.
- **In production** prices per currency should come from **Shopify Markets** (per-market price lists or Shopify's own conversion). With the AJAX adapter, the cart's currency is the store's presentment currency, not the configurator switcher. The switcher would set the market or localization (for example `/localization` or `?currency=`) instead of converting prices in the app.

## Shopify integration

What is implemented:
- **`CartAdapter` interface** (`services/cart/types.ts`). The UI only talks to this interface.
- **`MockCartAdapter`** (the default). It persists to localStorage and mimics Shopify AJAX-cart semantics: the same variant with the same properties merges quantities. **It is not connected to any store.**
- **`ShopifyAjaxCartAdapter`**. It is a real implementation against the Online Store AJAX Cart API (`/cart/add.js`, `/cart.js`, `/cart/change.js`) for when the configurator runs on the store's own domain, for example as a theme app extension or behind an app proxy. **It has not been tested against a live store, because no store or credentials were available.** Enable it with `VITE_CART_ADAPTER=shopify-ajax`.
- **Variant resolution.** The three option groups map to a Shopify-style variant GID (3 × 5 × 3 = 45 variants, under Shopify's variant limit). The ids in `canopy10x10.ts` are **mock ids**. In production they would come from the Storefront API or product JSON.
- **Line-item properties** sent with the line:
  - visible: `Size`, `Side Walls`, `Half Walls`, `Design` (a per-section summary), `Configuration Ref`;
  - hidden (`_`-prefixed): `_config_ref`, `_config_schema`, `_product_id`, `_variant_id`, `_quote_id`, `_quoted_unit_price`, `_quote_currency`, `_quote_is_mock`.
- **Configuration snapshot.** The full design JSON is stored under its reference. In the mock, it lives in localStorage (`saveConfigurationSnapshot`). In production it would be `POST /api/configurations`, so that production staff or an order webhook can resolve `_config_ref` to the exact artwork.

**Pricing authority (important).** The browser never sets prices. The cart and drawer show the *quoted* price for information only. In a real deployment:
1. Base and option prices are the **Shopify variant prices**, and the mock table would be replaced by them.
2. Customisation charges (artwork panels, logo setup) are added by one of: a **Shopify Function / Cart Transform** that reads `_quote_id` or `_config_ref` and **re-prices on the server**; or a separate fee product or variant added alongside; or a Draft Order created by a backend that has re-validated the quote.
3. The backend recomputes the quote from the stored configuration. A tampered `_quoted_unit_price` therefore has no effect.

## PDF generation

`services/pdf/generatePdf.ts` uses jsPDF, which is lazy-loaded so it stays out of the initial bundle. The PDF is generated from the **same configuration** and the **same `renderSectionDesign` rasteriser** as the editor and the 3D textures.

- **Page 1:** header with product, reference, date and total. A large 3D render plus front, back/left and top views. Product and option table: product id, variant id, size, walls, half walls, quantity, model. Itemised price with the quote id, marked as mock.
- **Section pages:** for every active section, a design preview showing the actual print shape (the roof triangle), the background colour (hex and RGB), and an element table with type, text content or file name, font and colour, X/Y, rendered W×H, rotation and scale.
- **Uploaded artwork:** thumbnails, file names, pixel dimensions, upload size and asset ids.
- A footer with the reference and page number appears on every page.

The 3D images are captured from the live renderer. The canvas is temporarily set to 1400×1000 at pixel ratio 1, rendered, read back and restored, all in one synchronous task, so the on-screen view never flickers.

## iframe embedding

- **Demo:** `/embed-demo.html` embeds `/?embed=1` in an iframe. The embedded view uses compact header chrome.
- **Sizing:** the app fills its iframe (`100dvh` grid). The host decides the height. The demo uses `height: min(860px, 85vh)`, and tablet and mobile layouts take over inside narrow frames. The Three.js renderer tracks its container with a `ResizeObserver`.
- **Events to the host:** `canopy:ready`, `canopy:price`, `canopy:cart:add` (with the config ref, variant, quantity and quoted total). They are posted **only** to origins listed in `VITE_EMBED_PARENT_ORIGINS`, never to `"*"`, and the host must check `event.origin`.
- **Headers:** `vercel.json` sends `Content-Security-Policy: frame-ancestors *` so any site can embed the demo. **For production, restrict this to the store's domains**, for example `frame-ancestors https://your-store.myshopify.com https://www.your-domain.com`. No other security headers are disabled.
- **Restrictions:**
  - Third-party iframes may have partitioned or blocked `localStorage` (Safari ITP, Chrome storage partitioning). Autosave then degrades gracefully and the UI shows a warning; save/load via file still works.
  - The `shopify-ajax` cart adapter only works same-origin with the store. A cross-origin embed should send `canopy:cart:add` to the host page and let the host add to cart.

## Performance & resource management

- **Rendering:** on-demand only. The loop renders when controls move, a texture changes or an animation runs; it idles otherwise.
- **Pixel ratio** is capped at 2. Shadow map is 2048 with tight bounds.
- **GPU resources:**
  - One material and one texture per section, both reused.
  - Original GLB textures that are no longer needed (atlas base colour, metal-roughness) are disposed after splitting.
  - Switching models disposes the previous model's geometry, materials and textures.
  - `dispose()` releases the controls, listeners, `ResizeObserver`, PMREM environment, all textures and materials, and the renderer (`forceContextLoss`). React StrictMode double mounting is handled.
- **Canvas redraws:** the 2D editor redraws only when its section, selection, size or decoded assets change. Section textures repaint only when the section object identity changes. Thumbnails are memoised.
- **Images:** uploads are validated by type and size, and larger images are downscaled to 2048 px.
- **Bundle:** jsPDF and its dependencies are code-split. The initial JS is about 230 kB gzipped.

## Testing

**Unit tests (Vitest), 25 tests:**
- `fabricClassifier.test.ts`: runs against **the actual three GLB files**. Checks 4 roof panels and 4 valances, symmetric areas, UVs within [0,1], and the apex mapping to the top centre.
- `pricing.test.ts`: base, options, artwork and setup charges, quantity breaks, INR conversion (lines sum exactly to the total), unsupported-currency rejection, validation, HTTP status codes.
- `configuration.test.ts`: section independence through structural sharing, undo/redo with transient gestures, option→variant resolution, lossless serialisation and restore with asset pruning, rejection of broken files, reference stability, option→scene visibility.

**End-to-end tests (Playwright, Chromium with SwiftShader WebGL), 13 tests: Tests 1–9 from the brief, plus Test 10 for currency:**

| # | Verifies |
|---|---|
| 1 | GLB loads; each roof and valance has its own mesh **and** its own CanvasTexture; drag rotates; wheel zooms; resize keeps camera aspect = canvas aspect; no page errors |
| 2 | Colour changes are **read back from the rendered WebGL frame**: front roof becomes red, right roof stays independent, then becomes blue, front valance unaffected |
| 3 | Text: add, edit, mouse-drag move, corner-handle resize, rotation-handle rotate; 3D frame changes; undo |
| 4 | PNG upload, position, scale, delete; SVG accepted; `.txt` rejected with a message |
| 5 | Multiple sections and options → export JSON → new design → import restores identical sections; reload restores from autosave; double-sided wall inner face uses the print texture |
| 6 | Prices for variant, walls, half walls, artwork and quantity (e.g. $11,965.50); 500 error state, then retry; server-side 400 validation |
| 7 | PDF downloaded; text extracted from the PDF contains the product, product id, options, text content, file name, background hex, total and reference; has multiple pages and embedded images |
| 8 | Cart line has the variant GID, `_config_ref`, `_quote_id` and option labels; cart total equals the quote; snapshot stored under the reference |
| 9 | 1440×900, 820×1180 and 390×844: no horizontal overflow, viewer > 200 px, actions visible; mobile tabs; app works inside an iframe |
| 10 | USD→INR switch: ₹76,415.00 and ₹1,27,415.00 (Indian grouping), converted option hints, rate note, persistence across reload, PDF shows `INR 1,27,415.00`, cart line has `_quote_currency`, a mixed-currency add is refused, `?currency=INR` works |

Debug hooks (`window.__canopyScene`, `window.__canopyConfig`) are exposed only in dev builds or with `?debug` in the URL.

## Deployment

The project is ready for **Vercel**: `vercel.json` defines the Vite framework, the `dist` output, model caching and headers, and `api/pricing/quote.ts` provides the serverless pricing endpoint.

```bash
npm i -g vercel
vercel          # preview deployment
vercel --prod   # production
```

**It has not been deployed**, because no deployment credentials were available in the development environment. Any static host also works for the front end. Without the serverless function, point `VITE_PRICING_ENDPOINT` at a hosted pricing service.

The GLB files (about 10 MB each) are served from `public/models` with long-lived caching. For production, compress them with Draco or Meshopt and KTX2 textures (`gltf-transform optimize`), which is expected to cut them to around 1–2 MB.

## Known limitations

- **Reference site:** `mvpvisuals.com` returned HTTP 429 to every automated request, so its live editor, layout, mobile behaviour and prices could not be inspected. Option groups follow the brief, and the UI follows common e-commerce configurator patterns.
- **Prices are mock values**, and INR uses a fixed mock exchange rate (85 INR = 1 USD). The cart is a mock unless `shopify-ajax` is enabled on a real storefront, and that adapter is untested against a live store.
- **No 10×10 model was supplied.** The 8×8 GLB is scaled to a 10 ft footprint.
- **Roof print projection:** the roof UVs are a top-down projection per panel. Because the roof slope is close to constant this is nearly area-true, but artwork is slightly compressed near the curved eave lip. Truly production-accurate artwork would need flat-pattern UVs authored in the 3D model, ideally separate meshes per panel.
- **Procedural walls:** side walls, half walls and LED strips are procedural previews and are not in the GLB. With three full walls only one side is free, so the second half wall is configured and priced but not shown (the UI says so).
- **Images are stored as data URLs** in the configuration. Production would upload them to file storage and keep URLs only. Very large designs can exceed the localStorage autosave quota; this is detected and the user is told to save to a file.
- **Fonts** are web-safe system fonts only, so that the canvas, WebGL and PDF output stay identical without font-loading races.
- **PDF text** uses standard PDF fonts (WinAnsi). Characters outside Latin-1 in customer text are replaced with `?` in the PDF table; the design previews show them correctly.
