/*
 * The first three standard articles, kept in their original prose form.
 * `legacyToBlocks` adapts them to the block model at render time, so these
 * URLs — already indexed — render through the same component as everything
 * else without the prose being retyped.
 */

import { legacyToBlocks, type ArticleBody } from './types'

const STANDARD_CONTENT: Record<string, { sections: { heading?: string; body: string }[] }> = {
  'fall-2026-asu-housing-guide': {
    sections: [
      {
        body: `Moving off campus is one of the most liberating — and occasionally stressful — transitions in your ASU career. You're trading the structured environment of university housing for the real world of leases, landlords, utilities, and roommate dynamics. Done right, it's one of the best decisions you'll make. Done poorly, you end up locked in a 12-month lease you can't afford, miles from campus.

This guide is designed to save you from the latter.`,
      },
      {
        heading: 'Start your search earlier than you think',
        body: `The Tempe rental market moves fast — especially for the fall semester. The best listings near campus are typically claimed by February or March for August move-ins. If you're starting your search in June, you've already missed the prime inventory window.

Set a reminder: if you're planning to move off campus for the fall, begin seriously browsing in January. You don't need to sign anything, but you should know what the market looks like.`,
      },
      {
        heading: 'Budget for more than just rent',
        body: `Your monthly rent number is a starting point, not the full picture. Before you sign a lease, make sure you've accounted for all of the following:

• Utilities (water, electricity, gas) — in Arizona, summer AC costs can run $80–150/month
• Renters insurance — typically $12–20/month and almost always worth it
• Parking — if not included, budget $50–150/month depending on proximity to campus
• Internet — factor in $40–80/month unless the landlord includes it
• First month's rent + security deposit — often due at signing

A good rule of thumb: total housing costs should not exceed 30% of your monthly income (or financial aid disbursement).`,
      },
      {
        heading: 'Know the neighborhoods',
        body: `Not all areas near ASU are created equal. The neighborhoods closest to Tempe campus — particularly the area around Mill Avenue and University Drive — come with a premium on rent but unbeatable walkability. If you have a car or a bike, you can save significant money by living slightly further east or south.

Tempe's light rail line is a legitimate commute option, connecting several off-campus neighborhoods to the main campus efficiently. Factor your transportation costs into your budget before assuming the cheapest rent is the best deal.`,
      },
      {
        heading: 'Read the entire lease before signing',
        body: `This sounds obvious. Most people don't do it. A lease is a legally binding contract, and the details matter — particularly around early termination fees, sublease policies (critical if you're doing a summer internship), late fee structures, and what constitutes normal wear and tear.

If you're ever uncertain, ASU's Off-Campus Housing office offers lease review resources. Use them. The 30 minutes it takes to understand your lease is worth infinitely more than the months of headaches a poorly-understood clause can cause.`,
      },
      {
        heading: 'Final checklist before you sign',
        body: `Before you put pen to paper on any lease, run through this list:

✓ You've toured the unit in person (never rent sight-unseen)
✓ You understand the lease term and move-out date
✓ You know exactly what utilities are included vs. not
✓ You've confirmed the landlord's identity and the management contact
✓ You've documented the unit's condition in photos before move-in
✓ You understand the security deposit return process

Good luck with your search. HomeHive is here to help make it a lot easier.`,
      },
    ],
  },
  'lease-mistakes-asu-students': {
    sections: [
      {
        body: `Every fall, thousands of ASU students sign leases they don't fully understand. Some get lucky. Many don't. From paying double rent during a move-out overlap to losing an entire security deposit over something they thought was cosmetic damage, the consequences of lease carelessness are real — and avoidable.

Here are the five most common mistakes we see, and exactly what to do instead.`,
      },
      {
        heading: '1. Signing without reading the entire lease',
        body: `The #1 mistake by a wide margin. A lease is not a formality — it's a contract. And buried inside almost every lease are clauses that will directly affect your life: early termination fees (sometimes two or three months' rent), the notice period required to not auto-renew, restrictions on guests or pets, and what happens if a roommate leaves.

Read every page. If something is unclear, ask for clarification in writing before you sign. If the landlord pressures you to sign immediately without time to read, consider that a red flag.`,
      },
      {
        heading: '2. Ignoring the sublease clause',
        body: `Many ASU students do internships, study abroad, or summer programs that take them away from Tempe for weeks or months at a time. If your lease doesn't allow subleasing — or allows it only with landlord approval — you could be stuck paying rent on an empty apartment.

Before signing, look specifically for the sublease policy. If you anticipate needing to sublet, negotiate this into the lease up front or choose a landlord whose standard lease permits it.`,
      },
      {
        heading: '3. Not documenting move-in condition',
        body: `Security deposit disputes are one of the most common landlord-tenant conflicts, and the outcome almost always comes down to documentation. If you didn't photograph and note every scuff, stain, and door that didn't close right when you moved in, you may be blamed for damage that was already there.

On your first day in the unit, spend 20 minutes photographing every room, every wall, every appliance. Email the photos to your landlord immediately as a timestamped record. This one step saves most deposit disputes before they start.`,
      },
      {
        heading: '4. Misunderstanding "all-inclusive" rent',
        body: `"Utilities included" is not always what it sounds like. Some landlords include water but not electricity. Others include internet at a shared speed that's unusable during finals. A few include utilities only up to a capped dollar amount — and charge you the overage.

Ask for the exact list of what is and isn't included, in writing. Then verify with the prior tenants if possible.`,
      },
      {
        heading: '5. Not giving proper move-out notice',
        body: `Most leases require 30 to 60 days written notice before move-out — even if your lease has a fixed end date. Miss this window and you may be charged an extra month of rent, or your lease may auto-renew for another term entirely.

Put a reminder in your phone for the correct notice date the day you sign your lease. It takes ten seconds and can save you hundreds of dollars.`,
      },
    ],
  },
  'tempe-neighborhoods-ranked': {
    sections: [
      {
        body: `Tempe is a genuinely great city for students — compact, walkable in the right areas, connected by light rail, and dense with the restaurants, coffee shops, and nightlife that make off-campus life worth living. But "near ASU" covers a wide range of experiences, and the right neighborhood depends heavily on what you're optimizing for.

Here's a frank breakdown of the most popular areas, ranked and assessed across the metrics that actually matter for a student.`,
      },
      {
        heading: '1. University Area (Mill Ave corridor) — Best for walkability',
        body: `The gold standard for ASU proximity. Most addresses here are a 5–15 minute walk from the main campus, and Mill Avenue itself is a hub of student life — bars, coffee shops, restaurants, and the Saturday Farmers Market.

The downside is price: this is among the most expensive rental territory in Tempe, with studios starting near $1,400/month and 1-bedrooms pushing $1,700+. Parking is a real challenge and an added cost. If you don't have a car and prioritize walking over savings, this is your neighborhood.`,
      },
      {
        heading: '2. South Tempe / Guadalupe Road area — Best for value',
        body: `A 10–20 minute bike ride or short Lyft from campus, South Tempe offers meaningfully lower rents than the Mill Ave corridor — often 15–25% cheaper for comparable square footage. The neighborhoods here tend to be quieter, with more single-family homes and smaller complexes.

It's a good fit for upperclassmen who want more space, a dedicated parking spot, and a bit of distance from campus noise. The trade-off is that you'll rely more on a car or bike than your feet.`,
      },
      {
        heading: '3. Apache Junction / East Mesa border — Best for space and price',
        body: `The furthest from campus on this list, but also the cheapest. Students willing to commute 20–30 minutes (car or bus) can find significantly more space for their dollar — 2-bedroom apartments in the $1,100–1,300/month range are realistic.

This area works best for students who have cars, prefer a quieter environment, and don't need to be on campus every day. It's less ideal for freshmen or students with late labs or evening classes who don't want to be driving back late.`,
      },
      {
        heading: '4. Downtown Tempe / light rail adjacent — Best for transit riders',
        body: `If you rely on public transportation, the apartments near Tempe's light rail stops are a strong option. The light rail connects directly to the main ASU campus and runs frequently enough for daily use.

Prices here are mid-range — cheaper than Mill Ave, pricier than South Tempe — and the neighborhood has improved significantly in recent years with new development and improved walkability. A solid middle-ground option.`,
      },
      {
        heading: 'The honest recommendation',
        body: `There's no single best neighborhood for every student. If we had to give one piece of advice: choose the area that minimizes your daily friction for the activities you actually do most.

If you're on campus every day for classes and labs, proximity wins. If you work remotely and only need to be on campus twice a week, optimizing for price and space makes more sense.

HomeHive listings include verified distance-to-campus, so you can filter by exactly how far you're willing to live. Start there, and let the specific listings guide the rest of your decision.`,
      },
    ],
  },
}


/*
 * Takeaways and FAQs did not exist when these three were written. They are the
 * fields answer engines quote, and the source of FAQPage structured data, so
 * they are backfilled here rather than left empty.
 */
const LEGACY_EXTRAS: Record<string, Pick<ArticleBody, 'lede' | 'takeaways' | 'faqs' | 'related'>> = {
  'fall-2026-asu-housing-guide': {
    lede: 'Moving off campus at ASU means taking on four decisions the dorm made for you — term length, utilities, furniture, and who you live with. This guide covers all four in the order they actually arrive.',
    takeaways: [
      'Serious browsing for an August move-in near ASU should start in January; the best inventory near the Tempe campus is typically claimed by February or March.',
      'Budget 25–35% above the advertised rent to cover utilities, renters insurance, parking, and internet.',
      'Summer air conditioning in a Tempe rental commonly runs $80–150 per month, and is the single most underestimated cost for first-time off-campus students.',
      'Most student leases near ASU are joint and several, meaning each tenant is legally responsible for the entire rent, not just their share.',
    ],
    faqs: [
      {
        q: 'When should ASU students start looking for off-campus housing for fall?',
        a: 'Start browsing seriously in January for an August move-in. The most desirable units within walking distance of the Tempe campus are usually leased by February or March, so a search that begins in June is competing for leftover inventory.',
      },
      {
        q: 'How much does off-campus housing near ASU cost per month?',
        a: 'Rent is the largest piece but not the whole number. Plan for utilities, renters insurance (typically $12–20 per month), parking if it is not included ($50–150 per month), and internet on top of the advertised rent.',
      },
      {
        q: 'Is living off campus cheaper than ASU dorms?',
        a: 'Often yes on a per-month basis, particularly in a shared house. The comparison is only fair once you add utilities, furniture, parking, and a 12-month term against the dorm 9-month all-inclusive rate.',
      },
    ],
    related: ['asu-off-campus-housing-cost-breakdown-2027', 'asu-apartment-tour-checklist', 'tempe-neighborhoods-ranked'],
  },
  'lease-mistakes-asu-students': {
    lede: 'Most student lease regret traces back to five specific mistakes, and all five are made before signing — which means all five are avoidable in an afternoon.',
    takeaways: [
      'A joint and several lease makes you liable for your roommates unpaid rent, not only your own share.',
      'Verbal promises from a landlord or leasing agent are effectively unenforceable. If a repair or concession is not written into the lease, assume it will not happen.',
      'Read the early termination and subletting clauses before signing — they determine your options if you graduate, transfer, or study abroad mid-lease.',
      'Document the unit condition with timestamped photos on move-in day. That record is what protects your security deposit at move-out.',
    ],
    faqs: [
      {
        q: 'What does joint and several liability mean on a student lease?',
        a: 'It means every tenant who signed is responsible for the full rent. If one roommate stops paying or moves out, the landlord can pursue the remaining tenants for the entire amount rather than only that roommate share.',
      },
      {
        q: 'Can I get out of a student lease early in Arizona?',
        a: 'Only by the route your lease provides — an early termination clause with a stated buyout, a landlord-approved sublease, or an assignment. Arizona law does not give students a general right to break a lease because they are leaving school.',
      },
      {
        q: 'Should I take photos before moving into a student rental?',
        a: 'Yes. Photograph every room, appliance, and existing mark before you move anything in, and keep the timestamps. It is the most effective protection against deposit deductions for pre-existing damage.',
      },
    ],
    related: ['asu-security-deposit-arizona-law', 'asu-apartment-tour-checklist', 'asu-sublease-vs-lease-takeover'],
  },
  'tempe-neighborhoods-ranked': {
    lede: 'The neighborhoods around ASU Tempe differ more in price and character over two miles than most cities manage over twenty. Here is the frank ranking.',
    takeaways: [
      'Proximity to the Tempe campus is the single largest driver of rent near ASU; each additional mile out reliably reduces monthly rent.',
      'Mill Avenue offers the shortest walk and the most nightlife, and prices accordingly — it is the most expensive student area per bedroom.',
      'South Tempe trades walkability for space and quiet, and suits graduate students and anyone with a car.',
      'The light rail corridor lets students reach campus quickly from neighborhoods priced well below the campus-adjacent streets.',
    ],
    faqs: [
      {
        q: 'What is the best neighborhood for ASU students in Tempe?',
        a: 'It depends which trade you want to make. Mill Avenue and the streets immediately north of campus are best for walkability and social life, South Tempe for quiet and space, and the light rail corridor for the lowest rent with a short commute.',
      },
      {
        q: 'Is Mill Avenue a good place to live as an ASU student?',
        a: 'It is the most convenient and the most expensive, with the shortest walk to campus and the most noise. It suits students who want to be at the center of campus life and can absorb the rent premium.',
      },
      {
        q: 'How far from ASU is too far to live?',
        a: 'Without a car, stay inside the walk, bike, or light rail radius — roughly two miles, or close to a station. With a car, the practical limit is set by parking on campus rather than by distance.',
      },
    ],
    related: ['walk-to-asu-tempe-campus-apartments', 'asu-light-rail-apartments-guide', 'cheapest-apartments-near-asu-tempe'],
  },
}

export const LEGACY_BODIES: Record<string, ArticleBody> = Object.fromEntries(
  Object.entries(STANDARD_CONTENT).map(([slug, { sections }]) => [
    slug,
    { ...LEGACY_EXTRAS[slug], blocks: legacyToBlocks(sections) },
  ])
)
