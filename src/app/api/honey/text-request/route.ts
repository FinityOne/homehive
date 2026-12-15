/**
 * POST /api/honey/text-request
 *
 * "Text me" in the Honey launcher: a student would rather send a text than
 * fill in a form, so they leave a number and we come to them. The number is
 * emailed to the admins and nothing else happens — no row, no account, no
 * confirmation email, because an email asking "did you mean to give us your
 * number" is exactly the friction the button exists to remove.
 *
 * Public and unauthenticated, like the rest of the concierge. That means the
 * body arrives from the internet, so:
 *   • the phone is normalised by `normalizePhone` — the same function the
 *     launcher uses, so a number the UI accepted is a number the route accepts,
 *   • every other field is a string with a hard length cap, and is HTML-escaped
 *     before it goes into the admin email, which is the only place it is ever
 *     rendered,
 *   • a missing or unusable number is a 400 the launcher can show, never a
 *     silent success.
 *
 * The response never reports whether the admin email actually sent. The
 * student's half of this transaction is "my number is with them"; a Resend
 * outage is ours to see in the logs, not theirs to retry into.
 */
import { notifyAdmin } from '@/lib/notifyAdmin'
import { formatPhone, normalizePhone } from '@/lib/honeyQuickActions'

/** Long enough for a real name or a sentence of context, short enough to email. */
const MAX_FIELD = 120
const MAX_NOTE = 400

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

/** The admin email is HTML. Everything below came from a stranger. */
function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** Only our own paths are echoed back as a link target. */
function safePath(v: unknown): string {
  const p = str(v, 200)
  return p.startsWith('/') && !p.startsWith('//') ? p : ''
}

export async function POST(req: Request) {
  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    body = {}
  }

  const phone = normalizePhone(str(body.phone, 40))
  if (!phone) {
    return Response.json(
      { ok: false, error: 'Enter a 10-digit US mobile number.' },
      { status: 400 },
    )
  }

  const name = str(body.name, MAX_FIELD)
  const note = str(body.note, MAX_NOTE)
  const page = safePath(body.page)
  const slug = str(body.slug, MAX_FIELD).replace(/[^a-z0-9-]/gi, '')

  const rows = [
    { label: 'Phone', value: esc(formatPhone(phone)) },
    { label: 'E.164', value: esc(phone) },
    ...(name ? [{ label: 'Name', value: esc(name) }] : []),
    ...(slug ? [{ label: 'Listing', value: esc(slug) }] : []),
    ...(page ? [{ label: 'Asked from', value: esc(page) }] : []),
    ...(note ? [{ label: 'Note', value: esc(note) }] : []),
  ]

  const who = name ? esc(name) : 'Someone'
  const where = slug ? ` about ${esc(slug)}` : ''

  await notifyAdmin({
    event: 'Text Request',
    subject: `Text request — ${formatPhone(phone)}${slug ? ` (${slug})` : ''}`,
    headline: `${who} asked to be texted${where}.`,
    rows,
    // The listing they were reading is the useful place to answer from; with
    // no listing there is nothing more specific than the launcher's own page.
    ...(slug ? { ctaLabel: 'Open the listing', ctaPath: `/homes/${slug}` } : {}),
    // Maroon, not gold: the badge is dark text on a light panel, and gold
    // reads at 1.6:1 there — the same rule as the public pages.
    accent: '#8C1D40',
  })

  return Response.json({ ok: true, phone: formatPhone(phone) })
}
