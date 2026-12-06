/* Subleasing, part 2 — listing craft, paperwork, screening, and liability. */

import type { ArticleBody } from './types'

export const SUBLEASING_B_BODIES: Record<string, ArticleBody> = {
  // ───────────────────────────────────────────────────────────────────────────
  'asu-sublease-photos-that-rent': {
    lede: 'You do not need a camera. You need eight specific frames, clean countertops, and daylight. Here is the shot list, the order, the one photo nobody takes that answers the question everyone asks, and the three photos that actively lose you renters.',
    takeaways: [
      'Shoot in daylight with the interior lights also on; a dark photo reads as a bad room regardless of the room.',
      'Photograph the bedroom twice, from opposite corners, so its real size is unambiguous.',
      'Include one photo that proves distance to campus — the walk, the station, or a street sign — because that is the first question every ASU renter has.',
      'Clean before shooting. Clearing counters and making the bed improves a listing more than any camera upgrade.',
    ],
    blocks: [
      { kind: 'p', text: 'A listing photo has one job: let someone decide to come see it. It does not need to be beautiful, it needs to be legible and honest, and most student sublease photos fail on legibility alone.' },

      { kind: 'h', text: 'Before you shoot' },
      { kind: 'list', items: [
        'Clear every countertop and every surface. Visual clutter reads as a small room.',
        'Make the bed properly and pick everything off the floor. Visible floor is what communicates size.',
        'Open all the blinds and turn on every light, including lamps.',
        'Clean the bathroom genuinely, including the mirror and the shower door.',
        'Take out the trash and remove anything personal — photos, mail, and anything with your name on it.',
      ] },
      { kind: 'p', text: 'Then wait for daylight. Mid-morning or late afternoon in Tempe gives you bright interior light without harsh contrast through west windows.' },

      { kind: 'h', text: 'The eight frames, in order' },
      { kind: 'steps', items: [
        'Bedroom, wide, from the doorway corner. Phone level at chest height, back against the corner, both the bed and a stretch of floor in frame.',
        'Bedroom again from the opposite corner. Two angles of the same room is what makes size unambiguous and it is the shot students skip.',
        'The bathroom the subletter would actually use. Not the nicest bathroom in the unit — theirs.',
        'Kitchen, wide, from the doorway.',
        'Living room, wide.',
        'Building exterior or front door. This quietly proves the place is real, which matters more than you would think in a market with scam listings.',
        'The view from the bedroom window. People want to know whether they are facing a wall, a pool, or a parking lot.',
        'Proof of distance — the walk toward campus, the light rail platform, or a recognizable street sign.',
      ] },
      { kind: 'callout', title: 'The photo almost nobody takes', text: 'A shot that establishes location. Every ASU renter first question is how far it is from campus, and a photo of the walk or the station answers it instantly and credibly in a way "5 min to campus!!" in the caption does not.' },

      { kind: 'h', text: 'The three photos that lose renters' },
      { kind: 'list', items: [
        'Dark photos taken at night with one overhead light. They make a fine room look grim and they suggest you had something to hide.',
        'Extreme close-ups and artful details. A photo of a plant on a windowsill tells a renter nothing about whether their desk fits.',
        'Amenity photos in place of room photos. The pool does not rent the room, and leading with it signals the room is the weak part.',
      ] },
      { kind: 'p', text: 'Also avoid heavy filters and wide-angle distortion. A room that is obviously stretched reads as dishonest, and the person will feel misled when they arrive — which costs you the close after you already paid for the tour in time.' },

      { kind: 'h', text: 'Add a video, it converts' },
      { kind: 'p', text: 'One continuous walkthrough, sixty to ninety seconds, phone held vertically and moved slowly: front door, into the bedroom, the closet, the bathroom, the kitchen, the living room, and out to the street. Narrate plainly if you want.' },
      { kind: 'p', text: 'This is the single highest-value asset for spring and summer subleases specifically, because a large share of those renters are not in Tempe when they decide and cannot tour at all. Shoot it the same day as the photos, while the place is clean.' },
    ],
    faqs: [
      { q: 'How should I photograph my room for a sublease listing?', a: 'In daylight with interior lights on, from the corner of the room with the phone level at chest height, after clearing all surfaces and making the bed. Shoot the bedroom twice from opposite corners so its size is unambiguous.' },
      { q: 'How many photos should a sublease listing have?', a: 'About eight: the bedroom from two angles, the bathroom the subletter would use, the kitchen, the living room, the building exterior, the bedroom window view, and one photo proving distance to campus.' },
      { q: 'What photos should I not include in a rental listing?', a: 'Dark night-time photos, artistic close-ups that show nothing about the space, and amenity photos in place of room photos. Heavy filters and wide-angle distortion cost you the close when the renter arrives.' },
      { q: 'Is a video walkthrough worth making for a sublease?', a: 'Yes, especially for spring and summer subleases, since many of those renters are not in Tempe and cannot tour. One continuous sixty to ninety second walkthrough from the front door through the unit to the street is enough.' },
    ],
    related: ['sublease-asu-apartment-72-hours', 'asu-sublease-pricing-guide', 'asu-rental-listing-photos-guide'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-sublease-agreement-arizona-law': {
    lede: 'In a sublease, your name stays on the original lease. If the subletter stops paying, your landlord comes to you — not to them. Paper is the only thing that protects you.',
    takeaways: [
      'Subleasing does not transfer your obligations; you remain fully liable to the landlord for rent and for damage.',
      'Most leases require written landlord consent to sublet, and a sublease without it can be terminated.',
      'A student sublease agreement should cover term dates, rent, deposit, utilities, condition, guests, and what happens on non-payment.',
      'Hold a deposit from the subletter and document the unit condition at handover, because you will be the one answering for it.',
    ],
    blocks: [
      { kind: 'p', text: 'The structural fact to internalize: a sublease creates a second, separate agreement between you and your subletter. It does nothing to your agreement with your landlord. You are now in the middle of two contracts, responsible under both.' },
      { kind: 'p', text: 'That is manageable, and it is only manageable in writing.' },

      { kind: 'h', text: 'Step one: landlord consent, in writing' },
      { kind: 'p', text: 'Read your lease subletting clause. Most leases near ASU require the landlord written consent, some prohibit subletting entirely, and some permit it subject to the subletter being screened and approved.' },
      { kind: 'p', text: 'Get the consent as an email or signed document before you advertise. A sublease the landlord has not approved exposes you to lease violation and leaves your subletter with no secure right to be there — which is how a student ends up refunding money they already spent.' },
      { kind: 'callout', title: 'This is general information, not legal advice', text: 'For a dispute involving real money, the Arizona Residential Landlord and Tenant Act is the primary source, and ASU Student Legal Services advises students on exactly this at no cost.' },

      { kind: 'h', text: 'What the agreement must contain' },
      { kind: 'list', items: [
        'Full legal names of both parties, and the property address including unit and which bedroom.',
        'Exact start and end dates. Not "spring semester" — dates.',
        'The monthly rent, the due date, the payment method, and where it goes.',
        'Whether utilities are included in that number or billed separately, and if separately, how they are calculated and split.',
        'The deposit amount, what it covers, and the conditions and timeline for returning it.',
        'A reference to the original lease, with a statement that the subletter agrees to abide by its terms, and a copy attached.',
        'Condition of the unit at handover, with the photo record attached or referenced.',
        'What happens on late or non-payment, including notice and the consequence.',
        'Guest and occupancy rules, and that the subletter may not further sublet.',
        'Who handles maintenance requests and how, and the requirement to copy you.',
        'Signatures and the date, from both parties.',
      ] },

      { kind: 'h', text: 'The deposit, done properly' },
      { kind: 'p', text: 'Take a deposit. You are liable to your landlord for damage, so a subletter with no money at stake leaves you carrying the entire downside. Hold it separately rather than spending it, state in the agreement what it can be deducted for, and give an itemized account when you return it — the same courtesy you would want from your own landlord.' },
      { kind: 'p', text: 'And document condition at handover as rigorously as a landlord would: photographs of every room with timestamps, a written condition checklist signed by both of you, and a count of the keys handed over.' },

      { kind: 'h', text: 'The three mistakes that cost students the most' },
      { kind: 'steps', items: [
        'No written agreement at all, because the subletter is a friend. The agreement protects the friendship more than it protects the money.',
        'No landlord consent, discovered later, which can void the arrangement entirely.',
        'No condition record, which means every mark on the wall at move-out is yours by default.',
      ] },
    ],
    faqs: [
      { q: 'Is subleasing legal in Arizona?', a: 'Subleasing itself is lawful, but your lease governs whether you may do it. Most leases near ASU require written landlord consent, and some prohibit subletting outright, so read the clause and get consent in writing before advertising.' },
      { q: 'Am I still responsible for rent if I sublease?', a: 'Yes. A sublease creates a separate agreement between you and the subletter and does not alter your obligations to the landlord. If the subletter stops paying, the landlord pursues you.' },
      { q: 'What should a student sublease agreement include?', a: 'Both parties full names, the address and specific bedroom, exact start and end dates, rent amount and payment method, utility responsibility, the deposit and its return terms, a copy of the original lease, the unit condition record, non-payment consequences, guest rules, and both signatures.' },
      { q: 'Should I take a deposit from my subletter?', a: 'Yes. You remain liable to your landlord for damage, so a subletter with nothing at stake leaves you carrying the whole risk. Hold it separately and return it with an itemized account.' },
    ],
    related: ['asu-sublease-vs-lease-takeover', 'asu-sublease-screening-guide', 'asu-security-deposit-arizona-law'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-sublease-screening-guide': {
    lede: 'You are not a leasing office and you do not need to become one. But handing your lease to someone who stops paying in February is a real risk, and twenty minutes of screening removes most of it.',
    takeaways: [
      'Three questions, one document, and one phone call is enough screening for a student sublease.',
      'Verify the subletter has an income source and can produce the deposit and first month now, not later.',
      'Meet in person before signing, and never hand over keys to someone you have only messaged.',
      'Fair housing rules apply to you as well, so screen on ability to pay and references — never on protected characteristics.',
    ],
    blocks: [
      { kind: 'p', text: 'Most students either skip screening entirely or try to replicate a credit check they have no ability to run. The useful middle is small and specific.' },

      { kind: 'h', text: 'The three questions' },
      { kind: 'steps', items: [
        'What is your income or funding source for the next few months? You are listening for something concrete — a job, a stipend, parental support, financial aid — not an amount.',
        'Can you provide the deposit and first month today or tomorrow? Ability to pay now is the single best predictor of ability to pay in March. "As soon as my refund comes through" is a real answer, but it is a different one.',
        'Why do you need housing mid-year? Transfers, roommate problems, and returning from a semester away are all ordinary. Vagueness here is worth a follow-up question.',
      ] },

      { kind: 'h', text: 'The one document and the one call' },
      { kind: 'p', text: 'Ask for proof of enrollment at ASU or proof of employment — a student ID plus an enrollment screenshot is fine. You are confirming they are who they say they are and that they have a reason to be in Tempe for the whole term.' },
      { kind: 'p', text: 'Then ask for one reference: a previous landlord, a residence hall, or a current roommate. Call them. Ask two questions — did they pay on time, and would you live with them again. Thirty seconds of hesitation on the second question is information.' },
      { kind: 'callout', title: 'Meet in person before any keys move', text: 'A video call is enough to agree terms. It is not enough to hand over keys to the home you are liable for. If you cannot meet in person because you have already left Tempe, have your local contact meet them instead.' },

      { kind: 'h', text: 'What you may not screen on' },
      { kind: 'p', text: 'Fair housing law applies to you when you are selecting a subletter, not only to large landlords. Screen on ability to pay, references, and whether the arrangement suits the existing household in neutral terms. Do not screen — or appear to screen — on race, color, national origin, religion, sex, familial status, or disability.' },
      { kind: 'p', text: 'In particular, a request for an assistance animal is not a pet request and is not grounds for refusal. If you are unsure, the question to ask yourself is whether the reason you are declining someone would be the same reason if every demographic fact about them were different.' },

      { kind: 'h', text: 'Then protect yourself on the mechanics' },
      { kind: 'list', items: [
        'Written sublease agreement, signed by both of you, with the landlord consent attached.',
        'Deposit and first month collected before keys change hands, by a traceable method.',
        'Photograph the unit condition with timestamps and have both of you sign a condition checklist.',
        'Count and document the keys you hand over.',
        'Tell your remaining roommates who this person is and when they arrive. They are living with them and are jointly liable with you.',
      ] },
      { kind: 'p', text: 'One more thing: screen your own behavior. Do not take payment by a method you cannot trace, do not accept an overpayment with a request to refund the difference, and be suspicious of anyone who wants to pay for six months up front sight-unseen. Sellers get scammed in this market too.' },
    ],
    faqs: [
      { q: 'How do I screen a subletter as a student?', a: 'Ask about their income or funding source, whether they can produce the deposit and first month now, and why they need housing mid-year. Then verify enrollment or employment, and call one reference to ask whether they paid on time.' },
      { q: 'Can I run a background check on a subletter?', a: 'Formal tenant screening generally requires the applicant written authorization and a service that complies with consumer reporting rules. For most student subleases, verified enrollment plus a reference call is the practical equivalent.' },
      { q: 'Do fair housing rules apply to subleasing?', a: 'Yes. Screen on ability to pay and references, and never on race, color, national origin, religion, sex, familial status, or disability. A request for an assistance animal is not a pet request and is not grounds for refusal.' },
      { q: 'What should I do before handing over keys to a subletter?', a: 'Meet in person, collect the deposit and first month by a traceable method, sign the sublease agreement with landlord consent attached, photograph and jointly sign off on the unit condition, and document how many keys you gave them.' },
    ],
    related: ['asu-sublease-agreement-arizona-law', 'asu-sublease-scam-protection', 'asu-student-tenant-screening'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-rent-out-spare-room': {
    lede: 'If you hold the lease on a three-bedroom near ASU and one room is empty, you are about to become a small landlord. The roommate you pick is also the tenant you manage, and that dual role is the part students handle badly.',
    takeaways: [
      'Confirm your lease permits an additional occupant and get the landlord written approval before advertising the room.',
      'Price the room against comparable rooms in shared houses, adjusted for its size and bathroom access, not at an equal split of the total rent.',
      'Agree the utility split, the house rules, and the notice period in writing before anyone moves in.',
      'Being both the roommate and the person collecting rent requires the terms to be explicit, because the relationship cannot carry the ambiguity.',
    ],
    blocks: [
      { kind: 'p', text: 'This is the most common accidental landlord situation among ASU students: a group signs a house, someone leaves or never materializes, and the remaining tenants are carrying a room. Filling it is straightforward. Doing it in a way that does not poison the house takes a little structure.' },

      { kind: 'h', text: 'First, check that you are allowed to' },
      { kind: 'p', text: 'Your lease governs who may live in the unit. Three things to confirm with the landlord in writing before advertising: that an additional occupant is permitted, whether that person must be added to the lease or may hold a sublease from you, and whether the landlord wants to screen them.' },
      { kind: 'p', text: 'The distinction matters. Added to the lease, they are the landlord tenant and liable directly. Subleasing from you, they are your responsibility and you are liable for them. The first is better for you and landlords often prefer it too.' },
      { kind: 'callout', title: 'Added to the lease is usually the better structure', text: 'If the landlord will add the new person as a tenant, take that. Your liability for their rent disappears, the screening burden moves to the landlord, and a non-payment problem stops being your problem to solve.' },

      { kind: 'h', text: 'Price the room, do not divide the rent' },
      { kind: 'p', text: 'An equal split is only correct if the rooms are equal. If the empty room is the small one, pricing it at a third of the rent means it sits empty while you wonder why. Price it against comparable rooms in shared houses nearby, adjusted for size and bathroom access, and accept that the house total may not divide neatly.' },
      { kind: 'table', head: ['Factor', 'Effect on the room price'], rows: [
        ['Private bathroom', 'Commonly a $50–100 premium'],
        ['Noticeably smaller than other bedrooms', 'Priced below an equal share'],
        ['No window or a poor window', 'Significant discount; some renters will not consider it'],
        ['Furnished', 'Premium, and widens your pool'],
        ['Parking space included', 'Real premium near campus'],
      ] },

      { kind: 'h', text: 'Write the house agreement before they arrive' },
      { kind: 'list', items: [
        'Rent amount, due date, and how it is paid — to the landlord directly if they are on the lease, or to a named person if not.',
        'Utility split method and whose name each account is in. Decide whether it is a fixed monthly add-on or an actual split, and write it down.',
        'Shared supplies: who buys what, and whether there is a kitty.',
        'Guests and overnight stays, including partners. This is the single most common source of conflict in a shared house.',
        'Quiet hours, and expectations around the shared living areas.',
        'Cleaning: what is shared, how often, and who is responsible for what.',
        'Notice period if they want to leave, and what happens to their share until a replacement is found.',
      ] },

      { kind: 'h', text: 'Then screen like you are liable, because you may be' },
      { kind: 'p', text: 'Ask about income or funding, confirm they can pay the deposit and first month now, verify enrollment or employment, and call one reference. Meet in person before handing over keys. If they will be subleasing from you rather than joining the lease, take a deposit and document the condition of the room and shared areas with timestamped photos.' },
      { kind: 'p', text: 'And include your existing roommates in the decision. You are choosing someone they have to live with, and a housemate they did not approve is a housemate they will not help you manage.' },
    ],
    faqs: [
      { q: 'Can I rent out a spare room in my Tempe rental?', a: 'Only if your lease permits an additional occupant. Get the landlord written approval first, and clarify whether the new person will be added to the lease as a tenant or will hold a sublease from you.' },
      { q: 'How much should I charge for a spare room near ASU?', a: 'Price it against comparable rooms in nearby shared houses, adjusted for size, bathroom access, window quality, furnishing, and parking — not as an equal share of the total rent, which leaves small rooms unrentable.' },
      { q: 'Is it better to add a roommate to the lease or sublease to them?', a: 'Adding them to the lease is usually better for you: your liability for their rent disappears and the landlord takes on screening. In a sublease you remain responsible for their rent and conduct.' },
      { q: 'What should a house agreement with a new roommate cover?', a: 'Rent amount and payment route, the utility split method and account names, shared supplies, guests and overnight stays, quiet hours, cleaning responsibilities, and the notice period for leaving.' },
    ],
    related: ['asu-rent-split-roommates-math', 'asu-sublease-screening-guide', 'asu-sublease-agreement-arizona-law'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-sublease-scam-protection': {
    lede: 'Almost all sublease scam advice is written for the person renting. The person listing gets targeted too — with overpayment reversals, fake transfer screenshots, and people who move in on a promise. Here is the seller side.',
    takeaways: [
      'Never refund an overpayment; an overpayment followed by a refund request is the most common scam aimed at people listing a room.',
      'A screenshot of a transfer is not a payment — confirm funds have cleared in your own account before handing over keys.',
      'Do not hand over keys before the agreement is signed and the deposit and first month have cleared.',
      'Beware of anyone eager to pay several months up front without seeing the unit; it is usually a setup, not a windfall.',
    ],
    blocks: [
      { kind: 'p', text: 'When you list a room, you become a counterparty worth targeting: you have keys, you are motivated, and you are inexperienced. The scripts are consistent and they are easy to defeat once you know them.' },

      { kind: 'h', text: 'The overpayment scam' },
      { kind: 'p', text: 'They send more than the agreed amount — a check, or a payment app transfer — explain it as an error or as "covering the cleaner," and ask you to refund the difference. You refund it. Days or weeks later the original payment is reversed as fraudulent, and you are out both amounts.' },
      { kind: 'p', text: 'The rule is absolute: never refund an overpayment. Return the entire original payment through the same channel it came in, and ask them to send the correct amount. There is no legitimate reason for a prospective subletter to overpay you.' },
      { kind: 'callout', title: 'Cleared is not the same as received', text: 'Payment apps, checks, and transfers can all appear in your account and be reversed afterwards. Before keys move, confirm the funds have actually cleared and are not pending or provisional.' },

      { kind: 'h', text: 'The other patterns' },
      { kind: 'table', head: ['Script', 'What they want', 'Your move'], rows: [
        ['Sends a screenshot of a transfer, asks for keys', 'Keys before money', 'Check your own account; a screenshot is not a payment'],
        ['Wants to pay six months up front, unseen', 'Your trust, or a large reversible payment', 'Decline the unusual structure; insist on normal terms'],
        ['Moves in on a promise, pays "Friday"', 'Possession without payment', 'No keys before cleared funds, ever'],
        ['Asks you to use a specific unusual payment service', 'A channel they control', 'Use only methods you already use and can verify'],
        ['Pressures you with a sympathetic urgent story', 'Speed, to skip verification', 'Slow down; urgency is the tool'],
      ] },

      { kind: 'h', text: 'The sequence that protects you' },
      { kind: 'steps', items: [
        'Meet in person, or have a trusted local contact meet them, before anything is agreed.',
        'Sign the written sublease agreement first, with landlord consent attached.',
        'Collect the deposit and first month by a traceable method, and wait for the funds to clear.',
        'Only then hand over keys, and document how many keys and when.',
        'Photograph the unit condition at handover with timestamps and have both parties sign a condition checklist.',
      ] },
      { kind: 'p', text: 'Note that this sequence also protects a legitimate subletter, which is why insisting on it makes you look credible rather than difficult. Anyone who objects to a written agreement and cleared payment before keys is telling you something.' },

      { kind: 'h', text: 'Protect your own information too' },
      { kind: 'list', items: [
        'Remove mail, documents, and anything with your full name or account numbers from listing photos.',
        'Do not post your unit number publicly; share it once someone is a serious, verified inquiry.',
        'Do not share a copy of your signed lease with your own personal details before you have a reason to.',
        'Do not let strangers tour alone. Have a roommate present, and tell someone when a tour is happening.',
      ] },
      { kind: 'p', text: 'If something has already gone wrong, contact your bank immediately — reversible methods are reversible in both directions — then report it to the platform, to police where the property is, and to the FTC, and talk to ASU Student Legal Services.' },
    ],
    faqs: [
      { q: 'What scams target people listing a sublease?', a: 'Overpayment followed by a refund request, screenshots of transfers presented as payment, requests to move in before paying, unusual payment services, and offers to prepay several months sight-unseen.' },
      { q: 'What should I do if a subletter overpays me?', a: 'Never refund the difference. Return the entire original payment through the same channel and ask for the correct amount. Overpayment-and-refund is the most common scam aimed at people listing rooms.' },
      { q: 'When is it safe to hand over keys to a subletter?', a: 'After you have met them in person, signed the written sublease agreement with landlord consent attached, and confirmed the deposit and first month have actually cleared in your account — not merely appeared as pending.' },
      { q: 'Is a payment screenshot proof that a subletter paid?', a: 'No. Screenshots are trivially faked and genuine transfers can still be reversed. Verify the funds in your own account and confirm they have cleared before keys change hands.' },
    ],
    related: ['asu-lease-red-flags-scams', 'asu-sublease-screening-guide', 'sublease-asu-apartment-72-hours'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-sublease-vs-lease-takeover': {
    lede: 'Sublease, assignment, and relet are three words students use interchangeably. They carry completely different liability, and picking the right one is worth thousands of dollars.',
    takeaways: [
      'In a sublease you remain fully liable to the landlord; in an assignment your liability can end entirely if the landlord releases you in writing.',
      'A relet means the landlord re-rents the unit directly, which usually ends your obligation but may come with a fee.',
      'Ask the landlord for an assignment with a written release before defaulting to a sublease — it is rarely offered but often available.',
      'Whatever route you take, the operative words are "written release." Without them, assume you are still liable.',
    ],
    blocks: [
      { kind: 'p', text: 'Three different exits from a lease, three different outcomes. Students overwhelmingly choose the first because it is the only one they know the word for.' },

      { kind: 'h', text: 'The three structures' },
      { kind: 'table', head: ['', 'Sublease', 'Assignment', 'Relet'], rows: [
        ['Who you contract with', 'The subletter', 'The assignee, plus landlord consent', 'Nobody — the landlord re-rents'],
        ['Your name on the original lease', 'Stays', 'Transfers, if released', 'Comes off'],
        ['Liability if they stop paying', 'Yours', 'Theirs, if you were released', 'Not yours'],
        ['Who screens the new tenant', 'You', 'The landlord', 'The landlord'],
        ['Who collects rent', 'You, then you pay the landlord', 'The landlord', 'The landlord'],
        ['Typical cost to you', 'The rent shortfall', 'Low, sometimes an admin fee', 'A reletting fee, sometimes a month'],
        ['Landlord consent needed', 'Usually', 'Always', 'It is their action'],
      ] },

      { kind: 'h', text: 'Why students default to the worst option' },
      { kind: 'p', text: 'Because "sublease" is the word in circulation, and because a sublease requires nothing from the landlord except permission. It is the fastest route, and for a short absence like a study abroad semester where you intend to return, it is genuinely the right one.' },
      { kind: 'p', text: 'But for a permanent exit — graduating, transferring, moving in with a partner — a sublease leaves you holding a year of risk for a stranger conduct. That is the wrong instrument for the job.' },
      { kind: 'callout', title: 'The sentence to send your landlord', text: '"I am leaving at the end of December. Would you accept an assignment of my lease to a replacement tenant you screen and approve, with a written release of my obligations? If not, what is your early termination fee, and would you consent to a sublease?" One email, three answers, and you can price all three routes.' },

      { kind: 'h', text: 'What "written release" has to say' },
      { kind: 'p', text: 'This is the part that decides whether an assignment actually protects you. A landlord who says "sure, assign it" and never releases you in writing has consented to a new occupant while keeping you on the hook. The document needs to state, clearly, that you are released from further obligations under the lease as of a specific date.' },
      { kind: 'p', text: 'Get it, read it, and keep it. If it also addresses the security deposit — whether it transfers to the assignee or is returned to you — resolve that at the same time, because it is the most common loose end.' },

      { kind: 'h', text: 'How to choose' },
      { kind: 'steps', items: [
        'Returning after a semester away, and want your room back? Sublease.',
        'Leaving permanently and the landlord will assign with a written release? Assignment, nearly always.',
        'Leaving permanently, landlord will not assign, and the early termination fee is less than your expected sublease shortfall? Pay the fee.',
        'Leaving permanently, no assignment, high termination fee, and a strong rental market for your unit? Sublease, and screen carefully.',
        'Landlord offers to relet and the fee is reasonable? Take it — it is clean and final.',
      ] },
      { kind: 'p', text: 'And whichever you choose, do it in December rather than February if your exit is mid-year, because the spring demand that makes any of these routes work is seasonal and brief.' },
    ],
    faqs: [
      { q: 'What is the difference between a sublease and a lease assignment?', a: 'In a sublease your name stays on the original lease and you remain liable if the subletter stops paying. In an assignment the lease transfers to the new tenant, and if the landlord releases you in writing your liability ends.' },
      { q: 'What is reletting?', a: 'The landlord re-rents the unit directly and your obligation ends. It is clean and final, but landlords often charge a reletting fee, sometimes around a month of rent.' },
      { q: 'Which is better, subleasing or a lease takeover?', a: 'For a permanent exit, an assignment with a written release is better because your liability ends. A sublease is the right choice when you intend to return, such as during a study abroad semester.' },
      { q: 'What should a landlord release say?', a: 'It must state clearly that you are released from further obligations under the lease as of a specific date, and it should resolve whether your security deposit transfers to the new tenant or is returned to you.' },
    ],
    related: ['asu-graduating-december-2026-lease', 'asu-sublease-agreement-arizona-law', 'lease-mistakes-asu-students'],
  },
}
