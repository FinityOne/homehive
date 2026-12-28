/*
 * The New Year article — the one the home page's 2027 banner points at.
 *
 * It has a specific job and it is not a seasonal mood piece: somebody has
 * clicked a banner that said "here is what HomeHive can do for you in 2027",
 * and this page has to answer that literally. So every block below describes a
 * feature that exists in this codebase today and says which page it is on.
 *
 * ── THE RULE THIS FILE IS WRITTEN UNDER ──────────────────────────────────────
 * No invented figures. Not one. A New Year post is the single most tempting
 * place in the Journal to write "students saved an average of $180" or "92% of
 * listings fill in two weeks", and we measure neither. Every number here is
 * either a price from `landlordPlans.ts` / `featuredBoost.ts`, a count of our
 * own product's behaviour, or a date on the ASU calendar. The prices are
 * written as prose rather than imported because this is article copy, not UI —
 * but they are the same prices, and `verify:content` guards the figures that
 * get quoted in the places that do import them.
 *
 * The service area ("Tempe, Mesa and Scottsdale") is stated here because from
 * Dec 2026 it is enforced at intake — see src/lib/serviceArea.ts. An article
 * promising statewide coverage would now be contradicted by the form.
 */

import type { ArticleBody } from './types'

export const NEW_YEAR_2027_BODIES: Record<string, ArticleBody> = {
  'homehive-2027-asu-students-guide': {
    lede: 'Happy New Year from HomeHive. 2027 is the year two of the biggest leasing waves at ASU land — the compressed Spring scramble in January and the Fall pre-lease that starts in February — and this is the complete list of what HomeHive does for both sides of that, whether you are trying to secure a place near campus or trying to fill one.',
    takeaways: [
      'HomeHive is free for ASU students: searching, saving, splitting rent with roommates, booking tours, signing a lease and paying rent all cost a student nothing.',
      'Posting a place is free too, and a listing goes live the moment you submit the form — no review queue, no card, and no account needed to write it.',
      'HomeHive covers Tempe, Mesa and Scottsdale only, which is why it can measure distance to the ASU Tempe campus rather than to a city centre.',
      'January is the Spring wave and February is when the Fall 2027 pre-lease opens; both are decided weeks before most students start looking.',
    ],
    blocks: [
      { kind: 'p', text: 'Student housing near ASU is not one market with one deadline. It is two waves a year, and each one is won or lost before most people start looking. The January wave is small, sharp and about three weeks long: transfers arriving, December graduates vacating, and roommate arrangements that did not survive winter break. The August wave is the big one, and it is decided in February and March — by the time the semester ends, the good rooms near campus have been spoken for since spring.' },
      { kind: 'p', text: 'So here is the year, and here is everything HomeHive gives you to get through it. Start with whichever half you are in.' },

      { kind: 'h', text: 'If you are looking for a place' },
      { kind: 'p', text: 'Everything in this section is free, and none of it asks you to make an account before you can see a price.' },
      { kind: 'list', items: [
        'Browse by what actually decides it — rent, bedrooms, and distance to the ASU Tempe campus — at /homes, with a map you can read and a filter sheet on a phone.',
        'See rooms priced per room, not per apartment. A bedroom in a four-bedroom house near Mill Avenue is listed as a bedroom, which is the single biggest source of sticker shock on general rental sites.',
        'Save the places you like and open /saved, which does the rent-split arithmetic for you and is shareable — because the decision is made by a group, in a group chat, not by one person.',
        'Find roommates through the student-to-student matcher, which checks the hard requirements in both directions and never shows your surname, email or phone until a connection is accepted.',
        'Tell us what you need at /looking if nothing fits today. It is one form, and it matches you against new listings as they arrive rather than leaving you to refresh.',
        'Book a tour from the listing itself and get a calendar invite, instead of trading six messages about Thursday.',
        'Ask Honey — the chat on the home page and on every listing — about a specific place. It answers from that listing’s own row, so it will tell you the rent and show the photos rather than inventing either.',
      ] },
      { kind: 'callout', title: 'The one thing to do in January', text: 'If you need a place for Spring, look this week. If you need one for Fall 2027, start a saved list now and send it to the people you want to live with — the Fall pre-lease opens in February and the group decision is the slow part, not the search.' },

      { kind: 'h', text: 'If you have a place to fill' },
      { kind: 'p', text: 'Whether you are a landlord with four houses or a sophomore subleasing one bedroom for a semester abroad, you post the same way and it costs the same nothing.' },
      { kind: 'list', items: [
        'Write the listing at /list-your-place with no account. It publishes the moment you submit, and the account is provisioned from the email you typed — there is no review queue standing between your room and the students looking for it.',
        'Keep up to three places on a free account. Posting is free permanently; a landlord plan is what unlocks the contact details of the students who inquire, starting at $19.99 a month.',
        'Screen applicants, send background checks to applicants and co-signers, and keep the whole thread in one place.',
        'Sign leases, amend them, and handle renewals and lease takeovers without a filing cabinet.',
        'Collect rent online, including part payments across roommates, with receipts and reminders sent for you.',
        'Put a listing on the home page for $4.99 with Featured Boost — once, for one listing, for a fixed window rather than forever.',
      ] },
      { kind: 'p', text: 'The reason the paywall sits at the inquiry rather than at the posting: the person with one room to sublease has a free Facebook group and no reason to pay to be seen. Being seen is free. Finding out who is asking is the product.' },

      { kind: 'h', text: 'Tempe, Mesa and Scottsdale — and nowhere else' },
      { kind: 'p', text: 'HomeHive covers three cities. That is a deliberate limit, and as of this month it is enforced when a listing is created rather than merely stated on the home page: an address outside Tempe, Mesa or Scottsdale cannot be published here at all.' },
      { kind: 'p', text: 'The trade is honest and worth saying out loud. A national site has far more listings; this one has fewer, nearly all of them relevant to somebody who has to get to a lecture in Tempe. Distance here is measured to the campus, not to a city centroid that sits in an office park, and that measurement is only meaningful because the catalogue is small enough for it to mean something.' },
      { kind: 'table', head: ['City', 'What students use it for'], rows: [
        ['Tempe', 'Walk, bike or light rail to the main campus. The Mill Avenue and University Drive areas are the walkable ones; South Tempe is where the value is.'],
        ['Mesa', 'More space per dollar, along the light rail and the Loop 202 corridor — a common choice for grad students and for groups renting a whole house.'],
        ['Scottsdale', 'The north end of the market, usually for students who are driving in and want a newer build.'],
      ] },

      { kind: 'h', text: 'The 2027 calendar, in four dates' },
      { kind: 'steps', items: [
        'January — the Spring wave. Short, and the inventory is whatever was vacated over the break. Look now, decide in days rather than weeks.',
        'February and March — the Fall 2027 pre-lease opens. This is when the rooms near campus for August are actually chosen, which is roughly five months before anybody moves.',
        'May — the summer sublease market. If you are leaving Tempe for an internship or to go home, this is when your room needs to be posted, not in July.',
        'August — move-in. Everything about it is easier if the decision was made in March.',
      ] },
      { kind: 'quote', text: 'The students who get the room they wanted near ASU are not the ones who searched hardest in August. They are the ones who had a shortlist in March and three roommates who had already agreed.' },

      { kind: 'h', text: 'What it costs' },
      { kind: 'p', text: 'For a student: nothing, for all of it. Searching, saving, roommate matching, touring, signing and paying rent are free and stay free, and HomeHive takes no broker fee and no application fee.' },
      { kind: 'p', text: 'For somebody listing: posting is free, up to three places on a free account. Plans start at $19.99 a month and are what unlock the leads a listing collects along with screening, tours, leases and rent collection. Featured Boost is a separate one-off $4.99 for a home-page slot.' },
    ],
    faqs: [
      { q: 'What does HomeHive do for ASU students in 2027?', a: 'HomeHive lets ASU students search verified off-campus housing near the Tempe campus by rent, bedrooms and distance, save and share a shortlist with the rent split calculated, find roommates, book tours, sign a lease and pay rent online — all free, with no broker or application fees.' },
      { q: 'Which cities does HomeHive cover?', a: 'Tempe, Mesa and Scottsdale, Arizona. Listings outside those three cities cannot be published on HomeHive, which is what lets every listing carry a meaningful distance to the ASU Tempe campus.' },
      { q: 'When should I start looking for Fall 2027 housing near ASU?', a: 'February or March 2027. The Fall pre-lease for the rooms closest to campus is decided in late winter and early spring, roughly five months before an August move-in. Students who start searching after the spring semester ends are choosing from what is left.' },
      { q: 'Is it free to list a place near ASU on HomeHive?', a: 'Yes. Posting a room, a sublease, a lease takeover or a whole house is free and goes live the moment you submit the form, with no account needed to write it and no review queue. A free account holds up to three places. A landlord plan from $19.99 a month unlocks the contact details of students who inquire, plus screening, tours, leases and online rent collection.' },
      { q: 'Can an ASU student sublease their own room on HomeHive?', a: 'Yes, and it is the same free form a landlord uses. A student subleasing a semester, handing off a lease or renting out one bedroom posts at /list-your-place, and the listing is live to other ASU students searching Tempe immediately.' },
    ],
    related: [
      'fall-2027-asu-housing-start-now',
      'spring-2027-asu-housing-last-minute',
      'asu-pre-lease-fall-2027-explained',
      'tempe-neighborhoods-ranked',
      'number-one-housing-app-asu-campus',
    ],
  },
}
