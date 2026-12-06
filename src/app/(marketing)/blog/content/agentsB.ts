/* Agent, landlord, and owner articles — part 2: screening, pricing, photos, operations. */

import type { ArticleBody } from './types'

const LANDLORD_CTA = {
  text: 'List a student rental near ASU',
  sub: 'Reach ASU students where they are already searching.',
  href: '/for-landlords',
  label: 'See how listing works →',
}

export const AGENTS_B_BODIES: Record<string, ArticleBody> = {
  // ───────────────────────────────────────────────────────────────────────────
  'asu-student-tenant-screening': {
    lede: 'Standard screening criteria reject almost every nineteen-year-old, which is how owners end up with empty rooms next to a campus of tens of thousands of renters. Here is a student-adapted standard that still protects you.',
    takeaways: [
      'No credit history is not bad credit history; screening a student on a thin file rejects the entire market rather than the risky part of it.',
      'Score the co-signer income and credit, and verify enrollment, rather than applying an adult credit threshold to the student.',
      'Accept documented substitutes for a co-signer — prepaid rent, a larger deposit within the Arizona cap, or a guarantor service.',
      'Apply the same written criteria to every applicant, every time; inconsistent screening is where fair housing problems originate.',
    ],
    blocks: [
      { kind: 'p', text: 'Screening exists to answer one question: will the rent arrive. Credit scores are a convenient proxy, and for a twenty-year-old they are a proxy for nothing, because there is no history to score. Applying an adult threshold to a student file does not filter risk, it filters out the market.' },

      { kind: 'h', text: 'A student-adapted standard' },
      { kind: 'steps', items: [
        'Verify enrollment. An enrollment confirmation establishes that the applicant has a reason to be in the area for the full term, which is the main tenure risk.',
        'Score the co-signer, not the student. Income around three times the rent, plus a credit check on the co-signer, is the normal structure in this market and is the substantive protection.',
        'Verify identity and any income the student does have — a job, an assistantship, a stipend, documented family support.',
        'Request one rental or residence reference. A residence hall reference is a legitimate data point for a first-time off-campus renter.',
        'Check eviction and judgment history where lawfully available, which is more predictive for this population than a thin credit file.',
        'Confirm the deposit and first month are available now. This is the most reliable signal in the whole process.',
      ] },
      { kind: 'callout', title: 'Write your criteria down and apply them identically', text: 'A written, consistently applied standard is both the best fair housing protection and the best operational discipline. Inconsistent screening — stricter for some applicants than others — is how an owner creates liability without intending to.' },

      { kind: 'h', text: 'Accept substitutes rather than losing the applicant' },
      { kind: 'p', text: 'A large share of students cannot produce a US co-signer: international students, independent students, students from families without credit. Rejecting all of them leaves rooms empty. The standard substitutes are well established:' },
      { kind: 'table', head: ['Substitute', 'What it protects', 'Watch for'], rows: [
        ['Voluntarily prepaid rent', 'Direct cash protection', 'Prepayment sits outside the Arizona deposit cap; document it clearly'],
        ['Larger security deposit', 'Damage and arrears', 'Arizona caps deposits and non-refundable fees at 1.5 months rent'],
        ['Third-party guarantor service', 'Rent, via the provider', 'Confirm the provider terms and your acceptance criteria'],
        ['Documented funding letter', 'Tenure and ability to pay', 'An assistantship or scholarship letter is strong evidence'],
      ] },

      { kind: 'h', text: 'Fair housing lines you cannot cross' },
      { kind: 'p', text: 'Federal fair housing law prohibits decisions based on race, color, national origin, religion, sex, familial status, or disability, and state or local law may add protected categories. Several specifics come up constantly in student rentals:' },
      { kind: 'list', items: [
        'Assistance animals, including emotional support animals, are a disability accommodation and not pets. No pet rent or pet deposit, and breed and weight limits generally do not apply.',
        'National origin cannot be used against an international applicant. Requiring a US credit history in a way that only international applicants fail is an area to be careful about — accept documented alternatives.',
        'Familial status protections mean you cannot exclude applicants with children, including student parents.',
        'Advertising language matters. Describe the property and the terms, never the person you want living there.',
      ] },

      { kind: 'h', text: 'What actually predicts a good student tenant' },
      { kind: 'p', text: 'In practice, three things: whether the money is available now rather than promised, whether they answered your questions promptly and completely, and whether the reference call produced an unhesitating yes. None of those are on a credit report.' },
      { kind: 'p', text: 'And one structural note — individual by-the-room leases change your risk profile considerably. A non-paying tenant affects one room rather than the whole property, which means you can afford a slightly more accommodating standard on a by-the-room lease than on a whole-house one.' },
    ],
    faqs: [
      { q: 'How should landlords screen student tenants with no credit history?', a: 'Verify enrollment, score the co-signer on income and credit rather than the student, verify identity and any income the student has, request a rental or residence hall reference, check eviction history, and confirm the deposit and first month are available now.' },
      { q: 'What income requirement should apply to a student renter?', a: 'The common standard of roughly three times monthly rent is normally met by the co-signer rather than the student. Documented stipends, assistantships, and part-time income count toward it.' },
      { q: 'What can I accept instead of a co-signer?', a: 'Voluntarily prepaid rent, a larger security deposit within the Arizona cap of one and one-half months rent, a third-party guarantor service, or a documented funding or assistantship letter.' },
      { q: 'What are the fair housing risks in student rental screening?', a: 'Inconsistent application of criteria, treating assistance animals as pets, using national origin or a US-credit-only requirement to exclude international applicants, excluding student parents, and advertising language that describes a desired tenant rather than the property.' },
    ],
    related: ['asu-rent-by-room-strategy', 'asu-student-apartments-no-cosigner', 'asu-pet-friendly-apartments'],
    cta: LANDLORD_CTA,
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-rental-pricing-strategy-2027': {
    lede: 'Student rental pricing has an asymmetry owners underrate. Fifty dollars too high in February does not cost you fifty dollars — it can cost you the season.',
    takeaways: [
      'Overpricing in peak season risks the entire leasing window, while underpricing costs a known, bounded amount.',
      'Comps must be drawn per bedroom and within the same distance band from campus, not per unit across Tempe.',
      'Hold price in February and March; concede on terms rather than rent if a room is still vacant in April.',
      'Price the summer into the annual figure rather than expecting summer demand to materialize.',
    ],
    blocks: [
      { kind: 'p', text: 'Pricing a student rental is not the same problem as pricing a conventional rental, because the demand is seasonal rather than continuous. In a continuous market an overpriced unit sits for three extra weeks. In a seasonal market it can sit for ten months.' },

      { kind: 'h', text: 'The asymmetry' },
      { kind: 'p', text: 'Consider a room that should be $700. Priced at $650, you lose $600 across a year — a real but bounded cost, and the room leases immediately in February. Priced at $750, it may not lease during the February–March window at all, and once that window closes, the realistic outcomes are a deep discount in June or an empty room until the following August.' },
      { kind: 'p', text: 'The error is not symmetric, so your pricing should not be. In peak season, price to lease.' },
      { kind: 'callout', title: 'In peak season, days on market is the metric', text: 'If a room has not generated serious inquiries within about ten days during February, the price is wrong. The market tells you quickly in peak season, and the cost of ignoring it compounds for months.' },

      { kind: 'h', text: 'Build comps correctly' },
      { kind: 'steps', items: [
        'Compare per bedroom, not per unit. A per-unit comparison across different bedroom counts tells you almost nothing about what a room is worth.',
        'Hold the distance band constant. A half-mile difference from the Tempe campus moves price meaningfully, so comps must come from the same ring.',
        'Match bathroom arrangement. Private, semi-private, and shared are three different products at three different prices.',
        'Match the term and start month. An August 12-month lease and a January short term are not comparable.',
        'Note what is included — utilities, parking, furnishing — and adjust rather than ignoring the difference.',
        'Weight listings that actually leased over asking prices that have been sitting. An unaccepted asking price is not evidence.',
      ] },

      { kind: 'h', text: 'The distance gradient' },
      { kind: 'table', head: ['Position relative to Tempe campus', 'Pricing posture'], rows: [
        ['Under 0.5 mi — walk', 'Strongest pricing power; lease earliest; hold firm'],
        ['0.5–1.5 mi — bike', 'Deep demand; price to the middle of the comp cluster'],
        ['Light rail, 2–4 stops', 'Market total commute, not address; sensitive to station walk'],
        ['Light rail, 5+ stops', 'Price-led; lead with the saving and the ride time'],
        ['Off rail, car required', 'Thin near Tempe; normal at Polytechnic, price to that submarket'],
      ] },

      { kind: 'h', text: 'When to hold and when to move' },
      { kind: 'p', text: 'February and March: hold. Demand is deepest and discounting into a strong market is pure lost revenue. April: if a room is still vacant, act, but concede on terms rather than rent — a waived admin fee, a reduced deposit, a half-month free. These cost less than a rent cut and do not reset the base for next year.' },
      { kind: 'p', text: 'June and July: the market is late, urgent, and price-sensitive. Here a genuine rent reduction may be the only lever, and a short term ending the following July is better than a 12-month lease at a discount, because it restores your pricing in the next strong window.' },

      { kind: 'h', text: 'Two things owners get wrong every year' },
      { kind: 'list', items: [
        'Expecting summer demand. Most students leave Tempe in May. Price the full year assuming the summer is covered by a 12-month lease, rather than planning to re-let in June.',
        'Pricing every bedroom in a house identically. The best room is then underpriced and gone in a day, and the worst room never lets. Price rooms individually by size, bath access, light, and noise.',
      ] },
    ],
    faqs: [
      { q: 'How should I price a student rental near ASU?', a: 'From per-bedroom comps within the same distance band from campus, matched on bathroom arrangement, term, start month, and inclusions, weighting rooms that actually leased over asking prices still sitting on the market.' },
      { q: 'Is it worse to overprice or underprice a student rental?', a: 'Overpricing is worse. Underpricing costs a bounded amount across the year, while overpricing in February can cost the entire leasing window and leave the room empty for months.' },
      { q: 'Should I cut rent if a room has not leased by April?', a: 'Concede on terms first — a waived admin fee, a reduced deposit, or a half-month free. These cost less than a rent cut and do not lower the base for the next renewal.' },
      { q: 'Should I price every bedroom in a student house the same?', a: 'No. Price rooms individually by size, bathroom access, window quality, and noise. Identical pricing underprices the best room and leaves the weakest one permanently vacant.' },
    ],
    related: ['asu-rent-by-room-strategy', 'asu-landlord-leasing-calendar-2027', 'asu-student-rental-market-report-december-2026'],
    cta: LANDLORD_CTA,
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-rental-listing-photos-guide': {
    lede: 'Students scroll listings on a phone, usually in a group chat, usually at night. Your first frame has about one second to establish that this room is worth tapping.',
    takeaways: [
      'Lead with the bedroom, not the exterior or the pool — the bedroom is the product being sold in a by-the-room market.',
      'Shoot each bedroom from two opposite corners so its real size cannot be misread.',
      'Include one photo that establishes distance to campus; it is the first question every student has.',
      'A short continuous video walkthrough is the highest-converting asset for the spring and summer windows, when many renters cannot tour.',
    ],
    blocks: [
      { kind: 'p', text: 'A for-sale photoset sells a lifestyle. A student rental photoset answers questions: does a bed and a desk fit, is the bathroom clean, how far is it from campus, who else lives here. Answer those four visually and the inquiry rate takes care of itself.' },

      { kind: 'h', text: 'The ordering that matters' },
      { kind: 'steps', items: [
        'The bedroom being let, wide, from the doorway corner. In a by-the-room listing this is the product. Leading with an exterior shot wastes the only frame most viewers see.',
        'The same bedroom from the opposite corner, which is what makes the size unambiguous.',
        'The bathroom that room uses.',
        'Kitchen, wide.',
        'Living and shared space.',
        'Any other bedrooms, if letting the whole unit.',
        'Exterior or entrance, which establishes that the property is real.',
        'A location frame — the walk to campus, the light rail platform, or a recognizable landmark.',
        'Parking, laundry, and any genuinely relevant amenity, last.',
      ] },
      { kind: 'callout', title: 'Lead with the room you are actually renting', text: 'In a by-the-room market the first photo should be the bedroom on offer. Owners habitually lead with the nicest photo in the set — usually the kitchen or the pool — and it measurably underperforms a plain, well-lit photo of the actual room.' },

      { kind: 'h', text: 'Technical minimums' },
      { kind: 'list', items: [
        'Daylight, with interior lights on as well. Night photos read as a bad room regardless of the room.',
        'Phone level at roughly chest height. Tilting the camera distorts the walls and makes the space hard to read.',
        'Back into a corner for every room shot. Centre-of-room shots make rooms look smaller than they are.',
        'All surfaces cleared, bed made, floor visible. Visible floor is what communicates square footage.',
        'No people, no pets, no personal documents, no mail in frame.',
        'Avoid heavy wide-angle distortion. It converts well and then loses the close when the renter arrives and feels misled.',
      ] },

      { kind: 'h', text: 'What to photograph that nobody does' },
      { kind: 'p', text: 'Three frames consistently differentiate a listing and almost nobody includes them:' },
      { kind: 'table', head: ['Frame', 'Question it answers'], rows: [
        ['The walk or ride to campus', '"How far is it really?"'],
        ['The bedroom with a desk already in it', '"Does my setup fit?"'],
        ['The second bathroom and the laundry', '"What is the shared situation actually like?"'],
      ] },
      { kind: 'p', text: 'The desk frame in particular is worth staging. A room photographed with a bed, a desk, and a chair in place answers the most common student objection before it is raised, and it is the cheapest piece of staging available.' },

      { kind: 'h', text: 'Add the video' },
      { kind: 'p', text: 'One continuous walkthrough, sixty to ninety seconds, vertical, moving slowly: entrance, the bedroom, the closet, the bathroom, kitchen, shared space, and out to the street. No editing, no music.' },
      { kind: 'p', text: 'This matters most in the December–January spring window and in the summer short-let market, when a large share of prospective renters are not in Tempe and cannot tour at all. In those windows, the video is not a nice addition — it is the tour.' },
    ],
    faqs: [
      { q: 'What should the first photo in a student rental listing be?', a: 'The bedroom being let, shot wide from the doorway corner in daylight. In a by-the-room market the bedroom is the product, and leading with an exterior or amenity photo measurably underperforms.' },
      { q: 'How many photos should a student rental listing have?', a: 'Around nine: the bedroom from two opposite corners, its bathroom, the kitchen, shared space, other bedrooms if relevant, the exterior, a location frame, and parking or laundry last.' },
      { q: 'Should I stage a student rental bedroom?', a: 'Yes, minimally — a bed, a desk, and a chair. It answers the most common student objection, which is whether their study setup fits, and it is the cheapest staging available.' },
      { q: 'Is a video walkthrough worth it for a rental listing near ASU?', a: 'Especially in December–January and over the summer, when many prospective renters are not in Tempe and cannot tour. A single continuous sixty to ninety second walkthrough effectively becomes the tour.' },
    ],
    related: ['asu-sublease-photos-that-rent', 'number-one-platform-asu-agents', 'asu-rental-pricing-strategy-2027'],
    cta: LANDLORD_CTA,
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-agent-commission-student-rentals': {
    lede: 'A single student lease is a small commission for real work, which is exactly why most agents ignore the segment. The agents who make it pay change the unit of business.',
    takeaways: [
      'One-off student leases rarely justify the work; the segment pays through volume, portfolios, and recurring annual relationships.',
      'By-the-room leasing multiplies transactions per property, which changes the economics of a single site visit.',
      'An owner with student rentals needs the same work every February, which makes the relationship recurring by nature.',
      'Arizona leasing commissions and referral arrangements must comply with state real estate rules — structure matters.',
    ],
    blocks: [
      { kind: 'p', text: 'The honest arithmetic first. A conventional residential lease commission on a modestly priced room is small, and the work — showings to nineteen-year-olds, co-signer paperwork, group decision-making — is not small. Done one lease at a time, it is a bad business.' },
      { kind: 'p', text: 'Done at the right unit of scale, it is a very good one, for a reason that has nothing to do with the size of any individual commission: the demand is a calendar, and calendars repeat.' },

      { kind: 'h', text: 'Four structures that work' },
      { kind: 'steps', items: [
        'Portfolio representation. One owner with several properties near ASU needs all of them leased in the same window. The marginal cost of the fourth property is far lower than the first, and the relationship renews annually.',
        'By-the-room volume. A single site visit that produces four leases rather than one changes the economics of that visit completely. This is the simplest lever available.',
        'Leasing-plus-management. Leasing alone is seasonal and lumpy. Pairing it with ongoing management produces recurring revenue between February and the next February.',
        'Renewal and re-leasing retainers. The work an owner needs every single year — renewal conversations in November, listing in February, turnover in August — is naturally a retained engagement rather than a series of one-off transactions.',
      ] },
      { kind: 'callout', title: 'The recurring nature is the whole asset', text: 'An owner of four by-the-room properties near ASU faces the identical problem every February. Solving it once earns a commission. Solving it reliably earns the next ten years of Februaries, which is a fundamentally different business.' },

      { kind: 'h', text: 'Where the time actually goes' },
      { kind: 'table', head: ['Activity', 'Time cost', 'How to reduce it'], rows: [
        ['Showings', 'High, and repetitive', 'Video walkthroughs; group showings during peak weeks'],
        ['Answering the same questions', 'High', 'Put co-signer policy, utilities, and parking in the listing'],
        ['Co-signer and application paperwork', 'Moderate', 'Standardized packet and a written criteria sheet'],
        ['Group decision chasing', 'High, and unavoidable', 'Give the group one shareable listing and a deadline'],
        ['Turnover coordination', 'Very high in August', 'Pre-book vendors in October; stagger lease end dates'],
      ] },
      { kind: 'p', text: 'The two highest-leverage reductions are the video walkthrough, which removes a large fraction of showings, and putting the co-signer policy in the listing, which removes the single most common message thread in the segment.' },

      { kind: 'h', text: 'Compliance notes' },
      { kind: 'p', text: 'Leasing activity for compensation in Arizona is regulated, and referral and fee-sharing arrangements have rules that vary by who is licensed and how the agreement is structured. If you are building a student rental practice — particularly one involving referral fees, finder arrangements, or compensation flowing through unlicensed parties — confirm the structure against current Arizona Department of Real Estate requirements and your brokerage policy before you build a business model on it.' },
      { kind: 'p', text: 'This is also a reason to be careful about informal arrangements with student referrers, which are common in campus markets and are the most likely place for a compliance problem to appear.' },

      { kind: 'h', text: 'What to tell an owner' },
      { kind: 'p', text: 'The pitch that lands with student rental owners is not about marketing reach. It is about the calendar: that you will open renewals in November, list in February rather than June, pre-book turnover vendors in October, and stagger lease end dates so August is survivable. Owners who have been through one unmanaged August understand immediately what that is worth.' },
    ],
    faqs: [
      { q: 'Are student rental leases worth it for real estate agents?', a: 'Not one at a time. The segment pays through portfolio representation, by-the-room volume that produces several leases per site visit, pairing leasing with management, and annual retained relationships with owners.' },
      { q: 'How can an agent reduce the workload in student leasing?', a: 'Video walkthroughs remove a large share of showings, and stating the co-signer policy, utilities, and parking in the listing removes the most common inbound question thread.' },
      { q: 'Why do student rental owners need an agent every year?', a: 'Because the calendar repeats: renewals in November, listing in February, turnover in August. The same work recurs annually, which makes it a retained engagement rather than a one-off transaction.' },
      { q: 'Are there compliance issues with student rental referral fees in Arizona?', a: 'Potentially. Leasing for compensation is regulated, and referral or fee-sharing arrangements — especially involving unlicensed parties such as student referrers — should be checked against current Arizona Department of Real Estate requirements and brokerage policy.' },
    ],
    related: ['why-agents-list-near-asu', 'asu-property-manager-vs-self-manage', 'asu-landlord-leasing-calendar-2027'],
    cta: LANDLORD_CTA,
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-property-manager-vs-self-manage': {
    lede: 'Property management near ASU typically runs 8–10% of collected rent plus a leasing fee. Whether that is expensive depends on how many doors you have and whether you are within driving distance in July.',
    takeaways: [
      'Management fees near ASU commonly run 8–10% of collected rent plus a separate leasing fee per new tenancy.',
      'Self-managing is most defensible with one or two local properties and least defensible with by-the-room leasing at distance.',
      'By-the-room leasing multiplies the administrative load, which is what pushes most owners toward management.',
      'The August turnover week is the real test: it concentrates all the work into the hottest, busiest week of the Tempe year.',
    ],
    blocks: [
      { kind: 'p', text: 'This decision is usually framed as a cost question and is actually a capacity question. The fee is knowable. What is harder to assess honestly is whether you will reliably do the work in the week it has to be done.' },

      { kind: 'h', text: 'What you are buying' },
      { kind: 'list', items: [
        'Leasing: marketing, showings, screening, lease execution. Usually charged as a separate leasing fee per tenancy.',
        'Rent collection and arrears follow-up, including the uncomfortable conversations.',
        'Maintenance coordination and an existing vendor network — which in Tempe in August is the single most valuable component.',
        'Move-in and move-out inspections, deposit accounting, and the documentation that protects you in a dispute.',
        'Compliance: notices, deposit handling timelines, and fair housing discipline in screening.',
      ] },
      { kind: 'callout', title: 'The vendor network is the underrated part', text: 'In the first week of August, every cleaner, painter, and carpet crew in Tempe is fully booked. A manager who already has those relationships and books them in advance is solving the problem that costs self-managing owners the most money and the most stress.' },

      { kind: 'h', text: 'Where the breakeven sits' },
      { kind: 'table', head: ['Situation', 'Leaning', 'Why'], rows: [
        ['One property, whole-house lease, you live locally', 'Self-manage', 'One lease, one turnover, manageable'],
        ['One property, by the room, you live locally', 'Borderline', 'Four leases and four move-outs is real work'],
        ['Two or more properties, by the room', 'Manage', 'Administrative load compounds faster than income'],
        ['Any property, owner out of state', 'Manage', 'August turnover and an AC failure in July both require presence'],
        ['Any property, owner travels in summer', 'Manage', 'Peak workload collides with your absence'],
      ] },

      { kind: 'h', text: 'The honest self-management checklist' },
      { kind: 'p', text: 'Self-managing works if you can answer yes to all of these. If you cannot, the fee is probably cheaper than the alternative.' },
      { kind: 'steps', items: [
        'Can you be physically present, or send someone, within a day during the first two weeks of August?',
        'Do you have cleaners, a painter, a carpet crew, and an HVAC technician booked by October for the following August?',
        'Will you actually conduct and document a written move-out inspection for every tenancy, rather than doing it informally?',
        'Will you handle deposit accounting within the Arizona 14-business-day requirement, with itemized statements?',
        'Will you apply written, consistent screening criteria to every applicant, including the ones you like?',
        'Can you respond to an air conditioning failure in July within hours rather than days?',
      ] },

      { kind: 'h', text: 'If you hire, hire for the right thing' },
      { kind: 'p', text: 'Student rentals are a specialty. A manager experienced with professional tenants in conventional single-family rentals may not be set up for by-the-room leasing, co-signer-weighted screening, academic-calendar lease terms, or a turnover where every unit flips in the same week.' },
      { kind: 'p', text: 'Ask three specific questions: how many by-the-room student properties do you currently manage near ASU, when do you book August turnover vendors, and how do you handle shared-area damage across individually leased tenants. The answers separate a student rental specialist from a generalist who will learn on your property.' },
    ],
    faqs: [
      { q: 'How much does property management cost near ASU?', a: 'Commonly 8–10% of collected rent plus a separate leasing fee for each new tenancy. By-the-room properties may be priced differently because each room is a separate lease.' },
      { q: 'Should I self-manage a student rental near ASU?', a: 'It is most defensible with one local property on a whole-house lease. By-the-room leasing, multiple properties, or out-of-state ownership all push strongly toward hiring a manager, mainly because of the August turnover week.' },
      { q: 'What is the hardest part of self-managing a student rental?', a: 'The first two weeks of August, when every tenancy turns over at once and every cleaner, painter, and carpet crew in Tempe is already booked. Vendor relationships booked months ahead are what make it survivable.' },
      { q: 'What should I ask a property manager about student rentals?', a: 'How many by-the-room student properties they currently manage near ASU, when they book August turnover vendors, and how they allocate shared-area damage across individually leased tenants.' },
    ],
    related: ['asu-august-turnover-playbook', 'asu-rent-by-room-strategy', 'asu-agent-commission-student-rentals'],
    cta: LANDLORD_CTA,
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-august-turnover-playbook': {
    lede: 'Student rentals all turn over in the same week, in 110-degree heat, when every vendor in Tempe is booked. This is the schedule, the pre-booking, and the inspection sequence that protects deposits and gets rooms ready on time.',
    takeaways: [
      'Book cleaners, painters, carpet, and HVAC service in October for the following August — availability, not price, is the binding constraint.',
      'Build a few days of slack between lease end and the next lease start; same-day turnovers fail.',
      'Conduct and document a written move-out inspection for every tenancy, with photographs, before any cleaning begins.',
      'Staggering lease end dates across a portfolio converts an impossible week into a manageable month.',
    ],
    blocks: [
      { kind: 'p', text: 'August near ASU is a logistics problem disguised as a maintenance problem. The work itself is ordinary. The impossibility comes from every property in the market needing it done in the same four days.' },

      { kind: 'h', text: 'October: the month that decides August' },
      { kind: 'p', text: 'The single most valuable administrative act in the student rental year happens ten months early. In October, book your vendors for the following August: cleaners, painter, carpet cleaning or replacement, HVAC service, and a handyman for the inevitable list.' },
      { kind: 'p', text: 'By June those vendors are committed. By late July they are unavailable at any price. Owners who book in October are not getting a better rate, they are getting a crew at all.' },
      { kind: 'callout', title: 'Build slack into the lease dates', text: 'A lease ending July 31 with the next beginning August 1 leaves zero time to clean, repair, or discover a problem. Build three to five days between tenancies. It costs a few days of rent and prevents the failure mode where a tenant arrives to an unready unit.' },

      { kind: 'h', text: 'The sequence' },
      { kind: 'steps', items: [
        'Sixty days out: send move-out instructions to departing tenants — what cleaning is expected, what will be charged for, how to schedule the walkthrough, and the forwarding address requirement for the deposit statement.',
        'Thirty days out: confirm every vendor booking. Confirm the incoming tenants move-in dates and times, and stagger arrivals so four groups are not at the door simultaneously.',
        'Seven days out: pre-walk the unit with the departing tenants if they will allow it. Problems found now are problems that can be fixed before the clock starts.',
        'Move-out day: conduct the documented inspection with the tenant present, before any cleaning. Photograph everything in a consistent order, and compare against the move-in record.',
        'Turnover days: cleaning first, then repairs, then paint touch-up, then carpet, then a final clean. Running these out of order means re-doing the clean.',
        'Day before move-in: final walkthrough and condition photos. This set becomes the new tenant move-in record.',
        'Move-in day: walk the unit with the incoming tenant, complete and sign a condition checklist, and document the keys handed over.',
      ] },

      { kind: 'h', text: 'Deposit discipline' },
      { kind: 'p', text: 'Arizona requires an itemized statement of deductions and return of the balance within 14 business days of the tenancy ending and the tenant requesting it, and tenants have a right to be present at the move-out inspection and must be told so in writing. Both obligations are easy to satisfy and expensive to miss.' },
      { kind: 'p', text: 'The practical protection is the photographic record. Move-in photos, move-out photos, same rooms, same order, timestamped. Deductions supported by a side-by-side comparison are rarely disputed. Deductions supported by recollection usually are.' },

      { kind: 'h', text: 'By-the-room specifics' },
      { kind: 'list', items: [
        'Each room needs its own inspection, its own condition record, and its own deposit accounting.',
        'Shared-area damage must be allocated under the lease shared-areas clause, which needs to exist before the damage does.',
        'Staggered end dates matter far more here, because a four-room house turning over simultaneously is four of everything in one week.',
        'A remaining tenant in the house during turnover complicates access and cleaning; schedule around them explicitly and tell them in advance.',
      ] },
      { kind: 'p', text: 'And one Tempe-specific item: service the air conditioning before August, not during it. An AC failure in the first week of a new tenancy, in 110-degree heat, is both an emergency and the worst possible introduction to a landlord — and in August the HVAC technicians are as booked as everyone else.' },
    ],
    faqs: [
      { q: 'When should a landlord book vendors for August turnover near ASU?', a: 'October for the following August. By June most Tempe cleaners, painters, and carpet crews are committed, and by late July they are effectively unavailable at any price.' },
      { q: 'How much time should there be between student tenancies?', a: 'Three to five days. A lease ending July 31 with the next starting August 1 leaves no time to clean, repair, or discover a problem, and that is the most common cause of a tenant arriving to an unready unit.' },
      { q: 'What order should turnover work be done in?', a: 'Documented move-out inspection first, before any cleaning, then cleaning, repairs, paint touch-up, carpet, and a final clean. Out of order means repeating the cleaning.' },
      { q: 'What are the deposit rules a landlord must follow in Arizona?', a: 'Provide an itemized statement of deductions and return the balance within 14 business days of the tenancy ending and the tenant requesting it, and notify the tenant in writing of their right to be present at the move-out inspection.' },
    ],
    related: ['asu-landlord-leasing-calendar-2027', 'asu-property-manager-vs-self-manage', 'asu-security-deposit-arizona-law'],
    cta: LANDLORD_CTA,
  },
}
