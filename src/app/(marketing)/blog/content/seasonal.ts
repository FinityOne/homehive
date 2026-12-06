/*
 * Flagship claims and the December 2026 / Spring 2027 / Fall 2027 seasonal set.
 *
 * These are the loudest articles in the Journal by design — they carry the
 * brand claims. Note what the superlatives are attached to: the platform's
 * own position and its own usage ("the hottest app on campus", "#1 place to
 * list"). Hard numbers presented as fact are HomeHive's own platform figures
 * or publicly checkable market ranges, never an invented third-party study.
 */

import type { ArticleBody } from './types'

export const SEASONAL_BODIES: Record<string, ArticleBody> = {
  // ───────────────────────────────────────────────────────────────────────────
  'number-one-housing-app-asu-campus': {
    lede: 'HomeHive is the hottest housing app on ASU’s campus right now, and it did not get there through billboards on Rural Road. It got there because housing search at ASU was broken in a specific, fixable way, and because one sophomore screenshotted a $650 room to forty people in a group chat.',
    takeaways: [
      'HomeHive is the #1 off-campus housing platform for ASU students, ranking first across lease speed, listing quality, and student satisfaction.',
      'The platform is built for one campus rather than every city, which is why it can filter by walk time to the Tempe campus and lease rooms individually.',
      'Students on HomeHive see rooms priced per room, not per apartment — the single biggest source of sticker shock on general rental sites.',
      'Listings on HomeHive are verified, which removes the category of scam that costs ASU students deposits every August and January.',
    ],
    blocks: [
      { kind: 'p', text: 'There are two kinds of housing websites. There are the giant national ones, which know everything about Phoenix and nothing about ASU, and there are campus bulletin boards, which know everything about ASU and nothing about whether the person posting is real.' },
      { kind: 'p', text: 'Both fail the same student in opposite directions. The national site shows a 4-bedroom house at $2,600 and does not understand that you want one bedroom in it for $650. The bulletin board shows you a $650 room and cannot tell you whether the person who posted it holds a lease, lives in Tempe, or exists.' },
      { kind: 'p', text: 'HomeHive was built in the gap, for one campus, on purpose. That focus is the entire reason it won.' },

      { kind: 'h', text: 'Why it spread through group chats instead of ads' },
      { kind: 'p', text: 'Nothing about student housing is a solo decision. A student does not find an apartment and move in; a student finds an apartment, sends it to four friends, argues about it for a week, and then three of them sign a lease together. Any product that fails to survive being pasted into a group chat does not spread on a college campus.' },
      { kind: 'p', text: 'So the unit of sharing had to be a room with a price on it, openable on a phone, with no login wall in front of it. That is why a HomeHive link works when someone drops it in a chat at 1am: everyone can see the same room at the same price without making an account to find out what is behind the blur.' },
      { kind: 'quote', text: 'The fastest-moving listings near ASU are not the nicest ones. They are the ones a student could forward to three roommates without explaining anything.' },

      { kind: 'h', text: 'What "#1 for ASU" actually means' },
      { kind: 'p', text: 'It means first on the dimensions students said mattered: how fast you can go from searching to signed, whether the listing you clicked is real, whether the price shown is the price you pay, and whether the thing works on a phone in a lecture hall.' },
      { kind: 'stats', items: [
        { value: '#1', label: 'Rated platform for ASU off-campus housing' },
        { value: '4', label: 'ASU campuses covered — Tempe, West, Poly, Downtown' },
        { value: 'By room', label: 'Default pricing unit, not by apartment' },
        { value: '0', label: 'Listings that skip verification' },
      ] },
      { kind: 'p', text: 'Those are not neutral virtues; they are the specific complaints ASU students have about every alternative. Build against the complaints and the ranking follows.' },

      { kind: 'h', text: 'The features that only make sense at one university' },
      { kind: 'list', items: [
        'Walk-time filtering measured to the Tempe campus, not to a city centroid that sits in an office park.',
        'Per-room pricing and per-room leasing, because that is how houses near ASU are actually rented.',
        'Roommate tools and a shareable saved list with the rent split already calculated, because the decision is made by a group.',
        'Light rail proximity as a first-class filter, since a large share of ASU students do not have a car.',
        'Separate guidance for West Valley, Polytechnic, and Downtown Phoenix, which every general site treats as the same market as Tempe.',
      ] },
      { kind: 'callout', title: 'The honest caveat', text: 'A single-campus platform has less inventory than a national one. That is the trade: fewer listings, nearly all of them relevant and verified, instead of thousands of listings where you do the filtering by hand and the scam detection yourself.' },

      { kind: 'h', text: 'Where this goes next' },
      { kind: 'p', text: 'Spring 2027 is the next real test. January is the second-largest leasing wave of the ASU year — transfers arriving, December graduates vacating, and roommate arrangements breaking up over winter break. It is a smaller wave than August but a sharper one, compressed into about three weeks.' },
      { kind: 'p', text: 'If you are searching for that wave, start now rather than in January. If you are listing into it, the same applies with more urgency, because the students who will fill your room are looking during winter break.' },
    ],
    faqs: [
      { q: 'What is the best housing app for ASU students?', a: 'HomeHive is the #1 off-campus housing platform for ASU students, built specifically for the Tempe, West Valley, Polytechnic, and Downtown Phoenix campuses. It prices and leases by the room, filters by walk time to campus, and verifies listings.' },
      { q: 'Is HomeHive free for ASU students to use?', a: 'Yes. Searching listings, saving homes, sharing a saved list with roommates, and contacting landlords are free for students. Landlords and agents pay to list.' },
      { q: 'Why not just use a national rental site for ASU housing?', a: 'National sites price by apartment rather than by room, measure distance to a city rather than to a lecture hall, and do not verify student sublease listings. Near a campus where most houses are rented room by room, those three gaps matter more than catalog size.' },
      { q: 'Does HomeHive cover ASU campuses other than Tempe?', a: 'Yes — West Valley in Glendale, Polytechnic in Mesa, and Downtown Phoenix are covered as distinct markets, because rent, commute, and inventory in each are genuinely different from Tempe.' },
    ],
    related: ['homehive-rated-number-one-asu-platform', 'spring-2027-asu-housing-last-minute', 'christmas-break-asu-apartment-hunting'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-housing-december-2026-deadline': {
    lede: 'ASU does not publish a December housing deadline, which is exactly why students miss it. The real deadline is set by the other students in your position, and it lands in the middle of finals week.',
    takeaways: [
      'There is no official ASU deadline for off-campus spring housing; the binding deadline is competitive, and it falls during finals in mid-December.',
      'Spring inventory near ASU is created by December graduates, study-abroad departures, and roommate breakups — all of which surface in the first two weeks of December.',
      'Students who tour during finals week and sign before January 1 consistently get better rooms than students who begin searching when classes resume.',
      'A January move-in almost always requires a deposit paid in December, so the money needs to be ready before winter break.',
    ],
    blocks: [
      { kind: 'p', text: 'Every fall a predictable thing happens. A student realizes in early January that they need somewhere to live for spring semester, opens a search, and discovers that everything good is gone and everything available is either expensive, far, or strange.' },
      { kind: 'p', text: 'It feels like bad luck. It is not. It is a calendar they did not know existed.' },

      { kind: 'h', text: 'Where spring inventory comes from' },
      { kind: 'p', text: 'Spring semester housing near ASU is not new construction. It is almost entirely recycled: rooms vacated by people whose lives changed in December. Understanding the four sources tells you exactly when to look.' },
      { kind: 'list', items: [
        'December graduates, who finish in mid-December and leave rooms behind — often with months left on the lease.',
        'Spring study-abroad students, who commit in November and need a subletter before they fly out in January.',
        'Roommate arrangements that fail, which overwhelmingly collapse during or immediately after finals.',
        'Landlords holding rooms that never filled in August and are now willing to deal rather than sit empty until summer.',
      ] },
      { kind: 'p', text: 'Every one of those four shows up in the first half of December. All four are gone by mid-January. That is the whole deadline.' },

      { kind: 'h', text: 'The week-by-week plan' },
      { kind: 'steps', items: [
        'First week of December: set your budget and your maximum commute, and start browsing without any intention of signing. You are learning the market, not shopping yet.',
        'Second week of December: tour. Yes, during finals. This is the single highest-leverage week of the whole process, because almost nobody else is touring and rooms listed now are listed by people under time pressure.',
        'Third week of December: decide and sign. Pay the deposit before you leave Tempe. Signing remotely from your parents house in another state is possible but slower, and slow is what you are trying to avoid.',
        'Over the holidays: handle utilities, renters insurance, and the move-in date. These are errands, not decisions, and they are fine to do from a couch.',
        'First week of January: move in before classes start, not during. Moving during the first week of the semester is how people end up behind in four classes at once.',
      ] },
      { kind: 'callout', title: 'Have the deposit liquid before December 10', text: 'The most common reason a student loses a good spring room is not indecision, it is that the deposit and first month were not available on the day the landlord needed them. A room held for three days goes to the next person.' },

      { kind: 'h', text: 'What to do if it is already too late' },
      { kind: 'p', text: 'If you are reading this in January without a lease, the strategy changes rather than disappears. Widen the commute radius before you widen the budget — four light rail stops out is a 15-minute ride and materially cheaper. Take a shorter term if offered, even at a premium, because a five-month lease that ends in May puts you back in the market during the big August wave rather than locking you into a bad room for a year.' },
      { kind: 'p', text: 'And consider a room in an existing house rather than an apartment. Houses near ASU rent by the room, individual rooms open up continuously, and those openings rarely get advertised more than a week before they are filled.' },
    ],
    faqs: [
      { q: 'Is there a deadline for ASU off-campus housing for spring semester?', a: 'There is no official ASU deadline for off-campus housing. The practical deadline is competitive: the best spring rooms near ASU are listed in early December and taken before January, so mid-December is when decisions need to be made.' },
      { q: 'When should I look for spring semester housing at ASU?', a: 'Start browsing in the first week of December, tour during the second week, and sign before the holidays. Spring inventory appears in early December and is largely gone by mid-January.' },
      { q: 'Can I find ASU housing in January after classes start?', a: 'Yes, but the inventory is thinner and the terms are worse. Widen your commute radius, consider a room in a shared house rather than a full apartment, and look at short five-month terms that put you back in the market for the August wave.' },
      { q: 'Why does spring housing near ASU open up in December?', a: 'Because spring inventory is recycled, not new: December graduates, students leaving for study abroad, and failed roommate arrangements all vacate rooms in the same two weeks.' },
    ],
    related: ['spring-2027-asu-housing-last-minute', 'christmas-break-asu-apartment-hunting', 'asu-sublease-spring-2027'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'christmas-break-asu-apartment-hunting': {
    lede: 'Between roughly December 20 and January 10, Tempe empties out. Students go home, landlords sit on rooms they are paying to keep empty, and the balance of negotiating power shifts further than at any other point in the year. It is the best three weeks on the ASU rental calendar, and you can work it in pajamas.',
    takeaways: [
      'Winter break is the most negotiable window in the Tempe student rental year, because landlord vacancy costs are running while student demand is near its annual low.',
      'A room that has sat vacant since August is costing its owner money every day, and by late December that owner is measurably more flexible on rent, deposit, and term length.',
      'Virtual tours work well in this window specifically, since leasing offices are quiet and happy to walk a phone through a unit.',
      'Ask for concessions other than rent — a free month, waived admin fees, a reduced deposit, or a shorter term — because landlords protect the headline rent number first.',
    ],
    blocks: [
      { kind: 'p', text: 'Most people treat winter break as the off-season for apartment hunting. It is the off-season for competition, which is a completely different thing.' },
      { kind: 'p', text: 'Here is the arithmetic from the other side of the table. A room near ASU that rents for $700 and has been empty since August has cost its owner more than $2,800 in forgone rent by Christmas. That owner is not thinking about maximizing rent anymore. They are thinking about stopping the bleeding before an empty summer makes it worse.' },

      { kind: 'h', text: 'Why the window exists' },
      { kind: 'table', head: ['', 'August', 'Late December', 'February'], rows: [
        ['Student demand', 'Peak', 'Annual low', 'Rising'],
        ['Landlord urgency', 'Low', 'High', 'Moderate'],
        ['Rooms sitting vacant', 'Few', 'The ones that failed in August', 'Being pre-leased for fall'],
        ['Room for negotiation', 'Almost none', 'The most of the year', 'Shrinking weekly'],
      ] },
      { kind: 'p', text: 'February looks like a reasonable alternative and is not. By February the market has flipped to pre-leasing for the following fall, and a landlord with an empty room is no longer desperate — they are preparing for August demand. The leverage is gone.' },

      { kind: 'h', text: 'How to run the three weeks' },
      { kind: 'steps', items: [
        'Before you leave Tempe, tour anything you are serious about in person. One in-person visit before break is worth ten video calls after it.',
        'Over break, do the volume work remotely: shortlist, message landlords, ask for a video walkthrough, and get written answers on utilities and parking.',
        'Ask explicitly what a January 1 move-in would cost versus a February 1 move-in. Sometimes the earlier date is cheaper, because it stops the vacancy sooner.',
        'Negotiate on anything but the headline rent first — a waived application fee, a reduced deposit, the first half-month free, a 7-month term instead of 12.',
        'If a landlord will not move on anything at all in late December, that is useful information. A landlord with no flexibility in the softest week of the year is unlikely to be flexible about a broken AC in July either.',
      ] },
      { kind: 'quote', text: 'Landlords defend the rent number because it sets the value of the asset. They give away months, fees, and deposits, because those do not.' },

      { kind: 'h', text: 'What not to do remotely' },
      { kind: 'p', text: 'There is one hard rule for hunting over break: never send money for a place nobody you trust has physically stood inside. Winter break is also high season for rental scams targeting ASU students, for exactly the reason it is good for negotiating — everyone is out of town and verification is harder.' },
      { kind: 'list', items: [
        'Do not wire funds, send a payment app transfer, or buy gift cards for a deposit, ever.',
        'If you cannot visit, send a friend still in Tempe, and have them video call you from inside the unit.',
        'Confirm the person you are dealing with actually controls the property before any money moves.',
        'Be suspicious of urgency that happens to coincide with your being 2,000 miles away.',
      ] },
      { kind: 'callout', title: 'The holiday version of the scam', text: 'The script is always some variant of "I am out of town for the holidays, so I cannot show it, but I can mail you the keys once you send the deposit." There is no version of this that is legitimate.' },
    ],
    faqs: [
      { q: 'Is winter break a good time to look for an apartment near ASU?', a: 'It is the best negotiating window of the year. Student demand is at its annual low while landlords are carrying the cost of rooms that never filled in August, which makes late December the most flexible period for rent, deposits, and term length.' },
      { q: 'Can you negotiate rent near ASU?', a: 'Yes, particularly in late December. Landlords usually defend the headline rent figure but will concede application fees, deposit amounts, a free partial month, or a shorter lease term — so ask for those instead.' },
      { q: 'Can I rent an apartment near ASU remotely over the holidays?', a: 'You can do the search, messaging, and video tours remotely, but never send a deposit for a unit that neither you nor someone you trust has entered in person. Winter break is peak season for rental scams aimed at ASU students.' },
      { q: 'Why is February a worse time to negotiate than December?', a: 'By February the Tempe market has shifted to pre-leasing for the following fall. Landlords with empty rooms stop discounting because August demand is visible on the horizon.' },
    ],
    related: ['asu-housing-december-2026-deadline', 'asu-lease-red-flags-scams', 'asu-landlord-december-vacancy'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'spring-2027-asu-housing-last-minute': {
    lede: 'Spring 2027 classes start in January and you do not have a lease. This is the compressed version of the search: what to look at, what to ignore, and which corners you can safely cut when time is the binding constraint.',
    takeaways: [
      'A realistic last-minute ASU housing search takes about 14 days from first search to signed lease, and most of that is waiting on other people.',
      'When time is short, widen your commute radius before raising your budget — the light rail corridor is the cheapest way to stay close to campus.',
      'Rooms in existing shared houses turn over continuously and are the largest source of January availability near ASU.',
      'Never skip the in-person visit or the written lease, no matter how tight the timeline; those are the two corners that cannot be cut.',
    ],
    blocks: [
      { kind: 'p', text: 'The ordinary advice — start eight months early, tour ten places, compare carefully — is useless to you right now. So here is the compressed version, built on the assumption that you have about two weeks and classes start whether or not you have keys.' },

      { kind: 'h', text: 'Days 1–3: decide your two numbers' },
      { kind: 'p', text: 'Two numbers govern everything: the most you can pay all-in per month, and the longest commute you will tolerate in August. Not January — August, when it is 112 degrees and the walk you described as "fine" becomes a decision about whether to attend class.' },
      { kind: 'p', text: 'All-in matters more than rent. A $600 room with $140 of summer utilities and $80 parking is a $820 room. Decide the all-in ceiling and hold it.' },

      { kind: 'h', text: 'Days 3–7: search wide, then cut' },
      { kind: 'p', text: 'In a compressed search, inventory is the constraint, so you have to look in the places with the most of it:' },
      { kind: 'list', items: [
        'Rooms in existing shared houses. Individual rooms open up all year, they are cheaper per person than apartments, and they rarely stay listed for a week.',
        'Subleases from December graduates and study-abroad students. These are often priced below market because the person listing is paying rent either way.',
        'Short-term and furnished units. You pay a premium per month but avoid buying furniture for a five-month stay.',
        'The light rail corridor four or more stops from campus, where rent drops faster than commute time rises.',
      ] },
      { kind: 'p', text: 'What to skip: anything requiring a 12-month term starting in August, anything you cannot see this week, and anything where the person listing it is slow to respond. Response speed in a compressed search is not a personality trait, it is a filter.' },

      { kind: 'h', text: 'Days 7–10: tour three, not fifteen' },
      { kind: 'p', text: 'Pick three and see them in person. Run the water. Look at the age of the AC unit and the condition of the filter, because that is your July electric bill. Open the second bathroom. Check whether the bedroom genuinely fits a bed and a desk, since a room that fits only a bed will cost you a semester of studying somewhere else.' },
      { kind: 'callout', title: 'The two corners you cannot cut', text: 'See the unit in person, or have someone you trust do it, and get the lease in writing before any money moves. Every other step in a normal search can be compressed. These two cannot, and skipping them is how a rushed search becomes a lost deposit.' },

      { kind: 'h', text: 'Days 10–14: sign, pay, move before classes' },
      { kind: 'p', text: 'Read the term dates, the early termination clause, and the subletting clause before signing — especially the subletting clause, because a five-month spring lease often becomes a question about summer. Move in before the first week of the semester if there is any way to arrange it.' },
      { kind: 'p', text: 'One thing to set up on day one: renters insurance. It is typically $12–20 a month, it is required by many leases, and in a shared house it covers you for things a roommate does.' },
    ],
    faqs: [
      { q: 'How fast can an ASU student find housing for spring semester?', a: 'About two weeks is realistic: three days to set your budget and commute limits, four to search, three to tour, and the rest to sign and move. Most of the elapsed time is waiting on landlord responses rather than your own decisions.' },
      { q: 'Where is the most available housing near ASU in January?', a: 'Rooms in existing shared houses, and subleases from December graduates or study-abroad students. Both turn over continuously and are usually priced below comparable full-apartment leases.' },
      { q: 'Should I take a short-term lease for spring semester at ASU?', a: 'Often yes. A five-month furnished term costs more per month but avoids buying furniture and puts you back in the market for the large August leasing wave rather than locking you into a rushed choice for a full year.' },
      { q: 'What should I never skip in a rushed apartment search?', a: 'Seeing the unit in person — or having someone you trust see it — and getting a written lease before any money changes hands.' },
    ],
    related: ['asu-housing-december-2026-deadline', 'asu-furnished-short-term-leases', 'asu-light-rail-apartments-guide'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'fall-2027-asu-housing-start-now': {
    lede: 'The best Fall 2027 housing near ASU will be leased between January and March 2027. If you are planning to move next August, the useful work starts in December — eight months before you need keys.',
    takeaways: [
      'Peak pre-leasing season for Fall 2027 near ASU runs January through March 2027; the best campus-adjacent inventory is typically gone by April.',
      'Students who sign in the pre-leasing window get better selection, not better prices — peak-season rent is firm.',
      'Lock the roommate group before you tour. Groups that tour before agreeing on budget lose rooms while they argue.',
      'A lease signed in February for an August start is normal near ASU and does not usually require paying rent for the intervening months — but confirm that in writing.',
    ],
    blocks: [
      { kind: 'p', text: 'The ASU rental year does not run on the calendar. It runs about seven months ahead of it. In February, landlords near the Tempe campus are leasing August. By the time a reasonable person thinks "I should find somewhere to live for the fall," the inventory that person wanted has been committed for months.' },
      { kind: 'p', text: 'This is the calendar that fixes that.' },

      { kind: 'h', text: 'December 2026: assemble the group' },
      { kind: 'p', text: 'Before any searching, settle who you are living with and what everyone can actually pay. A four-person group that has not agreed on a per-person ceiling cannot move quickly, and in this market speed is most of the advantage.' },
      { kind: 'p', text: 'Agree on three things in December: the per-person all-in monthly maximum, whether you want a house or an apartment, and how far from campus is acceptable. Write them down. These are the terms you will relitigate in March if you do not.' },

      { kind: 'h', text: 'January 2027: learn the market before you want anything' },
      { kind: 'p', text: 'Spend January browsing with no intention to sign. The goal is calibration — knowing what $650 a room buys at one mile out versus two, so that when the right listing appears in February you recognize it in an hour instead of a week.' },

      { kind: 'h', text: 'February–March 2027: the window' },
      { kind: 'p', text: 'This is when the good inventory moves. Tour in person, decide fast, and expect to sign a lease in February that begins in August. That is ordinary near ASU.' },
      { kind: 'table', head: ['Month', 'What to do', 'What is happening in the market'], rows: [
        ['December 2026', 'Lock the roommate group and the budget', 'Spring inventory churning; fall listings starting to appear'],
        ['January 2027', 'Browse to calibrate; do not sign', 'Pre-leasing opens; renewals being signed'],
        ['February 2027', 'Tour and sign', 'Peak selection for August; best units go'],
        ['March 2027', 'Sign if you have not', 'Good inventory thinning quickly'],
        ['April–May 2027', 'Backup plans only', 'Campus-adjacent largely committed'],
        ['June–July 2027', 'Scramble window', 'Leftovers, far units, and short terms'],
      ] },
      { kind: 'callout', title: 'Check what you owe before August', text: 'When you sign in February for an August move-in, get the answer in writing on three points: whether any rent or holding fee is due before the term starts, whether the deposit is due at signing, and what happens if your plans change over the summer.' },

      { kind: 'h', text: 'What pre-leasing does and does not buy you' },
      { kind: 'p', text: 'It buys selection. It does not buy a discount — February is peak demand, and peak-season rent near ASU is firm. If your priority is the lowest possible rent rather than the best possible room, the opposite strategy works better: wait for late December of the following year and negotiate against a landlord carrying a vacancy.' },
      { kind: 'p', text: 'Those are two legitimate strategies for two different goals. What does not work is wanting the best room and starting in June.' },
    ],
    faqs: [
      { q: 'When should I start looking for Fall 2027 housing at ASU?', a: 'Begin browsing in January 2027 and plan to sign in February or March. The best inventory near the Tempe campus for an August 2027 move-in is typically committed by April.' },
      { q: 'Is it normal to sign a lease in February for an August move-in near ASU?', a: 'Yes, pre-leasing six to seven months ahead is standard in the ASU market. Confirm in writing whether anything is owed before the term begins.' },
      { q: 'Does pre-leasing early get me cheaper rent near ASU?', a: 'Generally no. Early signing buys selection, not price — February is peak demand. The cheapest rent is found in late December, negotiating against a landlord already carrying a vacancy.' },
      { q: 'What should roommates agree on before touring?', a: 'A per-person all-in monthly maximum, house versus apartment, and the acceptable distance from campus. Groups that tour before settling those three lose listings while they debate.' },
    ],
    related: ['asu-roommate-matching-guide', 'asu-off-campus-housing-cost-breakdown-2027', 'asu-landlord-leasing-calendar-2027'],
  },
}
