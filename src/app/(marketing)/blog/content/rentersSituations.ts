/* Renter articles for specific situations: no credit, international, first-timers,
 * grad students, pets, and short-term needs. */

import type { ArticleBody } from './types'

export const RENTERS_SITUATIONS_BODIES: Record<string, ArticleBody> = {
  // ───────────────────────────────────────────────────────────────────────────
  'asu-student-apartments-no-cosigner': {
    lede: 'Most student rental applications quietly assume a parent with good credit. If you do not have one, you are not locked out — you need a different application packet, and there are five things that substitute.',
    takeaways: [
      'No credit history is not the same as bad credit history, and the right move is to give a landlord a different basis for confidence rather than to hide the gap.',
      'Proof of income, a larger deposit, prepaid rent, an enrollment letter, and a strong written reference are the five standard substitutes for a co-signer.',
      'Landlords who rent individual rooms in shared houses are usually far more flexible than large managed complexes with automated screening.',
      'Guarantor services exist and will stand in for a co-signer for a fee, typically priced as a percentage of annual rent.',
    ],
    blocks: [
      { kind: 'p', text: 'A rental application is a request that someone trust you with their property for a year. Credit history is just the most convenient proxy for that trust. If you cannot supply the proxy, supply the thing itself.' },

      { kind: 'h', text: 'The five substitutes' },
      { kind: 'steps', items: [
        'Proof of income. Pay stubs, an offer letter, a graduate assistantship or stipend letter, or bank statements showing consistent deposits. Landlords commonly want to see monthly income around three times the rent, and a co-signer is how students usually meet it.',
        'A larger security deposit. Arizona caps total deposits and non-refundable fees at one and one-half months rent, so there is a ceiling, but offering toward it is a real signal.',
        'Prepaid rent. Voluntary prepayment sits outside the Arizona deposit cap, and several months paid up front resolves a landlord risk question immediately. Only do this with a verified landlord and a signed lease.',
        'Enrollment verification plus a financial aid award letter. This shows a funding source and a reason you will be in Tempe for the full term.',
        'A written reference from a previous landlord, or from a residence hall if you lived on campus. A letter saying you paid on time and left the room clean is worth more than students assume.',
      ] },
      { kind: 'callout', title: 'Prepay carefully', text: 'Prepaid rent is a legitimate tool and also the exact shape of a scam. Never prepay anything before you have seen the unit in person, confirmed the person controls the property, and signed a written lease.' },

      { kind: 'h', text: 'Where to apply' },
      { kind: 'p', text: 'This matters as much as the packet. Large managed complexes often run applications through automated screening with fixed thresholds, and a human never sees your explanation. Individual landlords renting rooms in shared houses near ASU make the decision themselves, and a decision-maker can be persuaded.' },
      { kind: 'table', head: ['Landlord type', 'Flexibility on no credit', 'Why'], rows: [
        ['Individual owner, room in a house', 'Highest', 'One person decides; a conversation is possible'],
        ['Small local landlord, few properties', 'High', 'Pragmatic, wants the room filled'],
        ['Student sublease from another student', 'High', 'They need someone fast and are not running credit'],
        ['Large managed complex', 'Lowest', 'Automated thresholds, no discretion at the desk'],
      ] },

      { kind: 'h', text: 'Guarantor services' },
      { kind: 'p', text: 'Third-party guarantor companies will act as the co-signer for a fee, usually a percentage of annual rent. For a student with income but no co-signer, this can unlock a complex that would otherwise reject the application outright. Read what the service covers, what triggers a claim against you, and whether your target landlord accepts that provider before paying anything.' },

      { kind: 'h', text: 'How to say it' },
      { kind: 'p', text: 'Address it directly and early, in writing, with documents attached. Something like: "I am a junior at ASU with no credit history yet. I can provide an enrollment letter, pay stubs showing consistent income, two months rent prepaid, and a reference from my residence hall." That message does more than a perfect application form with an awkward blank in it.' },
    ],
    faqs: [
      { q: 'Can I rent an apartment near ASU without a co-signer?', a: 'Yes. The standard substitutes are proof of income, a larger security deposit, voluntarily prepaid rent, enrollment and financial aid documentation, and a written reference from a previous landlord or residence hall.' },
      { q: 'What income do landlords want to see from a student renter?', a: 'Roughly three times the monthly rent is a common threshold, which is why most students use a co-signer. Documented stipends, assistantships, and consistent part-time income all count toward it.' },
      { q: 'Are there no-credit-check apartments near ASU?', a: 'Individual landlords renting rooms in shared houses, small local landlords, and student subleases are the most flexible. Large managed complexes typically use automated screening with fixed thresholds and little discretion.' },
      { q: 'What is a guarantor service and is it worth it?', a: 'A third-party company that acts as your co-signer for a fee, usually a percentage of annual rent. It can unlock complexes that would otherwise reject you, but confirm your target landlord accepts the provider before paying.' },
    ],
    related: ['asu-housing-international-students', 'asu-lease-red-flags-scams', 'asu-student-tenant-screening'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-housing-international-students': {
    lede: 'International students at ASU face a rental market built around US credit histories they do not have yet, in a city they have not seen, on a timeline that often starts two weeks before classes. Here is the honest version of how to handle it.',
    takeaways: [
      'Having no US credit history or SSN yet is normal and expected; landlords near ASU see it constantly and there are standard workarounds.',
      'Never wire money, use a payment app, or buy gift cards for a deposit on a unit nobody you trust has physically entered — this is the scam that most often targets arriving international students.',
      'Arrange short-term accommodation for your first one to three weeks and sign a long lease after you arrive and can view units in person.',
      'ASU international student services and the graduate program office are legitimate verification resources; use them before sending money.',
    ],
    blocks: [
      { kind: 'p', text: 'The core difficulty is a sequencing problem. Landlords want documents you can only obtain after you arrive, and you want housing settled before you board a plane. Trying to solve that by signing a long lease sight-unseen from abroad is how most bad outcomes start.' },
      { kind: 'p', text: 'The better plan inverts the order: arrive into something temporary, then lease properly with your own eyes.' },

      { kind: 'h', text: 'The documents you will actually be asked for' },
      { kind: 'list', items: [
        'Passport and visa, plus your I-20 or DS-2019.',
        'ASU enrollment confirmation or admission letter.',
        'Proof of funds — bank statements, a scholarship or assistantship letter, or a sponsor letter.',
        'An SSN, which you will not have on arrival. Landlords can and do process applications without one; many use passport and visa documentation instead.',
        'A US co-signer, which most international students do not have. Expect to substitute prepaid rent, a larger deposit, or a guarantor service.',
      ] },
      { kind: 'callout', title: 'The rule that prevents almost every loss', text: 'No money moves for a long-term unit until you, or someone you personally know in Tempe, has stood inside it. A video call from a stranger is not verification — recordings of real apartments are easy to obtain and reuse.' },

      { kind: 'h', text: 'The scams aimed specifically at arriving students' },
      { kind: 'p', text: 'They work because they offer exactly what you want: a place secured before you land. The patterns are consistent.' },
      { kind: 'table', head: ['Signal', 'What it means'], rows: [
        ['Cannot show the unit because they are "abroad"', 'There is no unit, or they do not control it'],
        ['Wants wire transfer, Zelle, Venmo, crypto, or gift cards', 'An irreversible payment method, chosen deliberately'],
        ['Price clearly below everything comparable', 'The bait'],
        ['Pressure to decide today, before you arrive', 'Preventing you from verifying'],
        ['Will mail keys after payment', 'Not a real arrangement in any market'],
      ] },

      { kind: 'h', text: 'A sequence that works' },
      { kind: 'steps', items: [
        'Before you fly, book one to three weeks of temporary accommodation only — a short-term rental, a hotel, or university-arranged interim housing.',
        'Before you fly, research the market so you arrive calibrated: typical rents, neighborhoods, commute options. Do not sign anything.',
        'On arrival, open a US bank account and begin the SSN process if you are eligible for one.',
        'In your first week, view units in person. Prioritize rooms in shared houses and landlords who rent by the room, who are far more flexible about documentation.',
        'Sign a written lease, pay by a traceable method, and keep every receipt. Photograph the unit condition before you move anything in.',
      ] },

      { kind: 'h', text: 'Practical details that catch people out' },
      { kind: 'p', text: 'Leases near ASU are usually twelve months, which may extend past your program or through a summer you plan to spend at home — read the subletting clause before signing. Utility accounts can require a deposit from first-time account holders without credit history. And summer electricity in Tempe is a genuine expense that no one arriving in January anticipates.' },
      { kind: 'p', text: 'Finally, use the university. ASU international student services exists in part for this, and a question to them costs nothing compared to a lost deposit.' },
    ],
    faqs: [
      { q: 'Can international students rent near ASU without an SSN?', a: 'Yes. Landlords near ASU routinely process applications using a passport, visa, I-20, enrollment confirmation, and proof of funds. Individual landlords renting rooms are the most flexible.' },
      { q: 'Should I sign a lease before arriving in the US?', a: 'Avoid it. Book one to three weeks of temporary accommodation, then view units in person during your first week. Signing a long lease sight-unseen from abroad is the circumstance most rental scams are built around.' },
      { q: 'How do international students avoid rental scams near ASU?', a: 'Never wire funds or pay by app, crypto, or gift card for a unit nobody you trust has physically entered. Treat an inability to show the unit, below-market pricing, and pressure to decide before you arrive as disqualifying signals.' },
      { q: 'What do international students need instead of a co-signer?', a: 'Voluntarily prepaid rent, a larger security deposit within the Arizona cap, documented proof of funds or an assistantship letter, or a third-party guarantor service your landlord accepts.' },
    ],
    related: ['asu-student-apartments-no-cosigner', 'asu-lease-red-flags-scams', 'asu-grad-student-housing-guide'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-sophomore-moving-off-campus': {
    lede: 'In the dorm, the term length, the utilities, the internet, and the furniture were all decided for you. Off campus, all four are yours. Here is the complete first-timer checklist, in the order the decisions actually arrive.',
    takeaways: [
      'The dorm is a roughly 9-month all-inclusive product; a standard lease near ASU is 12 months and includes nothing, which is the comparison that matters.',
      'Pick the roommate group and the per-person budget before touring anything.',
      'Your first off-campus lease will cost two to three times one month rent at move-in once the deposit, first month, and fees are counted.',
      'The decision students most regret is signing for a bedroom too small to hold a desk.',
    ],
    blocks: [
      { kind: 'p', text: 'Moving off campus is mostly a sequence problem. Students do it in the wrong order — they tour first, fall for something, and then try to assemble a group and a budget around it. Do it in this order instead.' },

      { kind: 'h', text: 'Step one: understand what the dorm was hiding' },
      { kind: 'p', text: 'Residence hall pricing bundles things you are about to buy separately:' },
      { kind: 'table', head: ['What the dorm included', 'What you now handle'], rows: [
        ['~9-month term', '12-month lease, including months you are home'],
        ['Electricity, water, internet', 'Separate accounts, separate bills, split with roommates'],
        ['Furniture', 'A bed, desk, and chair at minimum'],
        ['Maintenance by request', 'Written requests to a landlord, on their timeline'],
        ['Roommate assigned', 'Roommates you choose and are financially tied to'],
      ] },
      { kind: 'p', text: 'None of this makes off campus a bad deal — in a shared house it is usually cheaper. But the number to compare is annual total outlay, not monthly rent.' },

      { kind: 'h', text: 'Step two: the group and the number' },
      { kind: 'p', text: 'Before touring, settle who is in the group and what each person can pay all-in per month. All-in means rent plus utilities plus parking. A group that has not agreed on this cannot act quickly, and near ASU, speed is most of the advantage.' },
      { kind: 'p', text: 'Also agree on the split method before anyone has picked a room. Unequal bedrooms need unequal rent, and that negotiation is impossible once people are attached to specific rooms.' },

      { kind: 'h', text: 'Step three: tour properly' },
      { kind: 'list', items: [
        'Does the bedroom fit a bed and a desk? Measure. A room that only fits a bed costs you a semester of studying elsewhere.',
        'Run the water in every bathroom and the kitchen. Check pressure and how long hot water takes.',
        'Look at the AC unit age and filter — that is your July electric bill.',
        'Count people per bathroom and look at the second bathroom, not just the nice one.',
        'Ask what last July electricity bill was.',
        'Confirm parking in writing: included or not, assigned or not, how many spaces.',
      ] },
      { kind: 'callout', title: 'Have the move-in money ready', text: 'Between a deposit, the first month, and application fees, expect to need roughly two to three times one month rent available on the day you sign. Students with exactly one month saved are the ones who lose the room they wanted.' },

      { kind: 'h', text: 'Step four: read the three clauses that matter' },
      { kind: 'p', text: 'You do not need to parse the whole lease, but read these: the term dates, the early termination clause, and the subletting clause. Those three determine what happens if you study abroad, graduate early, transfer, or simply want to go home for the summer. And understand that most student leases are joint and several, meaning you are liable for the whole rent, not just your share.' },
      { kind: 'p', text: 'Then on move-in day, before unloading anything, photograph every room and every existing mark with timestamps. That is what protects your deposit a year from now.' },
    ],
    faqs: [
      { q: 'Is moving off campus at ASU worth it after freshman year?', a: 'In a shared house with roommates, usually yes on total annual cost, and you gain space and independence. The honest comparison adds utilities, furniture, parking, and a 12-month term against the dorm 9-month all-inclusive rate.' },
      { q: 'What do I need to do first when moving off campus at ASU?', a: 'Settle the roommate group, the per-person all-in monthly budget, and the rent split method before touring anything. Touring first and assembling the group afterwards is the common mistake.' },
      { q: 'How much money do I need to move into my first apartment near ASU?', a: 'Roughly two to three times one month of rent, covering the security deposit, first month rent, non-refundable application and admin fees, and basic furniture if the unit is unfurnished.' },
      { q: 'What should I check during a first apartment tour near ASU?', a: 'Whether the bedroom fits a bed and a desk, water pressure, the age and filter condition of the AC unit, people per bathroom, last July electricity bill, and parking terms in writing.' },
    ],
    related: ['asu-apartment-tour-checklist', 'asu-rent-split-roommates-math', 'asu-off-campus-housing-cost-breakdown-2027'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-grad-student-housing-guide': {
    lede: 'Graduate students at ASU want roughly the opposite of what student housing advertises. No pool party, a desk that fits, a term that matches a stipend, and walls. Searching for that requires different filters.',
    takeaways: [
      'Graduate students should filter for quiet, a workspace, and term alignment with funding rather than for amenities and social features.',
      'Studios and one-bedrooms cost more per person than shared houses but are usually the correct trade for someone who works from home.',
      'Align the lease term with your assistantship or funding calendar, and read the subletting clause before a summer of fieldwork or conferences.',
      'Buildings marketed to young professionals often suit graduate students better than buildings marketed to students.',
    ],
    blocks: [
      { kind: 'p', text: 'Most ASU housing inventory is marketed at undergraduates, which means it advertises the things graduate students are actively trying to avoid: proximity to nightlife, communal amenities, and by-the-bed leases that put you in a four-bedroom with three sophomores.' },
      { kind: 'p', text: 'The good news is that the thing you want — a quiet unit with a desk, on a term that matches your funding — is less contested and therefore better priced relative to its quality.' },

      { kind: 'h', text: 'Filter for these instead' },
      { kind: 'list', items: [
        'Noise. Interior units away from the pool and the parking lot, upper floors, and buildings with concrete rather than wood-frame construction between units.',
        'Desk space. A bedroom that genuinely fits a desk, monitor, and chair, or a one-bedroom with a defined work corner. If you work from home, this is your office.',
        'Term alignment. A 12-month lease is fine if your funding is 12-month. If your stipend is 9-month, understand how you are covering the summer.',
        'Internet quality, not just availability. A dissertation, remote collaboration, and video defenses make this infrastructural rather than recreational.',
        'Distance to your department and your lab, not to the campus center. Graduate students go to one or two buildings repeatedly.',
      ] },
      { kind: 'callout', title: 'Look at professional buildings, not student buildings', text: 'Buildings marketed to young professionals in Tempe and Downtown Phoenix usually match graduate student needs better: quieter, by-the-unit leases, fewer amenity fees for things you will never use.' },

      { kind: 'h', text: 'Studio, one-bedroom, or shared' },
      { kind: 'table', head: ['Option', 'Cost', 'Best for'], rows: [
        ['Room in a shared house', 'Lowest', 'Students on tight stipends who do not work from home'],
        ['Shared two-bedroom with one other grad', 'Low–moderate', 'The best balance for most; one compatible housemate'],
        ['One-bedroom', 'Higher', 'Anyone who writes at home or has a partner visiting often'],
        ['Studio', 'Moderate–higher', 'Solo work, if you tolerate sleeping where you work'],
      ] },
      { kind: 'p', text: 'The honest note on studios: they are cheaper than one-bedrooms and they put your bed four feet from your desk. Some people write fine in that arrangement and some people never finish anything. Know which you are before signing for a year.' },

      { kind: 'h', text: 'Funding and lease timing' },
      { kind: 'p', text: 'Assistantship appointments and fellowship periods rarely line up neatly with a 12-month residential lease. Two things to resolve before signing: how summer rent is covered if your funding pauses, and whether the lease permits subletting if you have fieldwork, an internship, or a conference-heavy summer away.' },
      { kind: 'p', text: 'International graduate students should additionally confirm that the landlord will accept passport and visa documentation plus an assistantship letter in place of US credit history. Most landlords renting rooms will; automated complexes are less accommodating.' },
    ],
    faqs: [
      { q: 'Where should ASU graduate students live?', a: 'In quieter buildings marketed to young professionals rather than purpose-built student housing, close to their own department building. Shared two-bedrooms with another graduate student offer the best balance of cost and quiet for most.' },
      { q: 'Should a grad student get a studio or a one-bedroom near ASU?', a: 'A one-bedroom if you write or work at home, because a separate room makes a real difference to output. A studio is cheaper but puts your desk and bed in the same space, which suits some people and not others.' },
      { q: 'How should graduate students handle lease terms and funding?', a: 'Align the lease with your funding calendar, and if your stipend is nine months, settle how summer rent is covered before signing. Read the subletting clause if fieldwork or summer travel is likely.' },
      { q: 'Is grad housing near ASU quieter than student housing?', a: 'It can be, if you filter for it: interior units away from pools and parking, upper floors, buildings with solid construction between units, and by-the-unit rather than by-the-bed leases.' },
    ],
    related: ['asu-downtown-phoenix-housing-guide', 'asu-furnished-short-term-leases', 'asu-housing-international-students'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-pet-friendly-apartments': {
    lede: 'Bringing a dog to Tempe means pet rent, a pet deposit, weight caps, and breed exclusions. An assistance animal is a legally separate thing with no fee attached — and students routinely confuse the two, which ends badly for the animal.',
    takeaways: [
      'Pet-friendly rentals near ASU typically charge both a one-time pet deposit or fee and recurring monthly pet rent.',
      'Weight limits and breed restrictions are common and are usually non-negotiable because they come from the property insurer.',
      'An assistance animal approved under fair housing rules is not a pet: no pet rent, no pet deposit, and breed and weight limits generally do not apply.',
      'Misrepresenting a pet as an assistance animal risks the tenancy and the animal, and is the wrong path if what you have is a pet.',
    ],
    blocks: [
      { kind: 'p', text: 'Two separate systems govern animals in rentals, and nearly every student problem in this area comes from treating them as one system.' },

      { kind: 'h', text: 'System one: pets' },
      { kind: 'p', text: 'A pet is a negotiated amenity. The landlord may say no, may say yes with conditions, and may charge for it. Expect some combination of:' },
      { kind: 'list', items: [
        'A one-time pet fee, which is often non-refundable, or a refundable pet deposit — the lease must state which.',
        'Monthly pet rent, commonly a per-animal charge added to the rent line.',
        'A weight limit, frequently in the 25 to 50 pound range for apartments.',
        'Breed restrictions, usually driven by the property insurance policy rather than the landlord preference.',
        'A limit on the number of animals, and sometimes a requirement to register the animal with the office.',
      ] },
      { kind: 'p', text: 'Arizona caps total security deposits and non-refundable fees at one and one-half months rent, and a refundable pet deposit counts toward that cap. A fee described as non-refundable has to say so in writing.' },
      { kind: 'callout', title: 'Breed restrictions are usually not the landlord call', text: 'When a breed exclusion comes from the property insurer, no amount of negotiation or a well-behaved dog will move it. Ask early whether the restriction is insurance-driven, so you do not spend a week on an application that cannot be approved.' },

      { kind: 'h', text: 'System two: assistance animals' },
      { kind: 'p', text: 'Under federal fair housing rules, an assistance animal — including an emotional support animal — is an accommodation for a disability, not a pet. The practical consequences are significant:' },
      { kind: 'table', head: ['', 'Pet', 'Assistance animal'], rows: [
        ['Pet rent', 'Yes', 'No'],
        ['Pet deposit or fee', 'Yes', 'No'],
        ['Breed and weight limits', 'Apply', 'Generally do not apply'],
        ['Landlord can refuse', 'Yes', 'Only in narrow circumstances'],
        ['Damage liability', 'Yours', 'Still yours'],
      ] },
      { kind: 'p', text: 'Two things students get wrong. First, an assistance animal is not a zero-cost pet addendum — it is a disability accommodation, and the request is documented and evaluated. Second, you remain fully liable for any damage the animal causes; the accommodation removes the fees, not the responsibility.' },

      { kind: 'h', text: 'Practical Tempe considerations' },
      { kind: 'p', text: 'Phoenix summer is genuinely hazardous for dogs. Pavement temperatures make midday walks unsafe for several months, which means a ground-floor unit with a shaded yard or grass nearby is worth more than it looks on a listing in February. Ask about where animals are actually walked, whether there is any shade on the route, and whether the complex has a relief area.' },
      { kind: 'p', text: 'And be honest about the hours. A dog alone for twelve hours during a heavy semester is a bad outcome for the dog regardless of how pet-friendly the lease is.' },
    ],
    faqs: [
      { q: 'How much is pet rent near ASU?', a: 'Pet-friendly rentals typically charge both a one-time pet fee or refundable deposit and recurring monthly pet rent per animal. Arizona caps total deposits and non-refundable fees at one and one-half months rent, and a refundable pet deposit counts toward that cap.' },
      { q: 'Can a landlord refuse my dog breed in Arizona?', a: 'Yes. Breed and weight restrictions are common and often come from the property insurance policy rather than landlord preference, which makes them effectively non-negotiable. Ask early whether a restriction is insurance-driven.' },
      { q: 'Is an emotional support animal the same as a pet?', a: 'No. Under fair housing rules an assistance animal is a disability accommodation, not a pet: no pet rent, no pet deposit, and breed and weight limits generally do not apply. You remain liable for any damage it causes.' },
      { q: 'What should I check about pets before renting in Tempe?', a: 'Confirm the fee structure in writing, whether restrictions are insurance-driven, and where animals are actually walked. Phoenix summer pavement makes midday walks unsafe for months, so shade and a relief area matter more than they appear in winter.' },
    ],
    related: ['asu-security-deposit-arizona-law', 'asu-apartment-tour-checklist', 'lease-mistakes-asu-students'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-furnished-short-term-leases': {
    lede: 'Furnished rooms near ASU cost more per month and often less per semester, once you price a bed, a desk, a couch, and the summer you will not be in Tempe. Here is the arithmetic, and the four situations where short-term wins outright.',
    takeaways: [
      'A furnished short-term lease can cost less in total than an unfurnished 12-month lease for a student who is only in Tempe for part of the year.',
      'Compare total outlay across your actual period of need, not monthly rent — that is the comparison the premium is designed to obscure.',
      'Short-term and furnished units are the main inventory available for January and summer move-ins near ASU.',
      'Furnished leases need an itemized inventory of the furniture at move-in, or the deposit conversation at move-out becomes an argument about a couch.',
    ],
    blocks: [
      { kind: 'p', text: 'Furnished units carry an obvious premium per month and a less obvious discount in total, and which one dominates depends entirely on how long you need the place.' },

      { kind: 'h', text: 'The comparison that matters' },
      { kind: 'p', text: 'Imagine a single spring semester, five months in Tempe. The unfurnished 12-month option charges you for twelve months and requires you to buy furniture you then have to store, sell, or move. The furnished five-month option charges a higher monthly rate for five months and nothing else.' },
      { kind: 'table', head: ['', 'Unfurnished 12-month', 'Furnished 5-month'], rows: [
        ['Months paid', '12', '5'],
        ['Furniture outlay', 'Bed, desk, chair, basics', 'None'],
        ['Summer months', 'Paid, whether or not you are there', 'Not paid'],
        ['Exit problem', 'Must sublease or eat the rent', 'Term simply ends'],
        ['Monthly rate', 'Lower', 'Higher'],
      ] },
      { kind: 'p', text: 'Over a five-month need, the furnished short term usually wins clearly. Over a two-year stay, it loses badly. The premium is a rental price for flexibility, and flexibility is only worth paying for when you will use it.' },

      { kind: 'h', text: 'The four situations where short-term is right' },
      { kind: 'steps', items: [
        'A single semester in Tempe — a spring arrival, an exchange term, or a final semester before graduation.',
        'A compressed, late search where short-term and furnished units are most of what remains available.',
        'A first term in an unfamiliar city, where you want to learn the neighborhoods before committing to a year in one.',
        'An internship or research placement with fixed start and end dates that do not match a standard lease year.',
      ] },
      { kind: 'callout', title: 'Inventory the furniture at move-in', text: 'Photograph every piece of furniture, including existing scratches and stains, and get a written itemized list signed by both sides. Without it, a deposit deduction for a pre-existing mark on a couch is unarguable.' },

      { kind: 'h', text: 'What to check in a furnished lease' },
      { kind: 'list', items: [
        'Exactly what is included. "Furnished" sometimes means a bed frame with no mattress, or a living room with no desk anywhere in the unit.',
        'Whether utilities and internet are bundled. Many short-term furnished units bundle everything, which is part of the premium and part of the value.',
        'Who is responsible for repairing or replacing furniture that fails through normal use.',
        'Renewal and extension terms. If your plans might extend, knowing the extension rate now is worth a great deal later.',
        'Whether the term can be ended early, and at what cost.',
      ] },
      { kind: 'p', text: 'One strategic note: a short spring term that ends in May puts you back in the market during the February and March pre-leasing window for the following fall, which is when the best inventory near ASU moves. That timing advantage is real and is often worth more than the monthly premium you paid.' },
    ],
    faqs: [
      { q: 'Are furnished apartments near ASU worth the extra cost?', a: 'For a stay of roughly one semester, usually yes — you avoid buying furniture, avoid paying for months you are not in Tempe, and avoid having to find a subletter. For a multi-year stay, an unfurnished 12-month lease is cheaper.' },
      { q: 'Can I get a 5-month lease near ASU?', a: 'Yes. Short-term and furnished units are a real segment of the ASU market and make up much of what is available for January and summer move-ins, though they carry a higher monthly rate.' },
      { q: 'What should I check before signing a furnished lease?', a: 'Exactly which items are included, whether utilities and internet are bundled, who replaces furniture that fails, the extension rate, and the early termination cost. Then photograph and itemize every piece at move-in.' },
      { q: 'What is the advantage of a lease that ends in May near ASU?', a: 'It returns you to the market during the February and March pre-leasing window for the following fall, which is when the best inventory near ASU is leased.' },
    ],
    related: ['spring-2027-asu-housing-last-minute', 'asu-sublease-summer-2027', 'asu-off-campus-housing-cost-breakdown-2027'],
  },
}
