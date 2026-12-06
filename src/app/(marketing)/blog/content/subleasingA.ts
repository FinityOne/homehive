/* Subleasing, part 1 — speed, seasonality, and the exits from a lease. */

import type { ArticleBody } from './types'

export const SUBLEASING_A_BODIES: Record<string, ArticleBody> = {
  // ───────────────────────────────────────────────────────────────────────────
  'sublease-asu-apartment-72-hours': {
    lede: 'A sublease that sits empty for six weeks and one that goes in three days are rarely different apartments. They are different listings. Five things separate them, and all five are under your control this afternoon.',
    takeaways: [
      'Price is the fastest lever on a sublease, and a sublease competes against other subleases rather than against full-term leases.',
      'Eight daylight photos in a fixed order outperform a professional shoot taken at the wrong time of day.',
      'Response time within an hour is the strongest predictor of which of two identical listings rents first.',
      'Get the landlord written consent before you advertise, not after you find someone.',
    ],
    blocks: [
      { kind: 'p', text: 'You need someone in your room by the end of the week. Here is the compressed version, in the order that matters.' },

      { kind: 'h', text: 'Hour one: get consent and set the price' },
      { kind: 'p', text: 'Check your lease for the subletting clause and request landlord consent in writing immediately. This is not a formality — a sublease your landlord has not approved can be terminated, which means you would have taken someone money and lost them the room.' },
      { kind: 'p', text: 'Then price it honestly. Your rent is not the market. A sublease is a short, mid-year, often furnished product, and its competition is other subleases. If you need it gone in 72 hours, list at or slightly below the cluster of comparable sublease prices, not at what you pay.' },
      { kind: 'callout', title: 'The arithmetic of holding out', text: 'Holding firm $75 above market for six extra weeks does not earn you $75. It costs you six weeks of rent you are paying anyway. Speed is worth more than margin on a sublease, almost always.' },

      { kind: 'h', text: 'Hours two to four: shoot the eight photos' },
      { kind: 'p', text: 'Clean first — counters clear, bed made, floor visible, bathroom genuinely clean. Then shoot in daylight with the lights on, from the corner of each room, holding the phone at chest height and level.' },
      { kind: 'steps', items: [
        'The bedroom, wide, from the doorway corner, showing the bed and the floor.',
        'The bedroom again from the opposite corner, so the real size is unambiguous.',
        'The bathroom you would be using.',
        'The kitchen, wide.',
        'The living room.',
        'The building exterior or front door, which tells people it is a real place.',
        'The view from the bedroom window.',
        'Something that proves distance to campus — the walk, the station, the street sign.',
      ] },
      { kind: 'p', text: 'Do not post dark photos, photos with your laundry in them, or a single photo of the pool. The pool does not rent the room.' },

      { kind: 'h', text: 'Hours four to six: write the listing that answers the questions' },
      { kind: 'p', text: 'Every student reading a sublease listing wants the same six facts in the first three lines: monthly price, exactly what is included, the term dates, how far from campus, how many roommates and who they are, and whether it is furnished. Lead with all six. A listing that makes someone message you to learn the price loses to one that does not.' },
      { kind: 'p', text: 'Then be specific about the things that worry people: who the existing roommates are and what they are like, whether the utilities are a fixed add-on or variable, whether parking is included, and why you are leaving. "I am graduating in December" removes more suspicion than any amount of enthusiasm.' },

      { kind: 'h', text: 'Hours six to 72: be fast' },
      { kind: 'p', text: 'This is the part people lose on. Respond inside an hour, every time, including evenings. Offer a tour within a day, and offer a video walkthrough immediately for anyone who is out of town — many spring subletters are not in Tempe yet.' },
      { kind: 'p', text: 'Screen briefly but seriously: confirm they are an ASU student, ask what they do for income, and ask for one reference. Then move fast on paperwork — a written sublease agreement, the landlord consent you already have, and a traceable deposit payment. Do not accept a payment app transfer from someone you have not met, because the seller side of this market has its own scams.' },
    ],
    faqs: [
      { q: 'How fast can you sublease an apartment near ASU?', a: 'Within a few days if the price matches the sublease market, the photos are taken in daylight, the listing leads with price, term, and distance to campus, and you respond to inquiries within an hour.' },
      { q: 'Do I need landlord permission to sublease near ASU?', a: 'Almost always yes, and you should get it in writing before advertising. A sublease the landlord has not approved can be terminated, which leaves your subletter without a room and you holding their money.' },
      { q: 'How should I price a sublease to rent it quickly?', a: 'At or slightly below the cluster of comparable sublease prices, not at the rent you pay. A sublease competes with other subleases, and holding out above market costs you more in weeks of rent than it gains.' },
      { q: 'What makes a sublease listing rent fastest?', a: 'Price in line with the sublease market, eight daylight photos including two of the bedroom from opposite corners, a first line that states price, term, and distance to campus, and replies within an hour.' },
    ],
    related: ['asu-sublease-pricing-guide', 'asu-sublease-photos-that-rent', 'asu-sublease-agreement-arizona-law'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-sublease-spring-2027': {
    lede: 'If you are graduating in December, heading abroad, or just leaving Tempe for the spring, the window to place a subletter is narrow and it is open now. Demand for January move-ins peaks in the last ten days of December.',
    takeaways: [
      'Spring sublease demand near ASU concentrates in the final ten days of December and the first week of January.',
      'List before winter break rather than during it — students searching over break are looking at listings that already exist.',
      'Spring subleases typically rent below the original lease rate, because the term is short and mid-year.',
      'Offer a video walkthrough from the start; a large share of spring subletters are not in Tempe when they decide.',
    ],
    blocks: [
      { kind: 'p', text: 'The spring sublease market is small, sharp, and almost entirely compressed into about three weeks. Miss it and you are paying rent on an empty room until May.' },

      { kind: 'h', text: 'Who is actually looking' },
      { kind: 'list', items: [
        'Transfer students arriving for spring semester, who are often searching from another city.',
        'Students whose roommate arrangement collapsed over finals, which happens every single December.',
        'Students who went home for the fall and are returning for spring.',
        'International students arriving in January, who need something reliable and are the most cautious buyers in the market.',
      ] },
      { kind: 'p', text: 'Three of those four groups are not in Tempe when they decide. That single fact should shape your entire listing.' },

      { kind: 'h', text: 'The three-week schedule' },
      { kind: 'table', head: ['Window', 'What to do'], rows: [
        ['Now through mid-December', 'List. Photos shot in daylight, price set against sublease comps, landlord consent in hand.'],
        ['Mid to late December', 'Peak inquiry volume. Respond within the hour; offer same-day video tours.'],
        ['Late December', 'Close. Signed sublease agreement, deposit by traceable payment.'],
        ['First week of January', 'Last call — remaining searchers are urgent and will take a reasonable price.'],
        ['Mid-January onward', 'Demand falls sharply. Expect to discount or hold the room.'],
      ] },
      { kind: 'callout', title: 'List before you leave Tempe', text: 'Shoot the photos and post the listing while you are still in the apartment. Trying to produce a listing for a unit you are 2,000 miles away from, during the exact week demand peaks, is the most common way students miss this window.' },

      { kind: 'h', text: 'Price it for the calendar' },
      { kind: 'p', text: 'A January-to-July sublease is worth less per month than the 12-month lease it came from. The term is shorter, the start is mid-year, and the person taking it has fewer options to compare — but also less time to deliberate, which cuts both ways. Price against other spring subleases, and if you are still unlet by the first week of January, cut rather than wait.' },
      { kind: 'p', text: 'One option that often closes faster than a discount: offer to cover the first month utilities, or to leave the furniture. Both feel like a concrete gift and cost you less than two weeks of vacancy.' },

      { kind: 'h', text: 'Make it easy to say yes from far away' },
      { kind: 'steps', items: [
        'Record a single continuous video walkthrough — front door, bedroom, bathroom, kitchen, living room, and the walk to the street — and send it to every inquiry immediately.',
        'Name the roommates, their years, and their general habits. A remote subletter biggest fear is who is already living there.',
        'State the exact term dates and the exact monthly total including utilities.',
        'Offer a video call with the existing roommates. It converts, and it costs you ten minutes.',
        'Use a written sublease agreement and a traceable payment method, which also reassures a cautious remote buyer that you are legitimate.',
      ] },
    ],
    faqs: [
      { q: 'When should I list a spring sublease near ASU?', a: 'Before winter break. Demand concentrates in the final ten days of December and the first week of January, and students searching over break are looking at listings that are already posted.' },
      { q: 'How much less does a spring sublease rent for?', a: 'Typically below the original lease rate, because the term is short and starts mid-year. Price against other spring subleases rather than against your own rent, and cut rather than wait if you are unlet by early January.' },
      { q: 'Who looks for spring subleases at ASU?', a: 'Spring transfer students, students whose roommate arrangement collapsed over finals, students returning after a semester away, and international students arriving in January. Most of them are not in Tempe when they decide.' },
      { q: 'How do I sublease to someone who is out of town?', a: 'Record one continuous video walkthrough and send it with every reply, name the existing roommates, state exact dates and the all-in monthly total, offer a video call with the roommates, and use a written agreement with traceable payment.' },
    ],
    related: ['sublease-asu-apartment-72-hours', 'asu-graduating-december-2026-lease', 'asu-sublease-pricing-guide'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-graduating-december-2026-lease': {
    lede: 'You walk in December and your lease runs through July. There are four ways out and they are not equally priced — including the one most students never ask about, which is already written into the lease they signed.',
    takeaways: [
      'Four exits exist from a mid-term lease: sublease, assignment, a negotiated buyout, or paying through the term.',
      'Check your lease early termination clause first — many student leases near ASU contain a stated buyout, and students pay more than it by improvising.',
      'A sublease keeps your name on the lease and your liability intact; an assignment can transfer it entirely.',
      'Acting in December is materially cheaper than acting in February, because spring demand is seasonal.',
    ],
    blocks: [
      { kind: 'p', text: 'Graduating mid-lease is one of the most common financial problems ASU students face, and the amount it costs varies by a factor of five depending on which route you take and how early you take it.' },

      { kind: 'h', text: 'The four exits, ranked by what they typically cost' },
      { kind: 'table', head: ['Route', 'Typical cost', 'Your liability afterwards'], rows: [
        ['Sublease', 'Lowest — the gap between your rent and the sublease rate', 'Full. You remain on the lease.'],
        ['Assignment / lease takeover', 'Low, if the landlord permits it', 'Possibly none, if the landlord releases you in writing'],
        ['Negotiated buyout', 'A stated fee, often one to two months rent', 'None, once paid'],
        ['Pay through the term', 'Highest — every remaining month', 'None, but you have paid for an empty room'],
      ] },
      { kind: 'p', text: 'Most students default to the first or the last, and the middle two are frequently better.' },

      { kind: 'h', text: 'Read the early termination clause before anything else' },
      { kind: 'p', text: 'Many leases near ASU include a defined early termination option: a stated fee, a notice period, and a clean release. Students routinely sublease at a $150 monthly loss for seven months — more than a thousand dollars — when the lease offered a release for one month rent.' },
      { kind: 'p', text: 'Find that clause. If it exists, compare its number against your realistic sublease shortfall over the remaining term, and pick the smaller one.' },
      { kind: 'callout', title: 'Assignment is the underused option', text: 'An assignment transfers the lease to someone else. If the landlord agrees in writing to release you, your liability ends, which a sublease never does. Landlords often prefer this too — they get a tenant they screened themselves. Ask explicitly; it is rarely offered.' },

      { kind: 'h', text: 'Why December timing matters so much' },
      { kind: 'p', text: 'Spring demand near ASU is concentrated and brief. A room listed in early December competes for the transfer students, roommate-breakup refugees, and January arrivals who are all searching in the same three weeks. The same room listed in February is competing for nobody, because the market has moved on to pre-leasing for the following fall.' },
      { kind: 'p', text: 'So the cost of waiting is not linear. Six weeks of delay can be the difference between a full-price sublease and five months of carrying an empty room.' },

      { kind: 'h', text: 'The sequence' },
      { kind: 'steps', items: [
        'Pull the lease and read the early termination and subletting clauses. Note the exact fees and notice periods.',
        'Email the landlord, stating your graduation date and asking three specific questions: will they accept an assignment with a written release, what is the early termination fee, and will they consent to a sublease.',
        'Price a sublease against spring sublease comps to learn your realistic shortfall over the remaining term.',
        'Compare the three numbers — buyout fee, total sublease shortfall, and assignment cost — and pick the lowest.',
        'Execute in December. Whatever route you choose, do it while spring demand exists.',
      ] },
      { kind: 'p', text: 'One thing not to do: simply move out and stop paying. Under a joint and several lease your roommates become liable, the landlord can pursue you for the balance, and it can follow you into future rental applications and your credit at exactly the point in life when you are starting to need both.' },
    ],
    faqs: [
      { q: 'What are my options if I graduate in December with a lease through summer?', a: 'Four: sublease, assign the lease to someone else, pay a negotiated early termination fee, or pay through the term. Check the early termination clause in your lease first, since many state a buyout that is cheaper than a seven-month sublease shortfall.' },
      { q: 'Is subleasing or assigning a lease better?', a: 'An assignment is better if the landlord will release you in writing, because your liability ends. In a sublease your name stays on the lease and you remain responsible if the subletter stops paying.' },
      { q: 'Why should I act in December rather than February?', a: 'Spring demand near ASU is concentrated in late December and early January. By February the market has shifted to pre-leasing for the following fall, and a mid-year room becomes very hard to place.' },
      { q: 'What happens if I just move out and stop paying rent?', a: 'Under a joint and several lease your roommates become liable, the landlord can pursue you for the remaining balance, and the consequences can follow you into future rental applications and your credit history.' },
    ],
    related: ['asu-sublease-vs-lease-takeover', 'asu-sublease-spring-2027', 'asu-sublease-agreement-arizona-law'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-study-abroad-sublease': {
    lede: 'Managing a sublease from Barcelona is a different problem than managing one from Tempe. Who holds the keys, who collects the rent, and who deals with a failed air conditioner in July — all of it has to be arranged before you get on the plane.',
    takeaways: [
      'Everything that requires your physical presence must be completed before departure: photos, keys, the signed agreement, and the move-in walkthrough.',
      'Name a local point of contact, with the subletter agreement, for anything that requires someone to be there.',
      'Collect rent by a method that works across time zones and leaves a record; never rely on cash handoffs.',
      'Document the unit condition thoroughly before you leave, because you remain liable for damage to it.',
    ],
    blocks: [
      { kind: 'p', text: 'A study abroad sublease fails in one of two ways: the logistics were not finished before departure, or nobody in Tempe was responsible for anything. Both are fixable in the two weeks before you fly.' },

      { kind: 'h', text: 'Before you leave: the non-delegable list' },
      { kind: 'steps', items: [
        'Get landlord written consent to sublet. Do this first, because everything else depends on it.',
        'Shoot the photos and the video walkthrough while you are still in the unit and it is clean.',
        'Sign the sublease agreement in person if at all possible, and collect the deposit and first month before you fly.',
        'Photograph the unit condition exhaustively, with timestamps, exactly as you would at a move-in — this is the record that protects you at move-out.',
        'Hand over keys in person, and document which keys and how many.',
        'Do the move-in walkthrough with the subletter and both sign a condition checklist.',
      ] },
      { kind: 'callout', title: 'The condition record is the whole ballgame', text: 'You remain liable to your landlord for the state of the unit. If you cannot prove what it looked like the day you handed over the keys, you will absorb whatever the subletter does to it. Photograph everything, email it to yourself and to them, and keep it.' },

      { kind: 'h', text: 'Appoint someone local' },
      { kind: 'p', text: 'Pick a trusted friend who will be in Tempe for the whole term, tell the subletter who they are, and tell the landlord. Their job is narrow: be the person who can physically be there. A spare key with them is also the cheapest possible insurance against a lockout at 1am when you are nine hours ahead and asleep.' },

      { kind: 'h', text: 'Money across time zones' },
      { kind: 'p', text: 'Set rent to arrive several days before your own rent is due to the landlord, because you will be the one paying it if the subletter is late and you will not be in a position to chase them quickly. Use a traceable method with a record — not cash, not a handoff to a roommate.' },
      { kind: 'p', text: 'Also decide in advance, in writing, what happens if a payment is late. Vague goodwill does not survive a 5,000-mile distance and a time difference.' },

      { kind: 'h', text: 'Maintenance and the question of July' },
      { kind: 'p', text: 'Spell out in the agreement how maintenance works: the subletter reports issues to the landlord directly, in writing, and copies you. This matters most for air conditioning, because a Tempe AC failure in July is both urgent and expensive, and you do not want to discover it through an angry message three days in.' },
      { kind: 'list', items: [
        'Who the subletter contacts for repairs, and the written requirement to copy you.',
        'Who pays which utilities, and whose name the accounts stay in.',
        'What happens at the end of the term if you have not returned — who does the final clean and the handover.',
        'Whether the subletter may have their own guests or a partner staying, which is the usual source of roommate complaints in your absence.',
      ] },
      { kind: 'p', text: 'Finally, tell your remaining roommates everything. They are living with this person, they are jointly liable with you, and they will be the first to know if something goes wrong. A roommate who was not consulted is a roommate who will not help.' },
    ],
    faqs: [
      { q: 'Can I sublease my ASU apartment while studying abroad?', a: 'Yes, with written landlord consent. The key constraint is that everything requiring your physical presence — photos, the signed agreement, key handover, and the condition walkthrough — must be completed before you leave.' },
      { q: 'How do I manage a sublease from another country?', a: 'Appoint a trusted local point of contact in Tempe, set rent to arrive several days before your own rent is due, require the subletter to report maintenance to the landlord in writing and copy you, and document the unit condition exhaustively before departure.' },
      { q: 'Am I still responsible for my apartment while subleasing during study abroad?', a: 'Yes. In a sublease your name stays on the lease, so you remain liable for the rent and for damage to the unit. A thorough timestamped condition record from the day you handed over keys is your main protection.' },
      { q: 'What should a study abroad sublease agreement include?', a: 'Term dates, rent amount and due date, how rent is paid, who contacts the landlord for repairs, utility responsibility and account names, guest rules, and the end-of-term handover arrangement.' },
    ],
    related: ['asu-sublease-agreement-arizona-law', 'sublease-asu-apartment-72-hours', 'asu-sublease-summer-2027'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-sublease-summer-2027': {
    lede: 'Summer is the only season near ASU where supply clearly beats demand. If you need a subletter for May through July, you are competing with hundreds of near-identical rooms — and the students who fill them cut the price early rather than late.',
    takeaways: [
      'Summer is the weakest sublease market of the ASU year, because most students leave Tempe and few arrive.',
      'Listings posted in March and April fill more often than listings posted in May, when every departing student posts at once.',
      'Summer subleases rent at a substantial discount, and a partially covered room is better than an empty one.',
      'Non-student audiences — interns, summer program participants, and short-term workers — are the most reliable summer demand.',
    ],
    blocks: [
      { kind: 'p', text: 'Here is the structural problem. In August, thousands of students need rooms in Tempe. In May, thousands of students leave and almost nobody arrives. Every one of those departing students with a 12-month lease is trying to place a subletter in the same six weeks.' },
      { kind: 'p', text: 'This is not a listing-quality problem you can out-photograph. It is a supply problem, and it has to be answered with price and timing.' },

      { kind: 'h', text: 'List in March, not May' },
      { kind: 'p', text: 'The handful of people who genuinely want summer housing in Tempe — interns, summer session students, program participants, researchers — plan in March and April. By the time the May flood of listings arrives, those people have already chosen.' },
      { kind: 'table', head: ['When you list', 'What you are competing against'], rows: [
        ['March', 'Few other summer listings; the planners are searching'],
        ['April', 'Rising supply; still ahead of the wave'],
        ['May', 'Everyone. Hundreds of identical rooms, almost no new demand'],
        ['June', 'A shrinking pool of desperate searchers and desperate listers'],
      ] },

      { kind: 'h', text: 'Price it like a seasonal clearance' },
      { kind: 'p', text: 'The right mental model is not "what is my room worth." It is "what fraction of three months rent can I recover." A room that rents for $700 in the academic year may need to be $400–500 to move for the summer, and $450 recovered is better than $0 recovered while you pay the full $700.' },
      { kind: 'p', text: 'Decide your floor in advance — the number below which you would rather keep the room empty and use it for storage — and then move toward it decisively rather than in $25 steps over eight weeks.' },
      { kind: 'callout', title: 'Partial recovery counts', text: 'Students treat a discounted summer sublease as a loss. It is not. The comparison is not against your rent, it is against an empty room you are paying for anyway. Any rent collected is money you would not otherwise have.' },

      { kind: 'h', text: 'Look outside the student market' },
      { kind: 'list', items: [
        'Summer interns at Phoenix-area employers, who need exactly three months and are paid.',
        'Students in summer session or summer research programs, including visiting students from other universities.',
        'Incoming fall students who want to arrive early and get settled, a genuinely underserved group.',
        'Travelling healthcare and contract workers on short assignments, who are accustomed to short furnished terms.',
      ] },
      { kind: 'p', text: 'Several of these audiences value furnished and all-inclusive far more than price, which means leaving your furniture and bundling utilities can be worth more than another $50 off the rent.' },

      { kind: 'h', text: 'The other options' },
      { kind: 'p', text: 'If the room genuinely will not move, consider whether a shorter sublease covering only June and July is easier to place than a three-month one, whether a roommate wants the room for storage at a nominal rate, and whether your lease early termination clause makes exiting cheaper than carrying the summer. And next time, look hard at whether a 10-month lease exists; it costs more per month and removes this problem entirely.' },
    ],
    faqs: [
      { q: 'Why is it hard to find a summer subletter near ASU?', a: 'Because most students leave Tempe in May and few arrive, while every departing student with a 12-month lease lists at the same time. Supply far exceeds demand, which is the opposite of the August market.' },
      { q: 'When should I list a summer sublease at ASU?', a: 'March or April. The people who genuinely want summer housing in Tempe — interns, summer session students, program participants — plan then, and by May they have already chosen.' },
      { q: 'How much should I discount a summer sublease?', a: 'Substantially. The comparison is not against your academic-year rent but against an empty room you are paying for regardless, so partial recovery is a gain. Set a floor in advance and move toward it decisively.' },
      { q: 'Who rents summer sublets in Tempe besides students?', a: 'Summer interns at Phoenix-area employers, summer session and visiting research students, incoming fall students arriving early, and contract or travelling workers. Several of these groups value furnished and all-inclusive over the lowest price.' },
    ],
    related: ['asu-sublease-pricing-guide', 'asu-furnished-short-term-leases', 'sublease-asu-apartment-72-hours'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-sublease-pricing-guide': {
    lede: 'Students price subleases at whatever they happen to be paying, which is why so many sit empty. A sublease is a short, mid-year, inconvenient product, and it is priced against other subleases — not against leases.',
    takeaways: [
      'Your own rent is not the market price for a sublease; the comparison set is other subleases starting in the same month.',
      'Four discounts apply to a sublease: short term, mid-year start, inherited roommates, and the absence of choice over the unit.',
      'Furnished and all-inclusive pricing can recover much of the discount, because it is worth real money to a short-term renter.',
      'If a listing gets views but no inquiries, the price is wrong; if it gets inquiries but no tours, the listing is wrong.',
    ],
    blocks: [
      { kind: 'p', text: 'The most common sublease mistake is treating your rent as a floor. Your rent reflects a 12-month lease signed in peak season for a unit you chose. The person taking your sublease is getting a fraction of a term, starting mid-year, with roommates they did not pick. Those are not the same product.' },

      { kind: 'h', text: 'The four structural discounts' },
      { kind: 'list', items: [
        'Term length. A five-month commitment is worth less per month than a twelve-month one, from the landlord side and from yours.',
        'Mid-year start. Fewer people are searching in January than in August, and far fewer in May.',
        'Inherited roommates. The subletter cannot choose who they live with, which is a real cost to them.',
        'No choice of unit. They are not shopping the market for the right place, they are taking a specific room.',
      ] },
      { kind: 'p', text: 'Together these commonly mean a sublease rents below the lease rate. How far below depends almost entirely on the month.' },

      { kind: 'h', text: 'Build the comp set properly' },
      { kind: 'steps', items: [
        'Find subleases, not leases, with the same start month as yours.',
        'Narrow to the same distance band from campus — a half-mile difference moves the price meaningfully.',
        'Match the bedroom and bathroom arrangement, especially private versus shared bathroom.',
        'Note which are furnished and which include utilities, and adjust for it rather than ignoring it.',
        'Take the cluster, not the single highest listing. The highest listing is usually the one that has been sitting for a month.',
      ] },
      { kind: 'callout', title: 'The listing that has been up for six weeks is not a comp', text: 'An asking price nobody has paid is not evidence of value. Weight listings that rented, and the clustered middle of what is currently listed, over the optimistic outliers.' },

      { kind: 'h', text: 'Recover the discount with inclusions, not price' },
      { kind: 'p', text: 'Short-term renters value certainty and convenience disproportionately, because they are moving into a half-known situation for a few months. Three things are therefore worth more than their cost to you:' },
      { kind: 'table', head: ['Inclusion', 'Why it is worth more than it costs you'], rows: [
        ['Leave the furniture', 'They avoid buying and disposing of a bed and desk for five months'],
        ['Bundle utilities into one number', 'Removes their largest uncertainty, which is the July electric bill'],
        ['Include parking if you have it', 'Hard to arrange separately and expensive near campus'],
      ] },

      { kind: 'h', text: 'Diagnose a listing that is not moving' },
      { kind: 'p', text: 'Two different failures look identical from the outside, and they have opposite fixes.' },
      { kind: 'list', items: [
        'Plenty of views, no messages — the price is wrong. Nothing in your photos or description will fix a price problem, and incremental $25 cuts just prolong it.',
        'Messages but no tours — the listing is wrong. Usually a missing price, missing dates, missing utility numbers, or photos that do not show the bedroom clearly.',
        'Tours but no closes — the unit or the roommate situation is being discovered on arrival. Address it honestly in the listing; surprises at the door lose people.',
        'Nothing at all — wrong month. See the summer sublease problem, which is structural rather than fixable.',
      ] },
    ],
    faqs: [
      { q: 'How much should I charge for a sublease near ASU?', a: 'Price against other subleases starting in the same month and in the same distance band from campus, not against your own rent. Subleases carry structural discounts for short term, mid-year start, inherited roommates, and no choice of unit.' },
      { q: 'Why is my sublease not getting any inquiries?', a: 'If you are getting views but no messages, the price is too high — photos and description will not fix a price problem. If you are getting messages but no tours, the listing is missing the price, exact dates, or clear bedroom photos.' },
      { q: 'Should I include utilities in a sublease price?', a: 'Usually yes. A single all-in number removes a short-term renter biggest uncertainty, which in Tempe is the summer electricity bill, and it is typically worth more to them than the equivalent discount.' },
      { q: 'Should I leave my furniture for a subletter?', a: 'If you can, yes. It saves them buying and disposing of furniture for a few months, which makes your listing meaningfully more attractive at the same price.' },
    ],
    related: ['sublease-asu-apartment-72-hours', 'asu-sublease-summer-2027', 'asu-sublease-photos-that-rent'],
  },
}
