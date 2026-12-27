import { LOADING_THEME } from '@/lib/loadingTheme'

/**
 * Puts the loading stylesheet into the document, once, from the root layout.
 *
 * The other two theme strings in this codebase (`financeTheme`, `tenantTheme`)
 * are injected per page, because each belongs to one area. This one cannot be:
 * the progress bar lives above every portal's chrome and a skeleton can appear
 * inside a `loading.tsx` that renders before any page component has mounted.
 * So it goes in at the root and is the only stylesheet in the app that is
 * guaranteed present on the first paint of every route.
 *
 * It is a server component, so the CSS ships in the initial HTML rather than
 * waiting on a client chunk — scaffolding that needs JavaScript before it can
 * be styled would be unstyled during exactly the wait it exists to cover.
 */
export default function LoadingStyles() {
  return <style dangerouslySetInnerHTML={{ __html: LOADING_THEME }} />
}
