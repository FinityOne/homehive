/* Renter articles about running the search itself: roommates, touring, scams. */

import type { ArticleBody } from './types'

export const RENTERS_PROCESS_BODIES: Record<string, ArticleBody> = {
  // ───────────────────────────────────────────────────────────────────────────
  'asu-roommate-matching-guide': {
    lede: 'Signing a joint lease makes you financially responsible for someone else rent. That deserves more diligence than a Snap story. Here are the four questions that predict a good roommate, the ones that do not, and how to structure things so one person leaving is survivable.',
    takeaways: [
      'Sleep schedule, cleanliness threshold, guest expectations, and financial reliability predict roommate compatibility better than shared interests do.',
      'Under a joint and several lease, you are liable for the full rent if a roommate stops paying, which makes financial reliability the most important screen.',
      'Where available, individual by-the-bed leases remove most of the risk of living with people you do not know well.',
      'Write a roommate agreement covering rent split, utilities, and what happens if someone leaves — before anyone picks a bedroom.',
    ],
    blocks: [
      { kind: 'p', text: 'Students screen roommates for whether they would be fun to live with and then are surprised when the problem turns out to be money, dishes, or someone partner effectively moving in. Compatibility on paper is not the same as compatibility at 2am on a Tuesday in week eleven.' },

      { kind: 'h', text: 'The four questions that actually predict it' },
      { kind: 'steps', items: [
        'What time do you usually go to sleep and wake up on a weekday? A four-hour offset in a shared wall arrangement is the single most common source of conflict.',
        'What does "clean" mean to you — dishes done same day, or by the weekend? People do not argue about cleanliness in the abstract; they argue about a specific pan.',
        'How often do you expect guests or a partner to stay over? A partner staying five nights a week is a fifth roommate who is not on the lease and not paying.',
        'How do you handle rent if money is tight one month? You are asking whether they would tell you in advance. The answer tells you a lot.',
      ] },
      { kind: 'p', text: 'What does not predict much: shared major, shared hometown, shared taste in music, how much you enjoyed meeting them. Pleasant to meet and good to live with are weakly correlated.' },
      { kind: 'quote', text: 'You are not choosing a friend. You are choosing a co-signer who also uses your kitchen.' },

      { kind: 'h', text: 'Understand what you are signing' },
      { kind: 'p', text: 'Two lease structures are common near ASU, and they distribute risk completely differently.' },
      { kind: 'table', head: ['', 'Joint and several lease', 'Individual by-the-bed lease'], rows: [
        ['If a roommate stops paying', 'Landlord can pursue you for all of it', 'Their problem, not yours'],
        ['If a roommate moves out', 'You cover the gap or find a replacement', 'Landlord re-rents the room'],
        ['Who you live with', 'Your group', 'Possibly assigned strangers'],
        ['Typical cost', 'Lower', 'Slightly higher'],
      ] },
      { kind: 'p', text: 'If you are living with people you do not know well, an individual lease is worth the premium. If you are living with people you would lend money to, the joint lease is cheaper and fine.' },
      { kind: 'callout', title: 'Verify the group can actually pay', text: 'It is awkward, and it is the single most valuable step. Before signing jointly, confirm every person has their share of the deposit and first month available now — not "coming from my parents next week."' },

      { kind: 'h', text: 'Write the agreement before anyone picks a room' },
      { kind: 'p', text: 'A roommate agreement is a private document between tenants. It has no effect on the landlord, and it matters enormously between you.' },
      { kind: 'list', items: [
        'The rent split by name and amount — unequal rooms should mean unequal rent.',
        'How utilities are divided and whose name each account is in.',
        'What happens if someone leaves mid-lease: who finds the replacement and who covers the gap until then.',
        'How the security deposit is divided at the end, including who absorbs a deduction caused by one person.',
        'Guests, quiet hours, shared supplies, and chores, because these are what actually get argued about.',
      ] },

      { kind: 'h', text: 'Finding roommates you do not already know' },
      { kind: 'p', text: 'Ask the four questions by message before meeting. Meet in person, on campus, in daylight. Talk about money explicitly. And if someone is evasive about budget or about whether they can cover a deposit, treat that as a complete answer rather than something to work around.' },
    ],
    faqs: [
      { q: 'What should I ask a potential roommate at ASU?', a: 'Weekday sleep and wake times, what "clean" means to them concretely, how often guests or a partner stay over, and what they would do if money were tight one month. Those four predict compatibility far better than shared interests.' },
      { q: 'What is the difference between a joint lease and an individual lease?', a: 'Under a joint and several lease the landlord can pursue any tenant for the entire rent, so a roommate who stops paying becomes your problem. An individual by-the-bed lease makes each person responsible only for their own room, usually at a slightly higher rate.' },
      { q: 'Do I need a roommate agreement if we already have a lease?', a: 'Yes. The lease governs your relationship with the landlord; the roommate agreement governs the relationship between tenants — rent split, utilities, replacement if someone leaves, and how the deposit is divided.' },
      { q: 'How do I find roommates at ASU safely?', a: 'Screen by message first, meet in person on campus in daylight, discuss budget explicitly, and confirm each person has their share of the deposit and first month available before signing jointly.' },
    ],
    related: ['asu-rent-split-roommates-math', 'lease-mistakes-asu-students', 'asu-sophomore-moving-off-campus'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-apartment-tour-checklist': {
    lede: 'Most students tour an apartment for nine minutes and look mainly at the bedroom. This checklist takes about twenty-five minutes and catches the things that cost real money later.',
    takeaways: [
      'Run the water, check the AC unit age and filter, and measure the bedroom — those three checks predict most future complaints.',
      'Ask for last July electricity bill; in Tempe it is the most informative document in a rental search.',
      'Photograph everything during the tour, not just at move-in, so you can compare units honestly afterwards.',
      'Get parking, utilities responsibility, and any promised repairs confirmed in writing before signing.',
    ],
    blocks: [
      { kind: 'p', text: 'A tour is an inspection, not a viewing. The leasing agent intends to show you a kitchen island and a pool. Your job is to find out what this unit will cost you in July and whether your desk fits.' },

      { kind: 'h', text: 'Water and plumbing' },
      { kind: 'list', items: [
        'Run the kitchen tap, then every bathroom tap, and check pressure.',
        'Time how long hot water takes to arrive, in the bathroom furthest from the heater.',
        'Flush every toilet. Then flush one while a shower runs, if you can, and see what happens to pressure.',
        'Look under every sink for staining, warping, or the smell of slow leaks.',
        'Check the water heater — age label, location, and whether it is sized for the number of bedrooms.',
      ] },

      { kind: 'h', text: 'Cooling, which in Tempe is the whole ballgame' },
      { kind: 'list', items: [
        'Find the outdoor condenser and look for a manufacture date. Over fifteen years old is a cost signal.',
        'Pull the air filter. A filthy filter means the system is not maintained.',
        'Turn the AC on and feel the air at a vent in the furthest room from the unit.',
        'Count thermostats. One thermostat for two floors means one floor will always be wrong.',
        'Press the window seals and note which windows face west — afternoon sun is the load.',
        'Ask directly: what was the electricity bill last July?',
      ] },
      { kind: 'callout', title: 'The question that reveals the most', text: '"What was the electric bill last July?" A landlord who knows and shares it is telling you the building is efficient or that they are honest. A landlord who deflects has told you something too.' },

      { kind: 'h', text: 'The bedroom, measured' },
      { kind: 'list', items: [
        'Measure. Will a bed, a desk, a chair, and a dresser fit with a walking path? A room that fits only a bed costs you a semester of studying elsewhere.',
        'Check closet size and whether the door swings into usable space.',
        'Find the outlets. Count them, and note whether any are near where a desk would go.',
        'Open and close the window. Check that it locks.',
        'Listen. Stand still for thirty seconds — what do you hear from the neighbors, the road, the pool?',
      ] },

      { kind: 'h', text: 'Shared space, safety, and the building' },
      { kind: 'list', items: [
        'Count people per bathroom, and look at the second bathroom, not just the staged one.',
        'Open the refrigerator, the oven, and the dishwasher. Run the garbage disposal.',
        'Check every exterior door lock and window lock. Look for a deadbolt.',
        'Find the smoke detectors and confirm they exist in each bedroom.',
        'Look at the breaker panel — age, labeling, and whether it looks modified.',
        'Check for signs of pests in cabinets and under sinks.',
        'Look for water staining on ceilings, especially upstairs and near AC closets.',
        'Walk the laundry area. Is it in-unit, shared, coin-operated, or absent?',
      ] },

      { kind: 'h', text: 'Then the questions, and get them in writing' },
      { kind: 'steps', items: [
        'Which utilities are included, and is there an allowance cap on any of them?',
        'Is parking included, assigned by number, and how many spaces does the unit get?',
        'How are maintenance requests submitted, and what is the typical response time?',
        'What is the policy on deposit deductions, and can I attend the move-out inspection?',
        'Is anything being repaired or replaced before move-in? Get that written into the lease, not promised verbally.',
        'What is the lease term, the early termination cost, and the subletting policy?',
      ] },
      { kind: 'p', text: 'Finally, photograph everything as you go. Not for the deposit yet — for yourself. After four tours in two days, every apartment blends into every other one, and the photos are how you remember which unit had the stained carpet.' },
    ],
    faqs: [
      { q: 'What should I check when touring an apartment near ASU?', a: 'Run all the water and check pressure, inspect the AC condenser age and filter, measure the bedroom for a bed and desk, count people per bathroom, check locks and smoke detectors, and ask for last July electricity bill.' },
      { q: 'How long should an apartment tour take?', a: 'About twenty-five minutes if you are inspecting properly. A nine-minute walkthrough looking at the bedroom is how students miss the problems that cost money later.' },
      { q: 'What questions should I ask a landlord before signing?', a: 'Which utilities are included and whether any allowance is capped, parking terms and space count, how maintenance requests work, the deposit deduction policy, whether you can attend the move-out inspection, and the early termination and subletting terms.' },
      { q: 'Should promised repairs be in the lease?', a: 'Yes. A verbal promise to replace carpet or fix an appliance before move-in is effectively unenforceable. If it is not written into the lease, assume it will not happen.' },
    ],
    related: ['asu-utilities-summer-ac-cost', 'asu-security-deposit-arizona-law', 'asu-lease-red-flags-scams'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-lease-red-flags-scams': {
    lede: 'Every August and January, ASU students lose deposits to listings that never existed. The script barely changes: urgency, a price slightly under market, a reason they cannot meet you, and a payment method you cannot reverse.',
    takeaways: [
      'The single most reliable scam indicator is an inability or unwillingness to show you the unit in person.',
      'Any request for payment by wire, Zelle, Venmo, Cash App, cryptocurrency, or gift cards is disqualifying — those methods are chosen because they are irreversible.',
      'Verify that the person you are dealing with actually controls the property before any money moves, including the application fee.',
      'Scam volume peaks in August and January, exactly when students are most time-pressured, and during winter break when everyone is out of town.',
    ],
    blocks: [
      { kind: 'p', text: 'Rental scams targeting students are not sophisticated. They work on timing and pressure: a student who needs housing in nine days evaluates a deal differently than a student with four months. The defense is a fixed set of rules you follow regardless of how good the listing looks.' },

      { kind: 'h', text: 'The eleven red flags' },
      { kind: 'steps', items: [
        'They cannot show you the unit. Travelling, out of the country, deployed, "the current tenant is difficult" — every version means the same thing.',
        'The price is noticeably below everything comparable. Scam listings are priced to attract, not to rent.',
        'They want an irreversible payment: wire, Zelle, Venmo, Cash App, crypto, gift cards. This is the defining tell.',
        'They ask for money before you have seen the unit or signed a lease — including an unusually large "holding fee" or application fee.',
        'Urgency that does not come from the market: several other people are interested, you must decide tonight, send the deposit to hold it.',
        'The listing photos appear elsewhere online, or look like a real estate sale listing rather than a rental.',
        'The communication is only by text or one messaging app, and they avoid phone or video.',
        'They will not provide a full written lease before payment, or send one with no entity name or address on it.',
        'The name on the lease or the payment request does not match the name of the owner or the management company.',
        'They offer to mail you keys after payment. This does not happen in legitimate rentals.',
        'They are oddly incurious — a real landlord asks about your income, your lease history, and your co-signer. A scammer only asks how fast you can pay.',
      ] },
      { kind: 'callout', title: 'One rule covers most of it', text: 'No money moves until you, or someone you personally know in Tempe, has physically stood inside the unit and you have a written lease. Hold that rule absolutely and nearly every version of this fails.' },

      { kind: 'h', text: 'Verification you can do in ten minutes' },
      { kind: 'list', items: [
        'Search the property address and see whether other listings exist for it, at different prices or from different people.',
        'Reverse image search the photos. Stolen photos from a real listing elsewhere are the most common construction.',
        'Check county assessor records for the owner of record, and ask the person how they relate to that owner.',
        'If they claim to be an agent, check that the license is real and current with the Arizona Department of Real Estate.',
        'Call the management company main number, not the number in the listing, and ask whether the unit is available.',
      ] },

      { kind: 'h', text: 'The sublease variant' },
      { kind: 'p', text: 'Student sublease listings are a favorite target because they are informal by nature — a real sublease often does involve a student who is leaving town. The additional check is to confirm the person is actually on the lease, and to get the landlord written consent to the sublease before paying anything. A sublease the landlord has not approved can be terminated regardless of what you paid.' },

      { kind: 'h', text: 'If it already happened' },
      { kind: 'p', text: 'Report it to the platform, to the Tempe police or the police department for the property location, and to the FTC. Contact your bank immediately — card and ACH payments sometimes have recourse, which is precisely why scammers avoid them. Tell ASU Student Legal Services, and tell other students, because these listings are reposted under new names within days.' },
    ],
    faqs: [
      { q: 'What is the biggest red flag in a rental listing?', a: 'An inability or unwillingness to show you the unit in person. Every variation — travelling, out of the country, a difficult current tenant — points to the same thing, which is that they do not control the property.' },
      { q: 'How do ASU students avoid rental scams?', a: 'Never send money before you or someone you personally know has physically entered the unit and you have a written lease. Refuse wire transfers, payment apps, crypto, and gift cards, and verify the owner of record against the person you are dealing with.' },
      { q: 'Are sublease listings near ASU more likely to be scams?', a: 'They are targeted more often because informality is normal in a genuine sublease. Confirm the person is actually named on the lease and obtain the landlord written consent before paying, since an unapproved sublease can be terminated regardless of what you paid.' },
      { q: 'What should I do if I was scammed on a rental?', a: 'Contact your bank immediately, report it to the platform, to police where the property is located, and to the FTC, and contact ASU Student Legal Services. Card and ACH payments sometimes have recourse, which is why scammers avoid them.' },
    ],
    related: ['asu-sublease-scam-protection', 'asu-housing-international-students', 'christmas-break-asu-apartment-hunting'],
  },
}
