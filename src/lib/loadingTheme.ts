/**
 * The waiting state of the whole product — defined once, injected once.
 *
 * Why this exists: the portals had no waiting state at all. Ninety of the
 * ninety-three signed-in pages are client components that fetch in an effect,
 * so a landlord clicked "Leads", the sidebar highlight moved, and then nothing
 * happened — no bar, no skeleton, no spinner — for as long as Supabase took.
 * A page that renders its chrome and then sits empty does not read as slow, it
 * reads as *broken*, and the usual response is to click the link again, which
 * is strictly worse than waiting.
 *
 * Three rules hold everywhere below.
 *
 *   1. **Something moves within 100ms of the click, always.** That is the
 *      progress bar, and it is driven from the click itself rather than from
 *      React's render — by the time a lazy page chunk has been fetched and the
 *      effect inside it has fired, the moment to reassure anybody has passed.
 *      The bar is the one piece of this system that is genuinely global.
 *
 *   2. **A skeleton has the shape of the thing it is replacing.** A grey box
 *      the size of the real card tells you a card is coming and holds its
 *      space, so nothing jumps when the data lands. A centred spinner tells
 *      you only that something, somewhere, is happening — and costs a layout
 *      shift when it is replaced. So: no spinners on first paint. Spinners are
 *      for actions (a button mid-submit), skeletons are for arrivals.
 *
 *   3. **The portal's own accent, never a new colour.** The bar reads `--brand`
 *      where the shell sets one (green in the landlord portal, teal in admin)
 *      and falls back to the logo's maroon everywhere else. Skeletons are
 *      neutral and deliberately quiet: they are scaffolding, not content, and
 *      a shimmering accent-coloured block competes with the data it is
 *      standing in for.
 *
 * Motion is behind `prefers-reduced-motion`: the shimmer becomes a flat tint
 * and the bar stops travelling but still appears, because the *information*
 * ("we heard you, this is loading") is not decoration and must survive the
 * preference.
 *
 * Mechanically this mirrors `src/lib/financeTheme.ts` and
 * `src/lib/tenantTheme.ts` — a CSS string rather than a stylesheet import — but
 * unlike those two it is mounted once in the root layout by
 * `<LoadingStyles />`, because waiting happens on every page of the site and
 * not just inside one area.
 */

export const LOADING_THEME = `
  :root {
    /* Scaffolding. Warm-neutral so a skeleton sitting on the tenant portal's
       cream does not read as a cold grey patch cut out of the page. */
    --hh-sk-base:  #e9e4e1;
    --hh-sk-sheen: #f6f3f1;
    /* The bar. --brand is set by the app shell per portal; the fallback is the
       logo's maroon, which is what the public pages and the tenant portal use. */
    --hh-load-accent: var(--brand, #8C1D40);
    --hh-load-bar-h: 2px;
  }

  @keyframes hh-sk-sheen {
    from { background-position: 100% 0; }
    to   { background-position: -100% 0; }
  }

  /* ── Skeleton primitives ──────────────────────────────────────────────────
     One class does the work. Size comes from the element, never from here, so
     a skeleton can take the exact footprint of whatever it is standing in for. */
  .hh-sk {
    display: block;
    border-radius: 6px;
    background-color: var(--hh-sk-base);
    background-image: linear-gradient(
      90deg,
      var(--hh-sk-base) 0%,
      var(--hh-sk-sheen) 50%,
      var(--hh-sk-base) 100%
    );
    background-size: 200% 100%;
    background-repeat: no-repeat;
    animation: hh-sk-sheen 1.4s linear infinite;
    /* A skeleton is scaffolding. Nothing inside it should be selectable or
       readable — screen readers are told about the wait once, by the region
       that holds these, not once per grey box. */
    user-select: none;
    pointer-events: none;
  }
  .hh-sk--text   { height: 12px; border-radius: 4px; }
  .hh-sk--title  { height: 22px; border-radius: 5px; }
  .hh-sk--circle { border-radius: 50%; }
  .hh-sk--pill   { border-radius: 999px; }

  /* On a dark panel the light scaffolding is louder than the content around
     it. Opt in with .hh-sk-dark on any ancestor. */
  .hh-sk-dark {
    --hh-sk-base:  rgba(255,255,255,0.10);
    --hh-sk-sheen: rgba(255,255,255,0.18);
  }

  /* A run of skeletons fades in rather than appearing hard. The delay is the
     point: a wait that resolves inside 120ms never paints at all, so a fast
     navigation stays visually silent instead of flashing scaffolding. */
  .hh-sk-region {
    animation: hh-sk-in 160ms ease-out both;
    animation-delay: 120ms;
  }
  @keyframes hh-sk-in {
    from { opacity: 0; }
    to   { opacity: 1; }
  }

  /* ── Route progress bar ───────────────────────────────────────────────────
     Fixed to the very top of the viewport, above every portal's own chrome.
     Width is driven from JS (see RouteProgress) so it can crawl while the
     answer is outstanding and snap to 100% when it lands. */
  .hh-progress {
    position: fixed;
    top: 0; left: 0;
    height: var(--hh-load-bar-h);
    width: 0;
    z-index: 99999;
    background: var(--hh-load-accent);
    /* The glow is what makes a 2px line read as motion rather than as a border
       somebody forgot to remove. */
    box-shadow: 0 0 8px var(--hh-load-accent), 0 0 3px var(--hh-load-accent);
    transition: width 220ms cubic-bezier(0.22, 0.61, 0.36, 1), opacity 180ms ease 60ms;
    opacity: 1;
    pointer-events: none;
    border-top-right-radius: 2px;
    border-bottom-right-radius: 2px;
  }
  .hh-progress[data-done='1'] { opacity: 0; }

  /* ── Inline pending hint on a nav row ─────────────────────────────────────
     Fixed-size and always rendered, so toggling it cannot shift the row it
     sits in (an inline indicator that reflows the sidebar on every click is
     worse than no indicator). */
  .hh-link-hint {
    width: 5px; height: 5px;
    flex: none;
    border-radius: 50%;
    background: currentColor;
    opacity: 0;
    visibility: hidden;
  }
  .hh-link-hint[data-pending='1'] {
    visibility: visible;
    animation: hh-hint-in 180ms ease forwards, hh-hint-pulse 1s ease-in-out infinite;
    /* Same reasoning as the skeleton delay: a prefetched route resolves before
       this ever becomes visible. */
    animation-delay: 120ms, 120ms;
  }
  @keyframes hh-hint-in    { to   { opacity: 0.7; } }
  @keyframes hh-hint-pulse { 50%  { opacity: 0.25; } }

  /* ── Spinner — for actions only, never for arrivals ───────────────────── */
  .hh-spinner {
    display: inline-block;
    width: 14px; height: 14px;
    border: 2px solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    animation: hh-spin 620ms linear infinite;
    vertical-align: -2px;
  }
  @keyframes hh-spin { to { transform: rotate(360deg); } }

  @media (prefers-reduced-motion: reduce) {
    /* The scaffolding still shows — only the travelling sheen stops. Flat tint
       at the mid tone so a skeleton stays distinguishable from a real surface. */
    .hh-sk {
      animation: none;
      background-image: none;
      background-color: var(--hh-sk-sheen);
    }
    .hh-sk-region   { animation: none; }
    .hh-progress    { transition: opacity 180ms ease; }
    .hh-link-hint[data-pending='1'] { visibility: visible; opacity: 0.7; animation: none; }
    .hh-spinner     { animation-duration: 2s; }
  }
`
