import { createClient } from '@supabase/supabase-js'

import {
  EMPTY_PLACE,
  isRealCoordinate,
  reverseGeocode,
  type GeoPlace,
  type GeocodeStore,
} from '@/lib/reverseGeocode'
import { GEO_STATUSES, type GeoStatus } from '@/lib/geoConsent'

// Anon key — RLS allows public INSERT + identity backfill on site_visits only.
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

// Cheap bot filter so the visitors table stays human.
const BOT_RE = /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|whatsapp|telegram|preview|monitor|lighthouse|headless|curl|wget|python-requests|axios|go-http/i

function clientIp(req: Request): string | null {
  const xff = req.headers.get('x-forwarded-for')
  if (xff) return xff.split(',')[0].trim()
  return (
    req.headers.get('x-real-ip') ||
    req.headers.get('cf-connecting-ip') ||
    null
  )
}

// ── Where the network thinks they are ───────────────────────────────────────
//
// Vercel's edge network resolves the IP to a city, a region, a coordinate and
// a timezone, and hands all of it over in request headers for free. It is a
// *guess*: it is the location of whichever network the request came out of, so
// a VPN, a corporate proxy or a university network can place a student in
// another state. It is stored in its own `ip_*` columns and never mixed with a
// coordinate the visitor consented to — `visitorGeography.ts` keeps them
// apart, labels the IP one "approximate", and prefers the consented one.
//
// Cloudflare's equivalents are read as a fallback so this works behind either
// network, and so it does something in local development with a proxy in front.

type EdgeGeo = {
  country: string | null
  region: string | null
  city: string | null
  postal: string | null
  timezone: string | null
  continent: string | null
  latitude: number | null
  longitude: number | null
}

/** A header value that may be percent-encoded ("San%20Jose") or absent. */
function headerText(req: Request, ...names: string[]): string | null {
  for (const name of names) {
    const raw = req.headers.get(name)
    if (!raw) continue
    try {
      const decoded = decodeURIComponent(raw).trim()
      if (decoded) return decoded
    } catch {
      // A malformed escape is still a value; keep it rather than lose the hit.
      if (raw.trim()) return raw.trim()
    }
  }
  return null
}

function headerNumber(req: Request, ...names: string[]): number | null {
  const raw = headerText(req, ...names)
  if (raw === null) return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

function edgeGeo(req: Request): EdgeGeo {
  const latitude = headerNumber(req, 'x-vercel-ip-latitude', 'cf-iplatitude')
  const longitude = headerNumber(req, 'x-vercel-ip-longitude', 'cf-iplongitude')
  return {
    country: headerText(req, 'x-vercel-ip-country', 'cf-ipcountry'),
    region: headerText(req, 'x-vercel-ip-country-region', 'cf-region-code'),
    city: headerText(req, 'x-vercel-ip-city', 'cf-ipcity'),
    postal: headerText(req, 'x-vercel-ip-postal-code', 'cf-postal-code'),
    timezone: headerText(req, 'x-vercel-ip-timezone', 'cf-timezone'),
    continent: headerText(req, 'x-vercel-ip-continent', 'cf-ipcontinent'),
    // (0, 0) reaches here as a real-looking pair from a network that does not
    // know, and would file the visitor off the coast of Ghana.
    latitude: isRealCoordinate(latitude, longitude) ? latitude : null,
    longitude: isRealCoordinate(latitude, longitude) ? longitude : null,
  }
}

// ── Consented coordinates ────────────────────────────────────────────────────

const store = supabase as unknown as GeocodeStore

function consentStatus(raw: unknown): GeoStatus | null {
  return typeof raw === 'string' && (GEO_STATUSES as readonly string[]).includes(raw)
    ? (raw as GeoStatus)
    : null
}

/** A `{lat, lng, accuracy_m, at}` the client read back out of localStorage. */
type IncomingFix = { lat: number; lng: number; accuracy_m: number | null; at: string | null }

function readFix(body: Record<string, unknown>): IncomingFix | null {
  const lat = typeof body.geo_lat === 'number' ? body.geo_lat : null
  const lng = typeof body.geo_lng === 'number' ? body.geo_lng : null
  if (!isRealCoordinate(lat, lng)) return null
  return {
    lat: lat as number,
    lng: lng as number,
    accuracy_m: typeof body.geo_accuracy_m === 'number' ? body.geo_accuracy_m : null,
    at: typeof body.geo_captured_at === 'string' ? body.geo_captured_at : null,
  }
}

/**
 * The place a fix is in, or empty names.
 *
 * Lookups are cached on a 110m cell, so after the first visitor from a block
 * this is one indexed primary-key read. A failure is never fatal: the hit
 * keeps its coordinate and the name arrives the next time that cell is seen.
 */
async function placeFor(fix: IncomingFix): Promise<GeoPlace> {
  try {
    return await reverseGeocode(store, fix.lat, fix.lng)
  } catch {
    return EMPTY_PLACE
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json()
    const ua = req.headers.get('user-agent') || ''

    // ── Identity backfill: stamp an email onto every prior anon hit ──────────
    if (body.type === 'identify') {
      const { anonymous_id, email, full_name, identified_via } = body
      if (!anonymous_id || !email) {
        return Response.json({ error: 'anonymous_id and email required' }, { status: 400 })
      }
      await supabase
        .from('site_visits')
        .update({
          email,
          full_name: full_name || null,
          identified_via: identified_via || 'unknown',
          identified_at: new Date().toISOString(),
        })
        .eq('anonymous_id', anonymous_id)
        .is('email', null) // only backfill rows that aren't already identified

      // An email is also the one thing that makes a consented location worth
      // anything beyond a dot on a map, so it is mirrored onto the consent row.
      // Through a definer function, because anon holds no policy on that table.
      await supabase.rpc('attach_geo_consent_email', {
        p_anonymous_id: anonymous_id,
        p_email: email,
      })

      return Response.json({ ok: true })
    }

    // ── A location answer: granted (with a fix) or refused (without) ─────────
    //
    // Posted once per decision, from the card's click handler. Both halves of
    // the answer arrive here — a consent rate computed only from the people
    // who said yes is 100% every time.
    if (body.type === 'geo') {
      const anonymousId = typeof body.anonymous_id === 'string' ? body.anonymous_id : null
      const status = consentStatus(body.status)
      if (!anonymousId || !status) {
        return Response.json({ error: 'anonymous_id and a known status required' }, { status: 400 })
      }

      const fix = readFix(body)
      const place = fix ? await placeFor(fix) : EMPTY_PLACE
      const nowIso = new Date().toISOString()
      // `decided_at` is deliberately NOT computed here: the function sets it
      // from the status, so a 'prompt' (card shown, nothing answered) can
      // never arrive carrying a decision timestamp.

      // One row per browser, carrying the latest answer and the latest fix.
      //
      // Written through `record_geo_consent` rather than an upsert, because
      // `visitor_geo_consent` gives anon no policy at all: an upsert has to
      // read the row it conflicts with, so an anon-writable one would mean an
      // anon-readable table of where people live. The function also holds the
      // merge rules — a re-shown card does not erase the date they answered,
      // a retry does not inflate `ask_count`, and an answer carrying no fix
      // leaves the last shared position alone.
      const { error: consentError } = await supabase.rpc('record_geo_consent', {
        p_anonymous_id: anonymousId,
        p_status: status,
        p_ask_count: Math.max(1, Number(body.ask_count) || 1),
        p_lat: fix?.lat ?? null,
        p_lng: fix?.lng ?? null,
        p_accuracy_m: fix?.accuracy_m ?? null,
        p_fix_at: fix ? (fix.at || nowIso) : null,
        p_city: place.city,
        p_region: place.region,
        p_country: place.country,
        p_postal: place.postal,
        p_neighborhood: place.neighborhood,
        p_timezone: typeof body.browser_timezone === 'string' ? body.browser_timezone : null,
        p_locale: typeof body.browser_locale === 'string' ? body.browser_locale : null,
        p_email: typeof body.email === 'string' ? body.email : null,
      })
      // A tracker swallows its errors so it can never break a page — which is
      // exactly how the first version of this shipped writing nothing at all.
      // It is swallowed here too, but not silently.
      if (consentError) console.error('record_geo_consent failed:', consentError)

      // The decision happens mid-session, after the hits that led to it have
      // already been written. Those hits get the answer too, so "which pages
      // were they on when they shared?" has a truthful answer, and so the
      // session is not split between a consented half and a null half.
      const stamp: Record<string, unknown> = { geo_consent: status }
      if (fix) {
        stamp.geo_lat = fix.lat
        stamp.geo_lng = fix.lng
        stamp.geo_accuracy_m = fix.accuracy_m
        stamp.geo_captured_at = fix.at || nowIso
        stamp.geo_city = place.city
        stamp.geo_region = place.region
        stamp.geo_country = place.country
        stamp.geo_postal = place.postal
        stamp.geo_neighborhood = place.neighborhood
      }
      if (typeof body.session_id === 'string' && body.session_id) {
        await supabase.from('site_visits').update(stamp).eq('session_id', body.session_id)
      }

      return Response.json({ ok: true, place: fix ? place : null })
    }

    // ── Pageview hit ─────────────────────────────────────────────────────────
    if (BOT_RE.test(ua)) return Response.json({ ok: true, skipped: 'bot' })

    const {
      anonymous_id, session_id, path, property_slug, referrer,
      utm_source, utm_medium, utm_campaign, utm_content,
      device_type, email, full_name, identified_via,
    } = body

    const edge = edgeGeo(req)

    // A visitor who has already consented sends their stored fix with every
    // hit, so each page view carries where it was read from rather than only
    // the one the card was clicked on. No prompt is involved: the coordinate
    // came out of localStorage, put there by a decision they already made.
    const fix = readFix(body)
    const place = fix ? await placeFor(fix) : EMPTY_PLACE

    await supabase.from('site_visits').insert([{
      anonymous_id:  anonymous_id  || null,
      session_id:    session_id    || null,
      path:          path          || null,
      property_slug: property_slug || null,
      referrer:      referrer      || null,
      utm_source:    utm_source    || null,
      utm_medium:    utm_medium    || null,
      utm_campaign:  utm_campaign  || null,
      utm_content:   utm_content   || null,
      ip:            clientIp(req),
      // Geo headers are populated for free by Vercel's edge network in
      // production (Cloudflare's are read as a fallback). Approximate by
      // nature — this is where the *network* is.
      ip_country:    edge.country,
      ip_region:     edge.region,
      ip_city:       edge.city,
      ip_postal:     edge.postal,
      ip_timezone:   edge.timezone,
      ip_continent:  edge.continent,
      ip_latitude:   edge.latitude,
      ip_longitude:  edge.longitude,
      user_agent:    ua || null,
      device_type:   device_type || (/Mobi|Android/i.test(ua) ? 'mobile' : 'desktop'),
      email:         email || null,
      full_name:     full_name || null,
      identified_via: email ? (identified_via || 'unknown') : null,
      identified_at: email ? new Date().toISOString() : null,

      // What the visitor told us, if they did. `geo_consent` is recorded on
      // every hit — including the refusals — because the share of traffic that
      // has been asked and the share that said yes are different questions.
      geo_consent:      consentStatus(body.geo_consent),
      geo_lat:          fix?.lat ?? null,
      geo_lng:          fix?.lng ?? null,
      geo_accuracy_m:   fix?.accuracy_m ?? null,
      geo_captured_at:  fix?.at ?? null,
      geo_city:         place.city,
      geo_region:       place.region,
      geo_country:      place.country,
      geo_postal:       place.postal,
      geo_neighborhood: place.neighborhood,

      // Free with every request, no permission asked. The timezone is the
      // strongest out-of-state signal we have that nobody has to opt into.
      browser_timezone: typeof body.browser_timezone === 'string' ? body.browser_timezone : null,
      browser_locale:   typeof body.browser_locale === 'string' ? body.browser_locale : null,
    }])

    return Response.json({ ok: true })
  } catch {
    return Response.json({ ok: false })
  }
}
