/*
 * The Fall 2027 cluster — guides for students searching now for an August 2027
 * move-in near ASU.
 *
 * `fall-2027-asu-housing-start-now` (in seasonal.ts) is the calendar: when to
 * act. This file is the help a student needs once they have started — the
 * pillar guide, what a February pre-lease commits them to, how to assemble a
 * roommate group, what the year actually costs, the summer gap between lease
 * terms, and the dorm-versus-first-lease decision.
 *
 * Money figures are checkable Tempe market ranges or arithmetic a student can
 * redo, never an invented survey.
 */

import type { ArticleBody } from './types'

export const FALL_2027_BODIES: Record<string, ArticleBody> = {
  // ───────────────────────────────────────────────────────────────────────────
  'fall-2027-asu-off-campus-housing-guide': {
    lede: 'This is the whole process of finding off-campus housing near ASU for Fall 2027, in the order it actually happens: work out the budget, pick the area, assemble the group, tour in February, sign in March, and move in August. Everything else in the Journal is a detail inside one of those six steps.',
    takeaways: [
      'The Fall 2027 leasing season near ASU runs from January to April 2027, peaks in February, and is effectively over by May for anything walkable to the Tempe campus.',
      'Houses near ASU are rented by the room, so the number that matters is your share, not the headline rent on the listing.',
      'Decide your budget and your maximum commute before you look at a single listing — those two numbers eliminate most of the market and make the rest a short list.',
      'Signing an August 2027 lease in February 2027 is normal and usually cheaper, but it commits you eight months before you move, so the lease terms matter more than the photos.',
      'A group of four that is not actually a group of four is the single most common reason a Fall 2027 plan collapses in March.',
    ],
    blocks: [
      { kind: 'p', text: 'Fall 2027 feels far away. It is not, in the sense that matters: the rooms you would most want for August 2027 will be signed for by other students between January and April 2027, and the ones still available in July are the ones nobody picked.' },
      { kind: 'p', text: 'That is the only genuinely counterintuitive thing about student housing. Everything else is ordinary work done in a sensible order. Here is the order.' },

      { kind: 'h', text: 'Step 1 — Fix two numbers before you browse' },
      { kind: 'p', text: 'Almost everyone starts by scrolling listings, falls in love with something unaffordable, and then spends two months comparing every subsequent place to it. Skip that. Write down two numbers first.' },
      { kind: 'list', items: [
        'Your monthly all-in ceiling: rent share plus utilities plus parking or transit plus internet. Not just rent — in Tempe the summer electricity bill is a real line item, not a rounding error.',
        'Your maximum one-way commute, in minutes, by the way you will actually travel. Walking, light rail, bus, bike, and driving-plus-parking produce four very different maps of the same city.',
      ] },
      { kind: 'p', text: 'Those two numbers are your search. Every filter you will ever use is a proxy for one of them.' },

      { kind: 'h', text: 'Step 2 — Understand that you are renting a room' },
      { kind: 'p', text: 'This is the thing national rental sites get wrong about the area around ASU. A four-bedroom house in Tempe listed at $2,800 is not a $2,800 decision for you. It is a $700 decision, if the house rents by the room and you have three other people.' },
      { kind: 'p', text: 'Pricing near a large university is per-bed far more often than per-unit, and the two leasing structures behind that are genuinely different contracts:' },
      { kind: 'table', head: ['', 'By-the-room lease', 'Whole-unit lease'], rows: [
        ['What you sign for', 'Your bedroom only', 'The entire property'],
        ['If a roommate leaves', 'Not your problem financially', 'The rest of you cover their share'],
        ['Who finds the replacement', 'The landlord', 'You'],
        ['Typical rent quoted', 'Per bed, per month', 'For the whole unit'],
        ['Best for', 'Groups that might change', 'A group you fully trust'],
      ] },
      { kind: 'p', text: 'By-the-room costs slightly more per bed, in exchange for not being jointly liable for four other people’s financial decisions. For most students signing eight months ahead — when friendships and plans can still change — that premium is the cheapest insurance in the process.' },

      { kind: 'h', text: 'Step 3 — Pick the area, then the building' },
      { kind: 'p', text: 'Around the Tempe campus, the price gradient is steep and it tracks walk time almost exactly. Each additional ten minutes of walking distance buys back a meaningful amount of rent. Four light rail stops out is a 15-minute ride and a different price band entirely.' },
      { kind: 'p', text: 'And if you are at West Valley, Polytechnic, or Downtown Phoenix, ignore Tempe pricing entirely. They are separate markets with their own inventory, their own commutes, and generally lower rents.' },

      { kind: 'h', text: 'Step 4 — Assemble the group before you tour' },
      { kind: 'p', text: 'A tour with a group that has not committed is a tour you will repeat. Before you book anything, you want names, a confirmed budget per person, and an answer to one uncomfortable question: who signs, and what happens if someone backs out in April?' },
      { kind: 'callout', title: 'The March collapse', text: 'The most common Fall 2027 failure will not be losing a bidding war. It will be a group of four that was never really four — one person stays in a dorm, one goes home for the summer and never comes back to the chat, and in March two people are holding a four-bedroom plan.' },

      { kind: 'h', text: 'Step 5 — Tour in February, sign in March' },
      { kind: 'steps', items: [
        'January 2027: browse without intent. You are calibrating what your ceiling actually buys, not shopping.',
        'Early February 2027: shortlist five to eight places and book tours in a cluster, ideally the same two days so you can compare them while they are fresh.',
        'Late February 2027: tour. Take photos of the things photos usually hide — the bathroom, the closet, the parking, the air conditioning unit, the walk from the door to the nearest bus stop.',
        'March 2027: decide, read the lease properly, and sign. This is the peak of the pre-leasing season and the deepest inventory you will see.',
        'April 2027: handle the paperwork tail — renters insurance, utility accounts, co-signer forms, and the deposit.',
        'August 2027: move in before classes start, not during the first week of them.',
      ] },

      { kind: 'h', text: 'Step 6 — Read the four clauses that actually matter' },
      { kind: 'p', text: 'You do not need to read a lease like a lawyer. You need to find four specific things and understand them exactly.' },
      { kind: 'list', items: [
        'The term: the precise start and end dates. An August 2027 start that ends in July 2028 is a 12-month lease, and you will pay for a summer you may not be in Tempe for.',
        'Liability: joint-and-several, or individual? This is the by-the-room question in legal language.',
        'What is included: which utilities, whether there is a cap on them, parking, internet, and trash.',
        'Fees beyond rent: admin fees, amenity fees, pet rent, and the late fee rule — including which day of the month it triggers.',
      ] },
      { kind: 'p', text: 'If something in those four is unclear, ask before you sign and get the answer in writing. A leasing office that will not put an answer in an email is answering a different question.' },

      { kind: 'h', text: 'What to do right now, in December 2026' },
      { kind: 'p', text: 'Nothing dramatic. Set the two numbers. Have the roommate conversation early, while it is still hypothetical and therefore easy. Then start browsing in January so that when the February inventory lands you already know a good price when you see one.' },
    ],
    faqs: [
      { q: 'When should I start looking for Fall 2027 housing near ASU?', a: 'Start browsing in January 2027, tour in February, and sign in March. The Fall 2027 leasing season near ASU peaks in February and is largely finished by May for anything within walking distance of the Tempe campus.' },
      { q: 'How much does off-campus housing near ASU cost for Fall 2027?', a: 'Budget by your room share, not the whole unit. A room in a shared house further from campus is the cheapest option, a room in a purpose-built student building near campus is the most expensive, and your all-in figure needs to include utilities, parking or transit, and internet on top of rent.' },
      { q: 'Is it better to lease by the room or rent a whole apartment at ASU?', a: 'By-the-room usually costs a little more per bed but means you are only liable for your own rent, and the landlord replaces a roommate who leaves. With a whole-unit lease you are typically jointly liable for everyone’s share, which is riskier when you sign eight months before moving in.' },
      { q: 'Can I sign a Fall 2027 lease without a co-signer?', a: 'Often yes. Many landlords near ASU accept proof of income, a larger deposit, or a guarantor service instead of a parental co-signer, and by-the-room student housing is generally the most flexible on this.' },
      { q: 'Is August 2027 too late to find housing near ASU?', a: 'It is not impossible, but the inventory left in August is what nobody chose earlier. You will have fewer options, less negotiating room, and a higher chance of a longer commute than if you had signed in March.' },
    ],
    related: ['fall-2027-asu-housing-start-now', 'asu-pre-lease-fall-2027-explained', 'fall-2027-asu-apartment-budget', 'fall-2027-asu-roommate-group-plan'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-pre-lease-fall-2027-explained': {
    lede: 'Pre-leasing is signing in February 2027 for a room you will not sleep in until August. It is the normal way housing near ASU is rented, it is usually the cheaper way, and it is also the only part of the process where a student signs a year-long financial commitment eight months before anything about their life is settled.',
    takeaways: [
      'A pre-lease is a binding lease, not a reservation — the start date is in the future, but the obligation begins the moment you sign.',
      'A holding or application fee is often non-refundable even if you never move in, so ask which of the fees you are paying would come back.',
      'The two things most likely to change between February and August are your roommate group and your financial aid, and neither is a reason a landlord has to release you.',
      'Pre-lease pricing is generally lower than the same room would cost in July, which is the actual incentive to sign early.',
      'Before you sign, confirm in writing what the unit you toured has to do with the unit you will get — "similar floor plan" is not the same as "this apartment".',
    ],
    blocks: [
      { kind: 'p', text: 'Here is the February conversation, almost verbatim. You tour a place in the second week of February. You like it. The leasing agent says the pricing is good for this week and there are three units left in that floor plan. Your group has to decide in about 48 hours whether to commit to living together for twelve months starting six months from now.' },
      { kind: 'p', text: 'That pressure is real, not a sales trick — the February inventory genuinely does move. But the decision is a lease, and it deserves five specific questions before anyone signs.' },

      { kind: 'h', text: 'Question 1 — Is this the unit, or a floor plan?' },
      { kind: 'p', text: 'Larger student buildings frequently pre-lease by floor plan rather than by apartment number. You tour a model unit, you sign for "a 4x4", and the specific apartment is assigned later — possibly in July. That is a legitimate way to do business, and it is also how someone ends up on the ground floor facing the dumpsters after touring a third-floor corner unit.' },
      { kind: 'p', text: 'Ask directly: am I signing for this apartment, or for this floor plan? If it is the floor plan, ask what you can specify — floor, building, or nothing at all — and get the answer in the email thread.' },

      { kind: 'h', text: 'Question 2 — Which of these payments come back?' },
      { kind: 'p', text: 'There are usually three or four separate payments at signing, and they behave completely differently.' },
      { kind: 'table', head: ['Payment', 'Typically refundable?', 'What to ask'], rows: [
        ['Application fee', 'No', 'Is it per person or per unit?'],
        ['Administrative fee', 'No', 'Is it waived if I sign this week?'],
        ['Holding or reservation fee', 'Sometimes, often credited to rent', 'Does it convert to rent or to the deposit?'],
        ['Security deposit', 'Yes, minus lawful deductions', 'What is the itemised move-out standard?'],
      ] },
      { kind: 'p', text: 'The one people get wrong is the third. A holding fee that "goes toward your first month" only goes toward your first month if you move in. If your plans change in April, that is usually money gone.' },

      { kind: 'h', text: 'Question 3 — What happens if my group changes?' },
      { kind: 'p', text: 'Between February and August, people transfer, study abroad, go home, fall out, or decide to stay in a dorm. A pre-lease signed in February is at maximum exposure to all of it.' },
      { kind: 'p', text: 'This is where by-the-room leasing earns its small premium. On an individual lease, a roommate leaving is the landlord’s vacancy. On a joint lease, it is your rent increase.' },
      { kind: 'callout', title: 'Ask about replacement, not just release', text: 'Few landlords will simply release a signer. Many will allow a qualified replacement to take over the spot. "Can I assign my spot to another student who passes screening?" is a far more productive question than "can I cancel?" — and the answer belongs in writing before you sign, not after you need it.' },

      { kind: 'h', text: 'Question 4 — What exactly does the term cover?' },
      { kind: 'p', text: 'Read the two dates. An "academic year" lease might run August to July, August to May, or ten months with a summer gap, and those are wildly different amounts of money. If the term runs through July 2028 and you intend to be home for the summer, you are paying for rooms in two cities unless you can sublease.' },
      { kind: 'p', text: 'So the follow-up question is whether subleasing is permitted, and under what conditions. A lease that forbids subleasing and runs twelve months is a twelve-month cost, whatever your summer plans are.' },

      { kind: 'h', text: 'Question 5 — Is the early price actually lower?' },
      { kind: 'p', text: 'Usually, for a good reason: a landlord who fills the building in February has eliminated the risk of an empty August, and will trade some rent for that certainty. That is the honest case for pre-leasing, and it is a real one.' },
      { kind: 'p', text: 'But verify it rather than assuming it. Note the quoted rent in February, then look at what the same floor plan is listed at in June. If the June number is lower, the building did not fill, and next year you will know to wait.' },

      { kind: 'h', text: 'The short version' },
      { kind: 'steps', items: [
        'Confirm whether you are signing for a unit or a floor plan.',
        'Separate the refundable money from the money that is gone the moment you pay it.',
        'Choose individual liability over joint liability unless you would lend each roommate a month of rent in cash.',
        'Read both dates in the term and ask whether subleasing is allowed.',
        'Get every verbal answer into an email before you sign, not after.',
      ] },
      { kind: 'p', text: 'Pre-leasing is not a trap. It is a trade: you give up flexibility and get a better price and a better room. Make the trade deliberately and it is a good one.' },
    ],
    faqs: [
      { q: 'What does pre-leasing mean for ASU student housing?', a: 'Pre-leasing means signing a lease months before the move-in date — typically signing in February or March 2027 for an August 2027 start. It is a binding lease, not a reservation, and the obligation starts when you sign.' },
      { q: 'Can I cancel a pre-lease for Fall 2027 if my plans change?', a: 'Usually not without a cost. Application and administrative fees are generally non-refundable, and most landlords will not simply release a signer. A better question to ask before signing is whether you may assign your spot to a qualified replacement student.' },
      { q: 'Is pre-leasing cheaper than waiting until summer?', a: 'Often yes, because a landlord who fills a building early avoids the risk of an empty August and will trade some rent for that certainty. Check it by comparing the February quote against what the same floor plan lists for in June.' },
      { q: 'Am I signing for a specific apartment when I pre-lease?', a: 'Not always. Many larger student buildings pre-lease by floor plan and assign the specific apartment later, sometimes as late as July. Ask explicitly whether you are signing for the unit you toured or for a floor plan.' },
      { q: 'What should I check in a Fall 2027 lease before signing?', a: 'The exact start and end dates, whether liability is individual or joint, which utilities are included and whether they are capped, every fee beyond rent including the late-fee rule, and whether subleasing is permitted.' },
    ],
    related: ['fall-2027-asu-off-campus-housing-guide', 'asu-lease-red-flags-scams', 'lease-mistakes-asu-students', 'fall-2027-asu-lease-dates-august-move-in'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'fall-2027-asu-roommate-group-plan': {
    lede: 'The Fall 2027 plans that fall apart will not fail at the leasing office. They will fail in a group chat in March, when a four-person plan turns out to have been two committed people, one maybe, and one person who stopped reading. Here is how to find out which one you have while it is still cheap to find out.',
    takeaways: [
      'Settle the group before you tour: a tour with uncommitted roommates is a tour you will do again.',
      'The three questions that predict whether a group survives are budget ceiling, lease length, and who pays if someone leaves — ask all three in January.',
      'On a joint lease you are financially responsible for your roommates; on a by-the-room lease you are not, which is why unsettled groups should lease individually.',
      'Signing as a smaller group than you planned is almost always better than signing a bigger place and hoping to fill it.',
      'One person collecting and forwarding everyone’s rent is a bank account, not a plan — pay the landlord separately if you can.',
    ],
    blocks: [
      { kind: 'p', text: 'Finding a place near ASU is a logistics problem. Finding it with other people is a negotiation problem wearing the logistics problem as a costume, and the negotiation is the part that goes wrong.' },
      { kind: 'p', text: 'The reason is that everyone agrees enthusiastically in the abstract and discovers the disagreements at the signing table. So move the disagreements earlier, to January, when they cost nothing.' },

      { kind: 'h', text: 'The three January questions' },
      { kind: 'p', text: 'Do not open with floor plans. Open with these, in one conversation, with actual numbers said out loud.' },
      { kind: 'steps', items: [
        'What is the most you will pay per month, all in? Not what you hope to pay — the number above which you are out. Say it as a figure. If the four numbers in the room differ by more than about 15%, you have two groups, not one.',
        'How long, and starting when? A twelve-month lease and a ten-month lease are different products, and someone who is going home for summer 2028 needs to say so in January rather than in May.',
        'If one of us leaves, who pays their rent? This is the one nobody asks. The honest answers are "the rest of us", "the landlord finds someone", or "we have not thought about it" — and the third answer is the one that becomes an argument.',
      ] },
      { kind: 'callout', title: 'Treat "yeah I’m in" as a draft', text: 'Verbal commitment in January is worth very little by March, through nobody’s bad faith — people’s plans genuinely change. The commitment that counts is being on a group text with a budget figure, a tour date in the calendar, and the deposit money available.' },

      { kind: 'h', text: 'Liability is the whole decision' },
      { kind: 'p', text: 'There are two ways a group can be on a lease near ASU, and the difference only shows up when something goes wrong — which is exactly why it has to be decided when things are fine.' },
      { kind: 'table', head: ['If a roommate stops paying', 'Individual / by-the-room lease', 'Joint lease'], rows: [
        ['Who owes the missing rent', 'Nobody but them', 'Everyone else on the lease'],
        ['Who finds a replacement', 'The landlord', 'Your group'],
        ['Your exposure', 'Your own rent only', 'The full unit rent'],
        ['Cost per bed', 'Slightly higher', 'Slightly lower'],
      ] },
      { kind: 'p', text: 'The rule of thumb: sign a joint lease only with people you would lend a month’s rent to in cash, today, without a conversation. For everyone else — including good friends you have not lived with — lease by the room and let the landlord carry the roommate risk. That is what the premium buys.' },

      { kind: 'h', text: 'Finding the fourth person' },
      { kind: 'p', text: 'Most groups near ASU are three people looking for a fourth, and the fourth is where the care goes. A stranger who matches on the things that cause actual friction is a better roommate than a friend-of-a-friend who does not.' },
      { kind: 'list', items: [
        'Sleep schedule, honestly stated. This causes more roommate failures than cleanliness does.',
        'Guests: how often, and overnight or not.',
        'Shared or separate groceries, and whether anyone cooks.',
        'Cleaning: who does what, and on what trigger — a schedule, or when it looks bad.',
        'Money reliability. Not "are you rich", but "do you pay things on the day they are due".',
      ] },
      { kind: 'p', text: 'And tour together. A place that one person loves and three people tolerate is a place three people will resent by October.' },

      { kind: 'h', text: 'Paying rent as a group' },
      { kind: 'p', text: 'If the landlord accepts individual payments, take it, every time. One roommate collecting everyone’s share and paying the landlord makes that person personally responsible for other people’s late payments, and it puts the late fee on their name when someone pays on the 4th.' },
      { kind: 'p', text: 'If you must pool, write down who owes what and when, keep it visible to everyone, and set the internal due date two days before the real one.' },

      { kind: 'h', text: 'If the group shrinks' },
      { kind: 'p', text: 'It happens, and it is survivable if it happens before you sign. Downsize the plan rather than keeping the four-bedroom and hoping. Three people in a three-bedroom is a stable arrangement; three people paying four shares is a group that will spend the year resentful about money.' },
      { kind: 'p', text: 'If the group shrinks after signing a joint lease, your options are a replacement the landlord will approve or paying the gap. That asymmetry — easy before signing, expensive after — is the whole reason the January conversation is worth having.' },
    ],
    faqs: [
      { q: 'When should ASU students lock in a roommate group for Fall 2027?', a: 'Settle the group in January 2027, before you start touring. The February pre-leasing peak moves too fast to resolve budget and commitment disagreements at the same time as choosing a place.' },
      { q: 'What should I ask potential roommates before signing a lease?', a: 'Their actual maximum monthly budget as a figure, how long a lease they want and when it starts, and who pays if one person leaves mid-lease. Then sleep schedule, guests, groceries and cleaning — the day-to-day friction points.' },
      { q: 'Is a joint lease or an individual lease better for roommates at ASU?', a: 'Individual by-the-room leases are safer for most students because you are only liable for your own rent and the landlord replaces a departing roommate. Joint leases cost slightly less per bed but make everyone responsible for everyone else’s share.' },
      { q: 'What happens if a roommate backs out before we move in?', a: 'Before anyone signs, you simply downsize the plan. After signing a joint lease, the remaining roommates usually owe the missing share unless the landlord approves a replacement — which is why the liability question has to be settled first.' },
      { q: 'Should one roommate collect rent and pay the landlord?', a: 'Avoid it if the landlord accepts individual payments. Pooling makes one person personally responsible for everyone else’s late payments and puts any late fee on their name.' },
    ],
    related: ['asu-roommate-matching-guide', 'asu-rent-split-roommates-math', 'fall-2027-asu-off-campus-housing-guide', 'asu-pre-lease-fall-2027-explained'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'fall-2027-asu-apartment-budget': {
    lede: 'Rent is most of what living off campus near ASU costs, but not all of it. The rest — a Tempe summer electricity bill, parking, internet, deposits, renters insurance, and the move-in month where you pay for two places at once — is what turns a budget that worked in March into a problem in August.',
    takeaways: [
      'Budget your all-in monthly figure, not rent: in Tempe, utilities, parking and internet routinely add a fifth to a third on top of a room’s rent.',
      'The Phoenix summer is the budget event of the year — a unit’s electricity bill in July can be several times its January bill, and an August lease start means you meet that bill immediately.',
      'Move-in costs are front-loaded: deposit, first month, application and admin fees typically land within a week of each other.',
      'Price every option by your own room share including utilities, which is the only number that compares a shared house to a per-bed student building fairly.',
      'Confirm whether an "all utilities included" rate is truly unlimited or capped with overage billing — near a desert campus that distinction is worth real money.',
    ],
    blocks: [
      { kind: 'p', text: 'Ask a student what their apartment costs and they will tell you the rent. Ask them in September what they actually paid in August and the number is noticeably larger, usually for three reasons they could have predicted in March.' },
      { kind: 'p', text: 'Here is the full shape of it, in the order the money leaves.' },

      { kind: 'h', text: 'The one-time cost of starting' },
      { kind: 'p', text: 'Signing and moving in is the most expensive month of the lease, and it does not repeat. Plan it as its own number rather than folding it into the monthly budget.' },
      { kind: 'list', items: [
        'Security deposit — in Arizona, a residential security deposit is capped at one and a half months’ rent, and it is refundable minus lawful deductions.',
        'First month’s rent, usually due at or before move-in.',
        'Application fee, per person, non-refundable.',
        'Administrative or amenity fees, often non-refundable and sometimes waived as a signing incentive — ask.',
        'Utility account setup or deposits, where the provider requires them.',
        'The furnishing and supplies spike: the bed, the desk, the pans, the shower curtain. Unfurnished is cheaper monthly and more expensive in week one.',
      ] },
      { kind: 'callout', title: 'The overlap month', text: 'If your lease starts in early August and you are also paying for somewhere in July — a summer sublease, a place back home, or a term that has not ended — you will pay two housing costs in the same month. It is the most common reason a carefully built budget breaks in its first week.' },

      { kind: 'h', text: 'The monthly number that matters' },
      { kind: 'p', text: 'Build it from the bottom. Your share of the rent, plus your share of everything else:' },
      { kind: 'table', head: ['Line', 'What to watch for'], rows: [
        ['Rent share', 'The per-bed figure, not the unit rent'],
        ['Electricity and cooling', 'Highly seasonal in Phoenix — the summer months dominate the annual total'],
        ['Water, sewer, trash', 'Often bundled and billed back as a flat per-resident charge'],
        ['Internet', 'Sometimes included in student buildings; rarely in a rented house'],
        ['Parking', 'A monthly space near the Tempe campus is a real cost, and a campus permit is a separate one'],
        ['Transit', 'A pass instead of a car — usually the cheapest commute line on the list'],
        ['Renters insurance', 'Frequently required by the lease, and one of the cheapest policies you will ever buy'],
        ['Pet rent', 'Monthly, and separate from the pet deposit'],
      ] },
      { kind: 'p', text: 'Add it up before you tour, not after you sign. A room that is $75 cheaper but excludes utilities and charges for parking is not cheaper.' },

      { kind: 'h', text: 'Why the summer bill is its own topic' },
      { kind: 'p', text: 'Cooling a Tempe apartment through July is not like heating one through a mild winter. The air conditioning runs most of the day, every day, for months, and the electricity bill tracks that. A unit whose bill is modest in February can be several times that in July.' },
      { kind: 'p', text: 'Which makes two things worth checking on every tour: how old the air conditioning unit is, and whether the windows have anything in front of them. A newer system and a shaded west-facing wall are not aesthetic details near Phoenix — they are the difference between two very different summer bills.' },

      { kind: 'h', text: 'Comparing options honestly' },
      { kind: 'p', text: 'The three shapes of off-campus housing near ASU trade off along the same axis, and the right answer depends entirely on which of your constraints binds hardest.' },
      { kind: 'table', head: ['', 'Room in a shared house', 'Older apartment complex', 'Purpose-built student building'], rows: [
        ['Rent per bed', 'Lowest', 'Middle', 'Highest'],
        ['Utilities', 'Usually separate, split by roommates', 'Usually separate', 'Often bundled, sometimes capped'],
        ['Furnished', 'Rarely', 'Rarely', 'Usually'],
        ['Lease structure', 'Often joint', 'Usually whole-unit', 'Usually by the room'],
        ['Roommate risk', 'Yours', 'Yours', 'The landlord’s'],
        ['Commute', 'Varies widely', 'Varies widely', 'Usually close to campus'],
      ] },
      { kind: 'p', text: 'If the binding constraint is money, a room in a shared house further out wins and it is not close. If it is certainty — first year off campus, roommates you do not know well, no car — the per-bed student building is buying you something real for the extra rent.' },

      { kind: 'h', text: 'A sanity check before you sign' },
      { kind: 'steps', items: [
        'Write your all-in monthly figure and multiply by the number of months in the term. That is the real size of the commitment you are signing in March.',
        'Write the move-in total separately: deposit, first month, and every non-refundable fee.',
        'Check both numbers against money you actually expect to have, with financial aid disbursement dates marked — aid arrives on a schedule, and rent is due on the 1st regardless.',
        'Then look at listings.',
      ] },
      { kind: 'p', text: 'Doing this in January costs twenty minutes. Discovering it in August costs considerably more.' },
    ],
    faqs: [
      { q: 'How much should I budget for an apartment near ASU in Fall 2027?', a: 'Budget your all-in monthly figure rather than rent alone: your per-bed rent share plus electricity, water and trash, internet, parking or a transit pass, and renters insurance. Those extras commonly add a fifth to a third on top of the rent.' },
      { q: 'How much is the security deposit for an apartment in Arizona?', a: 'Arizona law caps a residential security deposit at one and a half months’ rent, and it is refundable minus lawful deductions. Non-refundable charges must be described as non-refundable, so ask which of your move-in payments are deposits and which are fees.' },
      { q: 'Why are summer electricity bills so high near ASU?', a: 'Cooling an apartment through a Phoenix summer runs the air conditioning most of the day for months, so the July bill can be several times the January bill. Ask how old the AC unit is and whether windows get direct afternoon sun.' },
      { q: 'What are the move-in costs for a student apartment in Tempe?', a: 'Typically the security deposit, the first month’s rent, a per-person application fee, an administrative or amenity fee, possibly a utility deposit, and the one-off cost of furnishing an unfurnished place. These land within about a week of each other.' },
      { q: 'Is a shared house cheaper than a student apartment near ASU?', a: 'Per bed, usually yes — but it is often unfurnished, utilities are separate and split between roommates, and the lease is more likely to be joint, meaning you carry the roommate risk rather than the landlord.' },
    ],
    related: ['asu-off-campus-housing-cost-breakdown-2027', 'asu-utilities-summer-ac-cost', 'asu-security-deposit-arizona-law', 'fall-2027-asu-off-campus-housing-guide'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'fall-2027-asu-lease-dates-august-move-in': {
    lede: 'Two dates decide how much a Fall 2027 lease really costs you: the day it starts and the day it ends. Around ASU those dates do not line up with the academic calendar, and the mismatch produces two expensive problems — the gap between leases in summer 2027, and the summer you pay for in 2028 without living in it.',
    takeaways: [
      'Fall leases near ASU commonly start in early-to-mid August, which is before the semester begins — and after most spring leases have ended, leaving a July gap.',
      'A 12-month lease starting August 2027 ends in July 2028, meaning you pay for a summer month-for-month whether or not you are in Tempe.',
      'Ten-month and academic-year leases exist and cost more per month; the comparison that matters is total cost over the term, not the monthly rate.',
      'If subleasing is permitted, a 12-month lease is usually cheaper overall than a 10-month one; if it is forbidden, it frequently is not.',
      'Moving in a week before classes start, rather than during the first week, is the cheapest scheduling decision in the entire process.',
    ],
    blocks: [
      { kind: 'p', text: 'Student housing calendars are built around turnover, not around semesters. A landlord wants a unit emptied, cleaned, repaired and refilled with minimal vacant days, and that goal produces lease dates that look slightly wrong to a student reading them for the first time.' },
      { kind: 'p', text: 'Both of the resulting problems are solvable, and both are much cheaper to solve in March than in July.' },

      { kind: 'h', text: 'Problem one: the summer 2027 gap' },
      { kind: 'p', text: 'If your current lease ends in late July and your Fall 2027 lease starts in mid-August, you have a stretch of weeks with nowhere to live — or, in the other direction, a period where you are paying for both. Neither is unusual; both need a plan.' },
      { kind: 'list', items: [
        'Ask for an earlier start date. Sometimes available, sometimes prorated, and almost never offered unprompted.',
        'Ask your current landlord for a short extension at a prorated rate. A landlord facing an August turnover may prefer a paid July to an empty one.',
        'Take a summer sublease for the gap — around ASU, summer sublets are the most abundant and cheapest inventory of the year because demand collapses.',
        'Store your things and go home for the gap. Cheapest option, if the gap is a few weeks rather than two months.',
      ] },
      { kind: 'callout', title: 'Check the overlap before you sign, not after', text: 'Put your current lease end date and your prospective start date side by side while you still have negotiating power — which is before you sign, when the landlord wants your signature. Afterwards, the dates are simply facts.' },

      { kind: 'h', text: 'Problem two: the summer you pay for in 2028' },
      { kind: 'p', text: 'A twelve-month lease beginning in August 2027 runs through July 2028. If you go home for summer 2028, those months are rent for an empty room. The usual instinct is to find a ten-month lease instead, which solves it — at a higher monthly rate.' },
      { kind: 'p', text: 'Compare the totals rather than the rates. The arithmetic is simple and almost nobody does it:' },
      { kind: 'table', head: ['', '12-month lease', '10-month lease', '12-month plus a summer sublease'], rows: [
        ['Monthly rate', 'Lower', 'Higher', 'Lower'],
        ['Months you pay for', '12', '10', '12, with some recovered'],
        ['Summer flexibility', 'Only if subleasing is allowed', 'Built in', 'Yes'],
        ['Main risk', 'Not finding a subletter', 'None', 'A subletter falling through'],
        ['Usually cheapest overall', 'If subleasing is permitted', 'If it is not', 'Most often'],
      ] },
      { kind: 'p', text: 'Which is why the single most valuable clause to check before signing a Fall 2027 lease is the sublease clause. A twelve-month lease that permits subleasing is a ten-month lease with an option attached. One that forbids it is twelve months, full stop.' },

      { kind: 'h', text: 'What the dates on your lease should say' },
      { kind: 'steps', items: [
        'The exact start date, not "August". Prorated or full first month — ask which.',
        'The exact end date, and whether the lease converts to month-to-month afterwards or simply terminates.',
        'The notice period for not renewing. Often 60 days, which means a decision in spring 2028 that is easy to forget about.',
        'Whether subleasing or assignment is permitted, and what approval it requires.',
        'The key handover time on move-in day. "August 10" and "after 3pm on August 10" are different if you have driven in from out of state.',
      ] },

      { kind: 'h', text: 'Move in before classes, not during them' },
      { kind: 'p', text: 'The first week of a semester is the worst week of the year to be assembling furniture and arguing with a utility provider. If the lease allows a start date a week before classes begin, take it. A few extra days of rent buys an unpacked apartment, working internet, and a first week of classes you actually attend.' },
      { kind: 'p', text: 'It is also the week when every other student in Tempe is moving, so the elevators, the loading zones and the moving trucks are all contested. Arriving slightly early is not just calmer, it is faster.' },
    ],
    faqs: [
      { q: 'When do Fall 2027 leases start near ASU?', a: 'Most fall leases near ASU start in early-to-mid August 2027, before the semester begins. Exact dates vary by property, so confirm the precise start date and the key handover time rather than relying on "August".' },
      { q: 'Do I have to pay rent over the summer on a 12-month lease?', a: 'Yes. A 12-month lease starting in August 2027 runs through July 2028, and rent is due for those summer months whether or not you are living there — unless the lease permits you to sublease the room.' },
      { q: 'Is a 10-month lease better than a 12-month lease at ASU?', a: 'Compare total cost over the term, not the monthly rate. A 10-month lease costs more per month but you pay fewer months. A 12-month lease is usually cheaper overall if subleasing is permitted, and often not if it is forbidden.' },
      { q: 'What do I do about the gap between my old lease ending and my new one starting?', a: 'Ask for an earlier start date, ask your current landlord for a prorated extension, take a summer sublease for the gap, or store your belongings and go home. Summer sublets near ASU are the cheapest inventory of the year.' },
      { q: 'How early should I move in before classes start?', a: 'About a week. Moving in during the first week of the semester means assembling furniture and setting up utilities while classes are starting, and it is also the week every other student is moving.' },
    ],
    related: ['asu-pre-lease-fall-2027-explained', 'asu-sublease-summer-2027', 'asu-furnished-short-term-leases', 'fall-2027-asu-off-campus-housing-guide'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'fall-2027-asu-dorm-or-first-lease': {
    lede: 'Some time in spring 2027, ASU will ask whether you are renewing campus housing for the fall. The honest answer is that moving off campus is usually cheaper and almost always more work, and the deciding factor is rarely money — it is whether you are ready to be the person who calls the landlord when the air conditioning fails in July.',
    takeaways: [
      'Compare the two options over twelve months, not nine: a campus contract covers the academic year, while an off-campus lease usually runs a full year and includes utilities you pay yourself.',
      'Off-campus living is generally cheaper per month and adds costs a dorm does not have — utilities, internet, furniture, groceries, and either parking or a transit pass.',
      'The campus housing renewal deadline in spring 2027 lands near the peak of off-campus pre-leasing, so you have to evaluate both at once.',
      'If you have no roommate group settled by February, leasing an individual room off campus is lower risk than committing to a joint lease you might not be able to fill.',
      'Decline a campus renewal only once you hold a signed lease — an agreement in principle among friends is not one.',
    ],
    blocks: [
      { kind: 'p', text: 'This decision gets framed as a money question and then decided on feelings, which is backwards. Do the money first, because it is quick and it usually has a clear answer. Then make the actual decision, which is not about money at all.' },

      { kind: 'h', text: 'Do the comparison over the same months' },
      { kind: 'p', text: 'The most common error here is comparing a nine-month housing contract to a twelve-month lease and concluding that off campus is expensive. They are different products covering different amounts of time.' },
      { kind: 'p', text: 'Build both columns the same way: total cost over twelve months, including everything you would have to buy in each scenario.' },
      { kind: 'table', head: ['', 'On campus', 'Off campus'], rows: [
        ['Term', 'Academic year', 'Usually 12 months'],
        ['Housing charge', 'One figure, billed with tuition', 'Monthly rent, due on the 1st'],
        ['Utilities', 'Included', 'Yours — and Tempe summers are the big one'],
        ['Internet', 'Included', 'Usually yours'],
        ['Furniture', 'Included', 'Yours, unless the unit is furnished'],
        ['Food', 'Often a required meal plan', 'Groceries, which is cheaper and more work'],
        ['Summer', 'Usually not covered', 'Covered, and paid for'],
        ['Commute', 'Walking', 'Walk, light rail, bike, or parking'],
      ] },
      { kind: 'p', text: 'Run your own figures through that table and the answer is usually that off campus wins on cost — particularly if you share a house, cook, and do not keep a car. It wins by less than people expect, though, because the included-utilities row is doing real work in the summer.' },

      { kind: 'h', text: 'The part that is not about money' },
      { kind: 'p', text: 'Off campus, you are the one who signs a binding contract, pays rent on a date whether or not financial aid has arrived, submits the maintenance request, chases the roommate who is late, and reads the lease when there is a dispute. On campus, someone else does all of that.' },
      { kind: 'p', text: 'That is not a warning. For many students it is precisely the appeal, and a first lease is one of the more useful things to learn to manage. But it is the actual trade being made, and it should be made knowingly.' },
      { kind: 'quote', text: 'The question is not "can I afford this". It is "am I willing to be the person responsible for this" — twelve months from now, in a July when something breaks.' },

      { kind: 'h', text: 'The timing collision' },
      { kind: 'p', text: 'Spring 2027 will ask you to decide on campus housing at roughly the same time as the off-campus market peaks in February. That is awkward, and it has one practical implication: you cannot wait for one process to resolve before engaging with the other.' },
      { kind: 'steps', items: [
        'January 2027: build both twelve-month columns with real numbers. Half an hour of arithmetic.',
        'January 2027: have the roommate conversation — budget ceilings, lease length, who covers a departure. If no group forms, that is information, not failure.',
        'February 2027: tour off-campus places while watching the renewal deadline. Touring commits you to nothing.',
        'Before the renewal deadline: decide. If off campus, sign before you decline the renewal, not after.',
        'March and April 2027: paperwork — co-signer or income proof, renters insurance, deposit, utility accounts.',
      ] },
      { kind: 'callout', title: 'Do not decline a renewal on the strength of a plan', text: 'A signed lease is a plan. A group chat in which four people have agreed in principle is not. Decline campus housing once you have a lease with your name on it, and you eliminate the single worst outcome available in this decision.' },

      { kind: 'h', text: 'If you go off campus, start here' },
      { kind: 'list', items: [
        'Lease by the room if your group is anything less than certain — you are then liable only for your own rent.',
        'Set your all-in monthly ceiling including utilities before browsing, so you can recognise a good price instead of debating one.',
        'Check whether you need a co-signer, and if you do, ask that person in January rather than at signing.',
        'Buy renters insurance; it is usually required by the lease and among the cheapest policies that exist.',
        'Pick the commute you will actually do in August heat, not the one that looks fine on a map in February.',
      ] },
      { kind: 'p', text: 'And if you renew on campus for another year, that is a legitimate answer too. There is a reason the off-campus wave is largest among rising juniors rather than rising sophomores.' },
    ],
    faqs: [
      { q: 'Is living off campus cheaper than the dorms at ASU?', a: 'Usually yes per month, especially if you share a house, cook rather than buy a meal plan, and do not keep a car. Compare over twelve months though — a campus contract covers the academic year with utilities included, while an off-campus lease typically runs a full year with utilities on you.' },
      { q: 'When do I have to decide whether to renew ASU campus housing for Fall 2027?', a: 'Campus housing renewal decisions come up in spring 2027, which collides with the February peak of off-campus pre-leasing. You have to evaluate both at the same time rather than waiting for one to resolve.' },
      { q: 'Should I sign an off-campus lease before declining my dorm renewal?', a: 'Yes. Decline campus housing only once you have a signed lease with your name on it. An agreement in principle among roommates is not a lease, and losing both options is the worst outcome available here.' },
      { q: 'What do I pay off campus that I do not pay in a dorm?', a: 'Electricity and cooling, water and trash, internet, furniture if the unit is unfurnished, groceries, renters insurance, and either parking or a transit pass. The Phoenix summer electricity bill is the one that surprises people most.' },
      { q: 'What if I cannot find roommates for Fall 2027?', a: 'Lease an individual room rather than committing to a joint lease you may not be able to fill. By-the-room student housing near ASU is designed for exactly this, and the landlord carries the risk of an empty bedroom instead of you.' },
    ],
    related: ['asu-sophomore-moving-off-campus', 'fall-2027-asu-apartment-budget', 'fall-2027-asu-roommate-group-plan', 'fall-2027-asu-off-campus-housing-guide'],
  },
}
