import ListYourPlaceClient from './ListYourPlaceClient'

/**
 * The page is a shell on purpose: the form is entirely client state and the
 * draft is written by a POST, so there is nothing to render on the server and
 * nothing to revalidate. Keeping it static means the first screen of an
 * eight-step form paints without waiting on a database — which matters more
 * here than almost anywhere, because the person on it is comparing us against
 * a Facebook group that opens instantly.
 */
export default function ListYourPlacePage() {
  return <ListYourPlaceClient />
}
