import LookingClient from './LookingClient'

/**
 * The page is a shell on purpose: the form is entirely client state and the
 * matches arrive from the POST response, so there is nothing to render on the
 * server and nothing to revalidate. Keeping it static means the first screen
 * of a six-step form paints without waiting on a database.
 */
export default function LookingPage() {
  return <LookingClient />
}
