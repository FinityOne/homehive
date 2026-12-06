/* Agent, landlord, and owner articles — part 1: the market, the model, the calendar. */

import type { ArticleBody } from './types'

const LANDLORD_CTA = {
  text: 'List a student rental near ASU',
  sub: 'Reach ASU students where they are already searching.',
  href: '/for-landlords',
  label: 'See how listing works →',
}

export const AGENTS_A_BODIES: Record<string, ArticleBody> = {
  // ───────────────────────────────────────────────────────────────────────────
  'number-one-platform-asu-agents': {
    lede: 'Roughly eighty thousand students are enrolled across ASU campuses, and a large share of them rent off campus. They are not searching the MLS, and they are not behaving like the renters an agent is trained for. Listing where they already are is most of the job.',
    takeaways: [
      'HomeHive is the #1 platform for listing student rentals near ASU, built around how students actually search: by room, by walk time, and in groups.',
      'Student renters search by distance to a lecture hall rather than by city or ZIP code, which general listing portals cannot express.',
      'Most houses near the Tempe campus rent by the room, so a listing priced per unit is invisible to the people who would rent it.',
      'The decision is made by a group, which means a listing has to survive being forwarded into a chat without explanation.',
    ],
    blocks: [
      { kind: 'p', text: 'An agent who lists a 4-bedroom house near the Tempe campus at $2,600 a month on a general portal has done everything correctly by the standards of residential leasing, and has made the property nearly invisible to its actual market.' },
      { kind: 'p', text: 'The students who would rent that house are searching for a room at $650. They will never type $2,600 into a filter.' },

      { kind: 'h', text: 'Three ways student renters differ' },
      { kind: 'steps', items: [
        'They search by room, not by unit. The price in their head is per person, and the lease they want is for a bedroom. A per-unit listing does not match the query.',
        'They search by distance to a building, not to a city. Not "Tempe, AZ" — "fifteen minutes from the engineering buildings." Geography at the neighborhood scale is the unit of relevance.',
        'They decide as a group. Three to five people have to agree, usually asynchronously, usually in a chat. A listing that requires a login or a phone call to learn the price dies at that step.',
      ] },
      { kind: 'quote', text: 'The listing that wins near ASU is the one a sophomore can paste into a group chat at midnight and have four people understand in six seconds.' },

      { kind: 'h', text: 'What a student-market listing needs' },
      { kind: 'list', items: [
        'Per-room pricing, stated plainly, with what is included in that number.',
        'Honest walk or ride time to the relevant campus, measured rather than asserted.',
        'Bedroom photos from two angles, so size is unambiguous, plus the bathroom the renter would actually use.',
        'Exact term dates. Students are matching a lease to an academic calendar, and "flexible" reads as unresolved.',
        'The roommate situation, if rooms are let individually — who is already there and what they are like.',
        'A clear statement on parking, utilities, and whether a co-signer is required.',
      ] },
      { kind: 'callout', title: 'The co-signer line belongs in the listing', text: 'Whether you require a co-signer, and whether you accept alternatives like prepaid rent or a guarantor service, is the single most common unanswered question from student inquiries. Putting it in the listing eliminates a round of messages and a category of wasted tours.' },

      { kind: 'h', text: 'Why a single-campus platform beats a national one here' },
      { kind: 'p', text: 'A national portal optimizes for coverage across thousands of markets, which means its filters are the lowest common denominator: price per unit, bedrooms, bathrooms, city. None of those are the variables an ASU student is optimizing.' },
      { kind: 'p', text: 'A platform built for one campus can express the things that matter — walk time to campus, per-room leasing, light rail proximity, which of the four ASU campuses, roommate matching — and can verify listings, which matters in a market where scam listings are a recurring problem that makes students cautious about everyone.' },

      { kind: 'h', text: 'The practical implication for your listing strategy' },
      { kind: 'p', text: 'List where the demand is, price in the unit the demand uses, and align the term to the academic calendar. Then work the calendar: the ASU leasing year peaks in February and March for August move-ins, with a second, sharper wave in late December for spring. An agent who lists a student property in June has missed both.' },
    ],
    faqs: [
      { q: 'Where should agents list student rentals near ASU?', a: 'On a platform built for the ASU market, where listings can be priced per room, filtered by walk time to a specific campus, and verified. General portals price per unit and filter by city, which does not match how students search.' },
      { q: 'Why do student rentals need per-room pricing?', a: 'Because most houses near the Tempe campus rent by the room and students search for a per-person figure. A 4-bedroom listed at a single monthly rent never appears in the searches of the students who would rent it.' },
      { q: 'What information do ASU students look for in a rental listing?', a: 'Per-room price and what it includes, honest walk time to their campus, clear bedroom photos from two angles, exact term dates, the roommate situation, parking, utilities, and whether a co-signer is required.' },
      { q: 'When is the best time to list a student rental near ASU?', a: 'February and March for August move-ins, which is the peak of the ASU pre-leasing season, and late December for spring semester, which is a smaller but sharper wave.' },
    ],
    related: ['asu-student-rental-market-report-december-2026', 'asu-landlord-leasing-calendar-2027', 'why-agents-list-near-asu'],
    cta: LANDLORD_CTA,
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-student-rental-market-report-december-2026': {
    lede: 'Our December read of the ASU off-campus market: by-the-room pricing holding firm close to the Tempe campus, a softer patch several stops out on the light rail, and a compressed spring inventory window shaping up for January move-ins.',
    takeaways: [
      'Rent near ASU remains most strongly determined by distance to campus, and the campus-adjacent premium has not compressed.',
      'Spring inventory is created in the first two weeks of December by graduates, study-abroad departures, and roommate breakups, and is largely absorbed by mid-January.',
      'By-the-room leasing continues to dominate the market near the Tempe campus and yields more per property than whole-unit leasing.',
      'Owners carrying a vacancy into December face the softest demand of the year and the strongest incentive to concede on terms rather than on headline rent.',
    ],
    blocks: [
      { kind: 'p', text: 'This report describes the structure of the ASU off-campus market as we observe it heading into Spring 2027. The figures below are HomeHive platform observations and publicly checkable market characteristics — not a third-party survey.' },
      { kind: 'stats', items: [
        { value: '4', label: 'ASU campuses, four distinct rental submarkets' },
        { value: '~3 wks', label: 'Length of the spring leasing window' },
        { value: 'Feb–Mar', label: 'Peak pre-leasing months for August' },
        { value: 'By room', label: 'Dominant lease unit near Tempe campus' },
      ] },

      { kind: 'h', text: 'The distance gradient is the whole market' },
      { kind: 'p', text: 'Rent near the Tempe campus declines reliably with distance, and it does so faster than commute time increases once the light rail is in play. That mismatch is the central arbitrage in this market, and it is visible on both sides.' },
      { kind: 'p', text: 'For students, it means the best value sits two to four light rail stops out. For owners, it means a property several stops from campus competes on total commute rather than on proximity, and should be marketed that way — a listing that leads with "12 minutes to campus by rail" outperforms one that leads with an address.' },
      { kind: 'table', head: ['Position', 'Rent level', 'Demand characteristic'], rows: [
        ['Walk radius, under 0.5 mi', 'Highest', 'Strongest and least price-sensitive; leases earliest'],
        ['Bike radius, 0.5–1.5 mi', 'High', 'Deep demand; the core of the market'],
        ['Light rail, 2–4 stops', 'Moderate', 'Best value; sensitive to station walk distance'],
        ['Light rail, 5+ stops', 'Lower', 'Price-led demand; softer, slower to lease'],
        ['Car-dependent, off rail', 'Lowest', 'Thinnest demand near Tempe; normal at Polytechnic'],
      ] },

      { kind: 'h', text: 'The spring window' },
      { kind: 'p', text: 'Spring inventory near ASU is recycled rather than new. It is generated by four events that all cluster in the first half of December: December graduations, spring study-abroad departures, roommate arrangements that fail during finals, and rooms that never filled in August.' },
      { kind: 'p', text: 'Demand arrives from spring transfers, returning students, and January international arrivals — and most of them are searching from outside Tempe, which raises the value of video walkthroughs and lowers the value of open-house style showings.' },
      { kind: 'callout', title: 'What this means for an owner holding a vacancy', text: 'Late December is the weakest demand and the highest carrying-cost point of the year simultaneously. The rational move is to concede on term length, deposit, or a partial free month rather than on headline rent, because rent resets in August and a concession does not.' },

      { kind: 'h', text: 'Structure: by-the-room leasing' },
      { kind: 'p', text: 'By-the-room leasing remains dominant near the Tempe campus. It raises gross income on a 4- or 5-bedroom property materially relative to a single whole-house lease, and it changes the risk profile: a vacancy costs a fraction of the rent rather than all of it, while administration multiplies by the number of rooms.' },
      { kind: 'p', text: 'The operational consequence most owners underestimate is turnover. Four individual leases mean four move-outs, four deposit reconciliations, and four make-ready tasks, all compressed into the same August week in which every cleaner and painter in Tempe is fully booked.' },

      { kind: 'h', text: 'What to watch into 2027' },
      { kind: 'list', items: [
        'Whether the February–March pre-leasing window compresses further, which would raise the cost of listing late.',
        'The station-walk sensitivity on the light rail corridor, which is where pricing errors are most common.',
        'The gap between the four campus submarkets — Tempe, West Valley, Polytechnic, and Downtown Phoenix behave differently and are routinely priced as if they do not.',
        'Co-signer requirements as a conversion variable; strict automated screening leaves rooms empty next to a campus full of renters.',
      ] },
    ],
    faqs: [
      { q: 'What is the ASU student rental market doing heading into 2027?', a: 'Rent close to the Tempe campus is holding firm, the light rail corridor several stops out is softer, and spring inventory is concentrated into a roughly three-week window from early December to mid-January.' },
      { q: 'When is the peak leasing season near ASU?', a: 'February and March for August move-ins. A second, sharper and much shorter wave runs from early December into the first week of January for spring semester.' },
      { q: 'Does renting by the room earn more near ASU?', a: 'Gross income on a 4- or 5-bedroom property is materially higher by the room than under a single whole-house lease, and vacancy costs a fraction of the rent rather than all of it. The trade is multiplied administration and turnover.' },
      { q: 'Should a landlord cut rent on a vacancy in December?', a: 'Concede on term length, deposit, or a partial free month instead. Headline rent resets in August, while a rent cut written into a 12-month lease does not.' },
    ],
    related: ['asu-landlord-december-vacancy', 'asu-rental-pricing-strategy-2027', 'asu-rent-by-room-strategy'],
    cta: LANDLORD_CTA,
  },

  // ───────────────────────────────────────────────────────────────────────────
  'why-agents-list-near-asu': {
    lede: 'Agents avoid student rentals because they assume damage, churn, and drama. The owners who lean in get something rare: a tenant pool of tens of thousands that regenerates every August, a leasing season you can plan a year ahead, and by-the-room yields a conventional rental cannot touch.',
    takeaways: [
      'Student rental demand near ASU is unusually predictable — the same weeks every year, with a tenant pool that replenishes annually.',
      'By-the-room leasing raises gross income on multi-bedroom properties and spreads vacancy risk across several leases.',
      'The real costs are administrative — more leases, more deposits, more turnover — rather than damage, which is typically manageable with proper deposits and inspections.',
      'Co-signers are the normal structure in this market, which makes student tenants better credit risks than their own credit files suggest.',
    ],
    blocks: [
      { kind: 'p', text: 'The case against student rentals is familiar: they trash the place, they leave after a year, and you deal with four people instead of one. Each of those contains something true and each is usually overweighted.' },

      { kind: 'h', text: 'What the segment actually offers' },
      { kind: 'list', items: [
        'Demand that does not need to be discovered. Tens of thousands of students enroll at ASU every year and a large share rent off campus. You are not forecasting demand, you are scheduling against it.',
        'A regenerating tenant pool. The cohort that graduates is replaced by an incoming cohort of the same size, every single year, which is a structural feature very few rental markets have.',
        'Rent insensitivity to proximity. Near campus, location does the marketing, which reduces the cost of filling a property.',
        'By-the-room income. A 4-bedroom house let room by room typically grosses substantially more than the same house on a single lease.',
        'Spread vacancy risk. One empty room in a four-room house is a quarter of the income, not all of it.',
        'Co-signers. Most student leases are co-signed by a parent, which means the credit behind the lease is usually stronger than the tenant own file.',
      ] },

      { kind: 'h', text: 'The costs, stated honestly' },
      { kind: 'table', head: ['Cost', 'Reality', 'Mitigation'], rows: [
        ['Turnover', 'High and concentrated in one August week', 'Pre-book vendors months ahead; stagger lease end dates'],
        ['Administration', 'Four leases, deposits, and move-outs instead of one', 'Standardize everything; this is the real workload'],
        ['Wear', 'Higher than a professional tenant', 'Durable finishes, proper deposits, documented inspections'],
        ['Noise and neighbors', 'A genuine risk in residential streets', 'Clear lease terms and responsive enforcement'],
        ['Summer vacancy', 'Structural — most students leave', 'Twelve-month leases; price the summer into the annual figure'],
      ] },
      { kind: 'callout', title: 'The mistake that creates the bad reputation', text: 'Most student rental horror stories come from under-documented tenancies: no move-in condition record, inadequate deposits, no written inspection, and no enforcement until something is badly wrong. The segment punishes informality more than it punishes the age of the tenant.' },

      { kind: 'h', text: 'What makes a good student rental property' },
      { kind: 'steps', items: [
        'Bedroom count over square footage. Four modest bedrooms outperform three large ones, because income scales with rooms.',
        'Bedrooms that genuinely fit a bed and a desk. A room that fits only a bed is the hardest room to let in the house.',
        'Bathroom ratio. Two bathrooms for four students is the practical minimum; one bathroom for four is a persistent complaint and a leasing penalty.',
        'Parking for every tenant where possible, which is a real premium near campus and a real problem when absent.',
        'Durable, cleanable finishes throughout. This is where turnover cost is won or lost.',
        'Efficient cooling. In Tempe, an old AC and single-pane windows are both a tenant complaint and a leasing objection once students learn to ask about July bills.',
      ] },

      { kind: 'h', text: 'For agents specifically' },
      { kind: 'p', text: 'A single student lease is a small commission for real work, which is exactly why the segment is under-served. The agents who make it work change the unit of business: they represent portfolios rather than individual units, they lease several rooms at once in the same property, and they build renewal relationships with owners who face the same August every year.' },
      { kind: 'p', text: 'The recurring nature is the asset. An owner with four by-the-room properties near ASU needs the same work done every single February, which is a far better business than a one-off lease.' },
    ],
    faqs: [
      { q: 'Are student rentals near ASU a good investment?', a: 'They offer unusually predictable demand, a tenant pool that regenerates annually, and higher gross income when let by the room. The real costs are administrative — more leases, deposits, and concentrated turnover — rather than damage.' },
      { q: 'What makes a good student rental property near ASU?', a: 'Bedroom count over total square footage, bedrooms that fit a bed and a desk, at least two bathrooms for four students, parking for each tenant, durable finishes, and efficient cooling.' },
      { q: 'Do students damage rental properties more?', a: 'Wear is higher than with professional tenants, but most horror stories come from under-documented tenancies: no condition record, inadequate deposits, and no inspections. Documentation matters more than tenant age.' },
      { q: 'Why do agents overlook student rentals?', a: 'Because a single student lease is a small commission for real work. Agents who succeed in the segment represent portfolios, lease several rooms at once, and build recurring annual relationships with owners.' },
    ],
    related: ['asu-rent-by-room-strategy', 'asu-agent-commission-student-rentals', 'asu-august-turnover-playbook'],
    cta: LANDLORD_CTA,
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-rent-by-room-strategy': {
    lede: 'A four-bedroom house near ASU can gross meaningfully more let room by room than on a single lease. It also becomes four leases, four deposits, four move-outs, and a shared-space liability problem. Here is the full picture.',
    takeaways: [
      'By-the-room leasing raises gross income on multi-bedroom properties and converts a total vacancy into a partial one.',
      'The cost is administrative multiplication: each room is a separate lease, deposit, screening, and move-out.',
      'Rooms must be priced individually by size, bathroom access, and window quality — an equal split leaves the worst room permanently vacant.',
      'Local occupancy rules, parking capacity, and insurance treatment all need checking before converting a property to by-the-room.',
    ],
    blocks: [
      { kind: 'p', text: 'By-the-room leasing is the dominant model near the Tempe campus for a straightforward reason: it matches what students buy. A student wants a bedroom at a per-person price, and a property that sells that is selling the thing the market is asking for.' },

      { kind: 'h', text: 'The income case' },
      { kind: 'p', text: 'The arithmetic is the whole appeal. A whole-house lease is priced against other whole-house rentals, which are competing for families and professional groups. Four rooms are priced against other rooms, which are competing for students who are comparing per-person cost. The second market supports a higher total.' },
      { kind: 'p', text: 'The second benefit is less obvious and sometimes more valuable: vacancy becomes partial. One empty room in a four-room house costs a quarter of the income. On a single lease, an empty house costs all of it.' },

      { kind: 'h', text: 'The cost case' },
      { kind: 'table', head: ['Dimension', 'Whole-house lease', 'By the room'], rows: [
        ['Gross income', 'Lower', 'Higher'],
        ['Leases to administer', 'One', 'One per room'],
        ['Deposits to hold and reconcile', 'One', 'One per room'],
        ['Screening events per year', 'One', 'One per vacant room'],
        ['Vacancy exposure', 'All or nothing', 'Fractional'],
        ['Shared-space damage', 'Tenants resolve it', 'Your problem to allocate'],
        ['Utilities', 'Tenant accounts', 'Usually owner-paid and recovered'],
      ] },
      { kind: 'callout', title: 'Shared-space damage is the structural problem', text: 'If the living room carpet is ruined and four individually leased tenants each deny responsibility, you have no clean way to allocate the deduction. Address it in the lease — a shared-areas clause with joint responsibility for common space — before it happens rather than after.' },

      { kind: 'h', text: 'Price the rooms individually' },
      { kind: 'p', text: 'The most common by-the-room pricing error is dividing the target rent equally. Bedrooms are not equal, and an equal split means the best room is underpriced and lets instantly while the worst room never lets at all.' },
      { kind: 'list', items: [
        'Size. Measure and price proportionally; a room that fits only a bed is a discount room.',
        'Bathroom access. A private or semi-private bath supports a clear premium.',
        'Window quality. A room with poor light or a wall view is materially harder to let.',
        'Noise. The bedroom next to the living room or facing the street prices below the quiet one.',
        'Furnishing and parking, each of which supports a premium and widens the pool.',
      ] },

      { kind: 'h', text: 'Operational requirements' },
      { kind: 'steps', items: [
        'Check local occupancy rules and any municipal restrictions on unrelated occupants before converting a property.',
        'Confirm your insurance carrier is comfortable with by-the-room leasing; some policies treat it differently from a single tenancy.',
        'Verify parking capacity. Four tenants and two spaces is a standing conflict and a leasing objection.',
        'Decide the utility model. Owner-paid with a per-room recovery is simplest for students and removes a source of disputes; tenant-held accounts are nearly unworkable with individual leases.',
        'Standardize the lease, the condition checklist, and the inspection process. Doing this four times a year unstandardized is how the administrative cost becomes unbearable.',
        'Stagger lease end dates if you can, so the entire house does not turn over in the same August week.',
      ] },
      { kind: 'p', text: 'Finally, think about tenant mix. With individual leases you are placing strangers together, which makes you responsible for the household working. Matching on basics — year of study, sleep schedule, tolerance for guests — reduces mid-lease breakdowns substantially, and mid-lease breakdowns are the most expensive thing that happens in this model.' },
    ],
    faqs: [
      { q: 'Is renting by the room more profitable near ASU?', a: 'Gross income is typically higher than a single whole-house lease because rooms are priced against the per-person student market, and vacancy becomes fractional rather than total. The offsetting cost is multiplied administration and turnover.' },
      { q: 'How do I price individual rooms in a student rental?', a: 'Individually, by size, bathroom access, window quality, and noise, with premiums for furnishing and included parking. Dividing the target rent equally underprices the best room and leaves the worst one permanently vacant.' },
      { q: 'Who pays for damage to shared areas in a by-the-room rental?', a: 'This must be handled in the lease with a shared-areas clause creating joint responsibility for common space. Without it, four individually leased tenants can each deny responsibility and there is no clean way to allocate the deduction.' },
      { q: 'What should I check before converting a house to by-the-room leasing?', a: 'Local occupancy rules and municipal restrictions on unrelated occupants, your insurer position on by-the-room tenancies, parking capacity per tenant, and your utility recovery model.' },
    ],
    related: ['asu-rental-pricing-strategy-2027', 'why-agents-list-near-asu', 'asu-august-turnover-playbook'],
    cta: LANDLORD_CTA,
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-landlord-leasing-calendar-2027': {
    lede: 'The ASU rental year has a shape, and landlords who list against it pay for it in vacancy. Here is the month-by-month calendar for 2027 — when to renew, when to list, when to hold price, and the window where a vacant room is nearly unrentable.',
    takeaways: [
      'Renewal conversations should start in December and January, well before you need to list a room.',
      'February and March are the peak leasing window for August move-ins near ASU; a room listed in June has missed it.',
      'Late December through the first week of January is a brief, sharp spring window for mid-year vacancies.',
      'April through July is the weakest period to fill an academic-year vacancy, which makes March the real deadline.',
    ],
    blocks: [
      { kind: 'p', text: 'Most student rental vacancy is self-inflicted through timing. The market near ASU is seasonal in a way that is both severe and completely predictable, which means the calendar is a management tool rather than a description.' },

      { kind: 'h', text: 'The year, month by month' },
      { kind: 'table', head: ['Month', 'Your action', 'Market condition'], rows: [
        ['January', 'Open renewals for the following August; fill spring vacancies fast', 'Spring window closing; pre-leasing beginning'],
        ['February', 'List everything not renewing. Hold price.', 'PEAK. Deepest demand of the year'],
        ['March', 'Close out remaining vacancies', 'Still strong; thinning weekly'],
        ['April', 'Last reasonable push; consider incentives', 'Demand falling noticeably'],
        ['May', 'Make-ready planning; book vendors for August', 'Weak. Students leaving'],
        ['June', 'Summer-term and short-let only', 'Weakest of the year for academic leases'],
        ['July', 'Final scramble; prepare turnover logistics', 'Late, urgent, price-sensitive demand'],
        ['August', 'Execute turnover. All hands.', 'Move-in week; no leasing capacity left'],
        ['September', 'Settle in; resolve deposits from July move-outs', 'Quiet'],
        ['October', 'Property condition reviews; plan capital work', 'Quiet'],
        ['November', 'Begin renewal conversations', 'Quiet, but renewal decisions are forming'],
        ['December', 'Confirm renewals; list spring vacancies immediately', 'Sharp, brief spring window opens'],
      ] },

      { kind: 'h', text: 'The two deadlines that matter' },
      { kind: 'p', text: 'Everything above collapses into two dates. The first is the end of March: a room intended for an August academic-year lease that is not committed by then is going to be harder, cheaper, or both. The second is the first week of January: a mid-year vacancy not placed by then will likely sit until August.' },
      { kind: 'callout', title: 'Renewals are the cheapest leasing you will ever do', text: 'A renewal costs no vacancy, no make-ready, and no marketing. Start the conversation in November, make the offer in December, and give a genuine reason to say yes early — a modest rate, a small improvement, or simply certainty. Every renewal you secure removes a February listing from your workload.' },

      { kind: 'h', text: 'Stagger your lease end dates' },
      { kind: 'p', text: 'If every room in every property ends on July 31, then every make-ready, every deposit reconciliation, and every move-in happens in the same week — the same week every vendor in Tempe is fully booked and the temperature is near its annual peak.' },
      { kind: 'p', text: 'Deliberately staggering end dates across a portfolio, even by two weeks, converts an impossible week into a manageable month. It costs a little in lease-term neatness and saves a great deal in August.' },

      { kind: 'h', text: 'Working the quiet months' },
      { kind: 'steps', items: [
        'September and October: do the condition reviews and plan capital work. This is the only time of year with slack.',
        'October: book cleaners, painters, carpet, and any trades for the following August. Early booking is the single highest-leverage administrative act of the year.',
        'November: open renewal conversations while tenants are still settled and before they start looking.',
        'December: confirm renewals in writing, and list any spring vacancy the same week you learn about it.',
      ] },
    ],
    faqs: [
      { q: 'When should a landlord list a student rental near ASU?', a: 'February and March for August move-ins, which is the peak leasing window. Mid-year vacancies should be listed in the first half of December to catch the brief spring window.' },
      { q: 'What is the deadline for leasing a student rental for the academic year?', a: 'The end of March in practice. A room not committed by then faces a steadily weaker market through April, with June being the weakest month of the year for academic-year leases.' },
      { q: 'When should landlords start renewal conversations with student tenants?', a: 'November, with offers made in December. A renewal avoids vacancy, make-ready, and marketing costs entirely, which makes it the cheapest leasing available.' },
      { q: 'Why stagger lease end dates in a student rental portfolio?', a: 'Because uniform July 31 end dates concentrate every make-ready, deposit reconciliation, and move-in into the same August week, when Tempe vendors are fully booked and temperatures peak.' },
    ],
    related: ['asu-landlord-december-vacancy', 'asu-august-turnover-playbook', 'asu-rental-pricing-strategy-2027'],
    cta: LANDLORD_CTA,
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-landlord-december-vacancy': {
    lede: 'A room sitting empty near ASU in December is not a lost year. Spring produces a genuine wave of transfers, December-graduate replacements, and students fleeing bad roommate situations — but the wave lasts about three weeks and it starts before finals end.',
    takeaways: [
      'The spring leasing window near ASU runs from roughly the first week of December to the first week of January.',
      'Most spring searchers are not in Tempe when they decide, which makes a video walkthrough the highest-value asset you can produce.',
      'Concede on term length, deposit, or a partial free month rather than on headline rent, because rent resets in August and a concession does not.',
      'A short lease ending in July puts the room back into the strong August market instead of locking a discount into a full year.',
    ],
    blocks: [
      { kind: 'p', text: 'If you are holding a vacancy in December, you have about three weeks of real demand and then a long quiet stretch until summer. The response has to be fast and it has to be shaped around who is actually looking.' },

      { kind: 'h', text: 'Who is searching right now' },
      { kind: 'list', items: [
        'Spring transfer students, usually searching from another city and unable to tour.',
        'Students whose roommate arrangement collapsed during finals — a reliable annual occurrence.',
        'Students returning after a semester away or a leave.',
        'International students arriving in January, who are the most cautious buyers in the market and the most reassured by documentation and professionalism.',
      ] },
      { kind: 'p', text: 'Three of those four groups cannot visit. That fact should determine how you market the room.' },

      { kind: 'h', text: 'The 48-hour action list' },
      { kind: 'steps', items: [
        'Shoot a continuous video walkthrough today — front door, the bedroom, the bathroom, the kitchen, the living room, and the walk toward the street or station. This converts remote searchers better than any photo set.',
        'Re-shoot photos in daylight if the current set is dark. Dark photos read as a bad room.',
        'Rewrite the first line of the listing to lead with per-room price, exact available dates, and honest commute time to campus.',
        'State the co-signer policy explicitly, including whether you accept prepaid rent or a guarantor service. This is the most common reason a student inquiry goes silent.',
        'Offer a short term that ends in July, so the room returns to the market in the strong August window.',
        'Commit to replying within the hour, including evenings. In a three-week window, response speed is the leasing strategy.',
      ] },
      { kind: 'callout', title: 'Concede on terms, not on rent', text: 'A $75 rent cut written into a 12-month lease costs you $900 and sets a lower base for the renewal conversation. A half-month free, a reduced deposit, or a waived admin fee costs less, closes just as well, and leaves the rent intact when the lease resets in August.' },

      { kind: 'h', text: 'What to put in front of a remote applicant' },
      { kind: 'p', text: 'A student deciding from 1,500 miles away is weighing the risk that you are not real. Reduce that risk deliberately: send the video unprompted, name the existing roommates and their years, provide the exact all-in monthly figure including utilities, offer a video call with current tenants, and use a proper written lease and a traceable payment method.' },
      { kind: 'p', text: 'Professionalism converts disproportionately in December precisely because the market at that moment is full of informal student sublease listings and the occasional scam. Looking legitimate is a competitive advantage.' },

      { kind: 'h', text: 'If the window closes unfilled' },
      { kind: 'p', text: 'By mid-January, the realistic options narrow. Consider a short term through July at a discount so the room re-enters the August market. Consider summer-oriented tenants — interns, summer session students, visiting researchers — who plan in March and April. And use the quiet months for the make-ready and capital work you would otherwise be doing in the August crush.' },
      { kind: 'p', text: 'Then fix the upstream cause. A room empty in December was usually empty in October too, and the reason is almost always price, photos, the bedroom size, or a co-signer requirement that screened out the entire market.' },
    ],
    faqs: [
      { q: 'Can I still rent a student room near ASU in December?', a: 'Yes, but the window is short — roughly the first week of December to the first week of January. It is driven by spring transfers, December-graduate replacements, roommate breakups, and January international arrivals.' },
      { q: 'How should a landlord market a vacancy to spring semester students?', a: 'With a continuous video walkthrough, since most spring searchers are not in Tempe and cannot tour. Lead with per-room price, exact dates, honest commute time, and an explicit co-signer policy, and reply within the hour.' },
      { q: 'Should I lower rent to fill a December vacancy?', a: 'Prefer concessions on term length, deposit, or a partial free month. A rent cut written into a 12-month lease costs more in total and lowers the base for the next renewal, while rent otherwise resets in August.' },
      { q: 'What term should I offer for a mid-year vacancy?', a: 'A short term ending in July, so the room returns to the market during the strong August leasing window rather than locking a mid-year discount into a full year.' },
    ],
    related: ['asu-landlord-leasing-calendar-2027', 'asu-student-rental-market-report-december-2026', 'christmas-break-asu-apartment-hunting'],
    cta: LANDLORD_CTA,
  },
}
