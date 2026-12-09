/*
 * Free listings — the December 2026 change, written for the two people it is
 * for: a student subleasing a semester and an owner with a house near campus.
 *
 * House rule these three follow strictly: every claim about what free covers
 * is checkable against the product, and the limit is stated in the same breath
 * as the offer. A free listing is fully public and it collects real inquiries;
 * what a plan buys is the student's contact details and the rest of the
 * portal. An article that sold the first half and buried the second would be
 * found out by the first person who posted a room.
 */

import type { ArticleBody } from './types'
import { PLANS, formatUsd } from '@/lib/landlordPlans'

// Prices are interpolated, never typed. landlordPlans.ts is the one price list
// (npm run verify:pricing), and a number re-typed into prose is a number that
// goes stale silently — in the surface a prospect reads most carefully.
const STARTER = formatUsd(PLANS.starter.priceCents)
const GROWTH = formatUsd(PLANS.growth.priceCents)
const UNLIMITED = formatUsd(PLANS.unlimited.priceCents)
const GROWTH_LIMIT = PLANS.growth.propertyLimit

export const FREE_LISTINGS_BODIES: Record<string, ArticleBody> = {
  // ───────────────────────────────────────────────────────────────────────────
  'list-your-place-free-near-asu': {
    lede: 'As of December 2026, posting a place on HomeHive costs nothing. Write the listing, hit publish, and it is live to every student browsing housing near ASU — no review queue, no card, no plan. This is what changed, why, and exactly where the paid line now sits.',
    takeaways: [
      'Posting is free and the listing is public immediately — the same page, the same search results, the same homepage as any paid listing.',
      'You can keep up to three places listed on a free account, and a room, a sublease and a whole house all count the same.',
      'You do not need an account to write a listing; you need one to claim it.',
      'A free listing collects real inquiries and you are emailed about every one — with the student’s name, email and phone masked until a plan is active.',
      'What a plan buys is the contact details and the portal around them: screening, tours, leases, online rent. Not visibility.',
    ],
    blocks: [
      { kind: 'p', text: 'A listing on HomeHive used to need three things before a student could see it: our approval, your own Live switch, and a paid plan. The third one is gone.' },
      { kind: 'p', text: 'Write your place up, claim it to an account, and it is published — live, promoted, and open to inquiries from the second it is saved. Nothing about the page a student lands on is different from a paying landlord’s page, because it is the same page.' },

      { kind: 'h', text: 'Why we moved the line' },
      { kind: 'p', text: 'Charging for visibility meant charging for the one thing neither side could judge yet. A student subleasing a room in January does not know whether HomeHive will fill it, and asking for a card before they find out is asking them to bet on us. Most of them went back to the group chat, which is free and asks for nothing.' },
      { kind: 'p', text: 'So the price moved one step down the funnel, to the moment the platform has done something: a real student asked about your place. That is the thing worth money, and it is the only thing we charge for.' },
      { kind: 'quote', text: 'Listing is free. What costs money is answering the student back.' },

      { kind: 'h', text: 'What free actually covers' },
      { kind: 'list', items: [
        'Your listing live on HomeHive, in search results, on the homepage grid, and with its own public page you can send anywhere.',
        'Up to three properties on one free account — a spare room, a spring sublease and a whole house all count the same.',
        'Photos, rent, availability, house rules, a FAQ section, and a map pin, all editable whenever you like.',
        'Real inquiries from students, and an email from us every time one arrives.',
        'No review queue, no waiting period, no card on file, and no listing fee of any kind.',
      ] },

      { kind: 'h', text: 'What a plan is for' },
      { kind: 'p', text: 'When a student inquires on a free listing, we email you about it immediately. The facts in that email are real — a real person, on a real date, about your place — but their name, email and phone are masked. A plan unlocks them, and with them the rest of the portal.' },
      { kind: 'table', head: ['', 'Free listing', 'With a plan'], rows: [
        ['Live to students', 'Yes, immediately', 'Yes, immediately'],
        ['Public page, search and homepage', 'Yes', 'Yes'],
        ['Inquiries collected', 'Yes', 'Yes'],
        ['Student’s name, email and phone', 'Masked', 'In full, no per-lead fee'],
        ['Screening and background checks', 'No', 'Yes'],
        ['Tours, leases and e-signature', 'No', 'Yes'],
        ['Online rent and maintenance', 'No', 'Yes'],
        ['Properties on the account', 'Up to 3', '1, 5, or unlimited by tier'],
      ] },
      { kind: 'callout', title: 'Why we mask instead of hiding', text: 'A locked inquiry you cannot see at all is indistinguishable from no inquiry, and we would rather you could tell. The masked row keeps the shape of the real thing — the email domain, the area code, the move-in month — so you can judge whether answering is worth it before you pay for the ability to.' },

      { kind: 'h', text: 'Posting it, start to finish' },
      { kind: 'steps', items: [
        'Open the listing form. No login, no account, nothing to install.',
        'Answer the questions — what kind of place it is, where, how many rooms, the rent, when it is available. Most people finish in a few minutes on a phone.',
        'Add photos. This is the part that decides whether anyone inquires, so it is worth the ten minutes.',
        'Make an account with your email and a six-digit code. Your draft comes with you.',
        'That is publish. The listing is live, and we email you when a student asks about it.',
      ] },

      { kind: 'h', text: 'For students, specifically' },
      { kind: 'p', text: 'If you are an ASU student subleasing a semester, handing a lease to someone else, or filling an empty room in a house you already rent, you are the person this change was made for. You post the same way a landlord does and you pay the same amount: nothing.' },
      { kind: 'p', text: 'And in a market where deposit scams are the default risk, a listing on a platform that verifies its hosts is worth more to the person answering it than a post in a group of nine thousand people.' },

      { kind: 'h', text: 'What has not changed' },
      { kind: 'list', items: [
        'Students never pay. Browsing, inquiring, touring, signing and paying rent are free for renters and always have been.',
        'Listings are still reviewed for ownership and red flags. Free does not mean unmoderated.',
        'You still control the listing. Nothing goes live until you claim it, and you can take it down whenever you want.',
        'Plans are still flat monthly prices based on how many properties you list — never a commission, never a per-lead charge.',
      ] },
    ],
    faqs: [
      { q: 'Is it free to list a place on HomeHive?', a: 'Yes. Posting a room, a sublease, a lease takeover or a whole house near ASU is free, and the listing goes live to students the moment you post it. There is no review queue and no card required, and you can keep up to three places on a free account.' },
      { q: 'Will my free listing actually be visible to students?', a: 'Yes — it is the same public page, the same search results and the same homepage placement as a paid listing. Visibility is no longer what a plan buys.' },
      { q: 'What does a landlord plan on HomeHive actually unlock?', a: 'The contact details of students who inquire, plus screening and background checks, tours, leases and e-signature, online rent collection and maintenance tracking. Plans are priced only by how many properties you list.' },
      { q: 'What happens when a student inquires on a free listing?', a: 'We email you straight away. The details are real but the student’s name, email and phone are masked until a plan is active, so you can see that the interest exists before deciding whether to pay to answer it.' },
      { q: 'Do I need an account to post a listing?', a: 'Not to write it. The form takes no login and saves your draft with a link back to it. You create an account — email and a six-digit code, no password — to claim the listing, and claiming is what publishes it.' },
      { q: 'How many places can I list for free?', a: 'Three. A spare room, a sublease and a whole property all count as one each, and nothing on the free tier asks for a payment method.' },
    ],
    related: ['free-sublease-listing-asu-students', 'free-rental-listing-asu-landlords', 'sublease-asu-apartment-72-hours'],
    cta: { text: 'Post your place free', sub: 'Live to ASU students the moment you publish. No account needed to write it.', href: '/list-your-place', label: 'Write my listing →' },
  },

  // ───────────────────────────────────────────────────────────────────────────
  'free-sublease-listing-asu-students': {
    lede: 'You are leaving Tempe for a semester and you still owe rent on a room. Posting that room on HomeHive is free, takes about as long as writing the Facebook post, and reaches students who are searching for exactly what you have instead of scrolling past it.',
    takeaways: [
      'Posting a sublease is free, needs no account to write, and goes live to students immediately.',
      'The listing is searchable by the things a subletter filters on — distance to campus, rent, room count, move-in month — which a group-chat post is not.',
      'Write the dates and the rent into the listing itself; a sublease hidden behind "DM me" gets DMs from nobody serious.',
      'Your name stays on the original lease, so screen whoever answers and get the sublease in writing regardless of where you found them.',
    ],
    blocks: [
      { kind: 'p', text: 'The semester you are not in Tempe is still a semester you are paying for. Study abroad, a summer internship in another state, graduating in December with a lease that runs to July — the arithmetic is the same and it is unforgiving: an unfilled room is four or five figures out of your own pocket.' },
      { kind: 'p', text: 'So the listing matters, and until December 2026 putting one on HomeHive cost money. It does not any more.' },

      { kind: 'h', text: 'Free, and what that means exactly' },
      { kind: 'list', items: [
        'You write the listing without an account — open the form and answer the questions.',
        'You make an account at the end, with an email and a six-digit code, and that publishes it.',
        'It is live to students the same minute. No review queue, no card, no plan.',
        'Students inquire and we email you about every inquiry. Their contact details are masked until a plan is active, which is the one thing HomeHive charges for.',
      ] },
      { kind: 'callout', title: 'The honest limit', text: `A free sublease listing collects real interest and tells you about it, but you need a plan from ${STARTER}/month to read the student’s name, email and phone and reply through HomeHive. Most students subleasing one room start one for the month they are filling it and cancel afterwards.` },

      { kind: 'h', text: 'Why this beats the group chat' },
      { kind: 'p', text: 'A post in an ASU housing group reaches whoever happens to be scrolling in the next hour and then sinks. A listing is still there in March, and it is findable by the filters a subletter actually uses: how far from campus, how much, how many bedrooms, available when.' },
      { kind: 'p', text: 'The other half is trust. Deposit scams are the ordinary risk in off-campus housing, and a stranger’s Marketplace post is indistinguishable from one. A listing on a platform that verifies hosts is easier for a cautious person to answer — and cautious people are the ones who pay on time.' },
      { kind: 'table', head: ['', 'Facebook group post', 'HomeHive listing'], rows: [
        ['Cost', 'Free', 'Free'],
        ['Lifespan', 'Hours, then buried', 'Until you take it down'],
        ['Found by search filters', 'No', 'Yes — rent, beds, distance, dates'],
        ['Host verification', 'None', 'ID and ownership checks'],
        ['Photos in a fixed layout', 'Whatever fits the post', 'A full listing page'],
        ['Reaches students not in Tempe yet', 'Rarely', 'Yes, they search before they arrive'],
      ] },

      { kind: 'h', text: 'What to put in the listing' },
      { kind: 'steps', items: [
        'The exact dates. "Spring semester" is not a date; 7 January to 31 May is. Dates are the single most common reason a promising inquiry goes quiet.',
        'The rent, and whether utilities are in it. Hiding the number to "qualify" people only filters out the serious ones.',
        'Which room, in what kind of place — a private room in a four-bedroom house with three other students is a different product from a studio, and the person who wants one does not want the other.',
        'Distance to campus, honestly, plus how you get there: walk, bike, light rail, or a parking space you are handing over.',
        'Eight photos, in daylight, including the bedroom from two angles and the bathroom they would actually use.',
        'Whether your landlord has approved a sublet. If you have not asked yet, ask before you advertise.',
      ] },

      { kind: 'h', text: 'Free listing, same obligations' },
      { kind: 'p', text: 'One thing a free listing does not change: in a sublease, your name stays on the original lease. If your subletter stops paying in February, your landlord comes to you. That is survivable, and it is only survivable on paper — written landlord consent, a signed sublease with the dates and the rent in it, a deposit, and photos of the condition on the day you hand over the keys.' },
      { kind: 'p', text: 'Spend twenty minutes screening whoever answers, too: are they an ASU student or employed, can they produce the deposit and first month now rather than later, and will they say so on a phone call. That is enough for a student sublease.' },
    ],
    faqs: [
      { q: 'Can ASU students post a sublease on HomeHive for free?', a: 'Yes. Posting a sublease, a lease takeover or a spare room is free and the listing is live to students immediately. You do not need an account to write it, only to claim it, and nothing on the free tier asks for a card.' },
      { q: 'Is a HomeHive sublease listing better than a Facebook group post?', a: 'Both are free, but a listing stays up and is findable by the filters subletters search with — rent, bedrooms, distance to campus, move-in dates — while a group post is buried within hours. HomeHive also verifies hosts, which matters to anyone who has read about deposit scams.' },
      { q: 'What does it cost to reply to someone who inquires on my sublease?', a: `A plan from ${STARTER}/month unlocks the contact details of students who inquire, along with screening, tours, leases and online rent. Until then we email you about every inquiry with the student’s name, email and phone masked.` },
      { q: 'Do I need my landlord’s permission to sublease near ASU?', a: 'Almost certainly. Most leases in Tempe require written landlord consent to sublet and some prohibit it outright, so read your subletting clause and get consent in writing before you advertise the room.' },
      { q: 'Am I still responsible for rent after I sublease my room?', a: 'Yes. A sublease is a second agreement between you and the subletter and does not change your obligations under the original lease. If they stop paying, the landlord pursues you, which is why the paperwork and a deposit matter.' },
    ],
    related: ['list-your-place-free-near-asu', 'sublease-asu-apartment-72-hours', 'asu-sublease-agreement-arizona-law'],
    cta: { text: 'List your sublease free', sub: 'Two minutes, no account to start, live to ASU students right away.', href: '/list-your-place?kind=sublease', label: 'Post my sublease →' },
  },

  // ───────────────────────────────────────────────────────────────────────────
  'free-rental-listing-asu-landlords': {
    lede: 'Zillow charges you to be seen. Marketplace buries you for free. HomeHive now does neither: listing your Tempe rental costs nothing and it is live to ASU students the same day, with the paid line drawn at the inquiries it earns rather than at the listing itself.',
    takeaways: [
      'Listing is free for up to three properties, with no card and no review queue, and a free listing appears exactly where a paid one does.',
      'Every inquiry on a free listing is emailed to you with the student’s name, email and phone masked — you can see the demand before you pay to act on it.',
      `A plan from ${STARTER}/month unlocks those details plus screening, tours, leases, e-signature, online rent and maintenance. Priced by property count, never per lead and never as commission.`,
      'Posting free is a cheap way to price-test a unit: a room with no inquiries in two weeks is priced wrong, and that answer costs nothing to get.',
    ],
    blocks: [
      { kind: 'p', text: 'If you own a house, a condo or a few units within biking distance of ASU, your listing problem has never been inventory. It has been that every platform charges you for attention and then sells the same attention to the listing above yours.' },
      { kind: 'p', text: 'Since December 2026, HomeHive does not charge for the listing at all. Set the property up, publish it, and students see it — the same public page, search placement and homepage grid a paying landlord gets.' },

      { kind: 'h', text: 'Where the money is now' },
      { kind: 'p', text: 'A free listing collects real leads. When a student inquires, you get an email about it immediately, with the facts intact and the identity masked: the email domain, the area code, the month they want to move. A plan unlocks the full details and the portal around them.' },
      { kind: 'p', text: 'That is a deliberately awkward thing to charge for, and it is the honest one. We would rather be paid at the point where the platform has produced something than at the point where you are hoping it will.' },
      { kind: 'table', head: ['Platform', 'What you pay to be seen', 'Audience'], rows: [
        ['Zillow / Redfin', '$30–$300 per month per listing, typical range', 'Whole metro, all renter types'],
        ['Facebook Marketplace', 'Nothing, and nothing is ranked', 'Everyone, including scammers'],
        ['HomeHive', 'Nothing', 'ASU and Tempe student renters only'],
      ] },
      { kind: 'callout', title: 'What a plan costs, stated plainly', text: `Starter is ${STARTER}/month for one property, Growth ${GROWTH} for up to ${GROWTH_LIMIT}, Unlimited ${UNLIMITED} for any number. Every tier is the whole product — paying more only raises the property count — and there is no per-lead charge, no setup fee and no commission when a room fills.` },

      { kind: 'h', text: 'What free is genuinely good for' },
      { kind: 'list', items: [
        'Price discovery. Publish at your number and watch. A well-photographed room near campus with no inquiries in two weeks is priced above the market, and that is a cheap, fast answer to a question that otherwise costs you a vacant month.',
        'Testing whether student renters are your market at all, before committing to the tooling that serves them.',
        'The in-between months. A unit you are not sure you want to re-let until spring can sit listed at no cost rather than going dark.',
        'An off-season second listing. Three free properties covers most small owners entirely.',
      ] },

      { kind: 'h', text: 'Setting one up properly' },
      { kind: 'steps', items: [
        'Decide per-room or whole-unit first. Near ASU, a four-bedroom house usually earns more as four rooms than as one lease, and the listing has to say which it is.',
        'Write the address in full. A listing without one cannot publish, and a cross street is not something a student can act on.',
        'Shoot the photos properly — daylight, every bedroom, the bathroom, the kitchen, the exterior. This decides your inquiry volume more than the rent does.',
        'Set the availability dates to the real ones. Students near ASU search by move-in month and a wrong date removes you from the search they are running.',
        'Fill in the FAQ section: parking, pets, utilities, furnishing, who pays what. It is the cheapest reduction in back-and-forth available to you.',
        'Publish. It is live immediately, and the inquiries start arriving as emails.',
      ] },

      { kind: 'h', text: 'The things free does not change' },
      { kind: 'list', items: [
        'Listings are still reviewed. We check ownership and look for red flags, because the reason students trust the platform is that it is not Marketplace.',
        'Students pay nothing, ever — not application fees, not broker fees, not a cut of rent.',
        'Three properties is the free ceiling; a plan is what takes you past it.',
        'Plans are month to month. Start one the week a lease is in play and cancel when the room is filled, if that is how your year works.',
      ] },
      { kind: 'p', text: 'One practical note on timing: the ASU year leases early. August move-ins are largely decided between January and April, and a listing that is free to keep up has no reason to come down between them.' },
    ],
    faqs: [
      { q: 'Can landlords list a rental near ASU for free?', a: 'Yes. Up to three properties can be listed at no cost, with no card and no review queue, and a free listing appears in search, on the homepage and on its own public page exactly as a paid one does.' },
      { q: 'What is the catch with free listings on HomeHive?', a: `There is no hidden fee, but there is a line: the inquiries your free listing collects arrive with the student’s name, email and phone masked. A plan from ${STARTER}/month unlocks them along with screening, tours, leases and rent collection.` },
      { q: 'How much do HomeHive landlord plans cost?', a: `Starter is ${STARTER}/month for one property, Growth is ${GROWTH}/month for up to ${GROWTH_LIMIT}, and Unlimited is ${UNLIMITED}/month for any number. Every plan includes the full platform; the tiers differ only by how many properties you list.` },
      { q: 'Does HomeHive charge per lead or take a commission?', a: 'No. There are no per-lead charges, no commission when a room fills, and no setup fee. A plan is a flat monthly price based on property count.' },
      { q: 'Is a free listing a good way to test my rent?', a: 'Yes, and it is the cheapest test available. Publish at your number with good photos; if a room within biking distance of campus draws no inquiries in two weeks during leasing season, the price is above the market.' },
    ],
    related: ['list-your-place-free-near-asu', 'asu-rental-pricing-strategy-2027', 'asu-rental-listing-photos-guide'],
    cta: { text: 'List your rental free', sub: 'Live to ASU students the same day. Three properties, no card, no review queue.', href: '/list-your-place?kind=whole_place', label: 'Post my rental →' },
  },
}
