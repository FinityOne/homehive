/**
 * Where the Honey launcher belongs, as data.
 *
 * This is its own module so the gate in `HoneyBubbleGate.tsx` can answer "does
 * this route get a launcher?" without importing the launcher. That is the
 * whole point: `HoneyBubble` and the two Honey libraries behind it are around
 * 2,300 lines, they mount in the root layout, and on every signed-in portal
 * route they render `null` — so the admin portal used to download a chat
 * widget, its scripted journeys and its quick-action catalogue in order to
 * draw nothing at all.
 */

/** Honey's own page, plus the signed-in portals, which have their own support. */
export const HIDDEN_PREFIXES = [
  '/honey',
  '/admin',
  '/dashboard',
  '/landlord',
  '/profile',
  '/groups',
] as const

/** Public routes that already own the bottom of the screen. */
export const LIFTED_PREFIXES = ['/looking', '/list-your-place', '/homes/'] as const

const matches = (pathname: string, prefixes: readonly string[]) =>
  prefixes.some(p => pathname === p || pathname.startsWith(p.endsWith('/') ? p : `${p}/`))

export function hidden(pathname: string): boolean {
  return matches(pathname, HIDDEN_PREFIXES)
}

export function lifted(pathname: string): boolean {
  return matches(pathname, LIFTED_PREFIXES)
}
