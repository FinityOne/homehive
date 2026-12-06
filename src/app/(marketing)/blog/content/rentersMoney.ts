/* Renter-facing articles about cost: rent, utilities, deposits, insurance. */

import type { ArticleBody } from './types'

export const RENTERS_MONEY_BODIES: Record<string, ArticleBody> = {
  // ───────────────────────────────────────────────────────────────────────────
  'cheapest-apartments-near-asu-tempe': {
    lede: 'Anyone can find a cheap room near ASU. The skill is finding a cheap room that does not quietly cost you more in utilities, commute, and deposit disputes than you saved on rent.',
    takeaways: [
      'The cheapest genuinely livable rooms near ASU are in shared houses rented by the room, not in apartment complexes.',
      'A low rent paired with tenant-paid utilities in an un-insulated Tempe rental can be more expensive overall than a higher all-inclusive rent.',
      'Rent near ASU falls predictably with distance from the Tempe campus, which makes the light rail corridor the best value in the market.',
      'Five costs separate a cheap room from a bad one: summer electricity, parking, commute time, deposit terms, and the condition of shared bathrooms.',
    ],
    blocks: [
      { kind: 'p', text: 'There is a price below which a rental near ASU stops being a bargain and becomes a transfer of cost from rent into something less visible. Learning where that line sits is the whole skill.' },

      { kind: 'h', text: 'Where cheap actually comes from' },
      { kind: 'p', text: 'There are only four legitimate reasons a room near ASU is cheap, and they are worth knowing because each one has a different consequence for you.' },
      { kind: 'list', items: [
        'Distance. Rent drops steadily with each mile from the Tempe campus. This is the honest discount — you pay in commute time, which is predictable and plannable.',
        'Room count. A room in a 4- or 5-bedroom house costs far less per person than a 2-bedroom apartment, because the kitchen and living room are divided more ways.',
        'Age and condition. A 1970s building is cheaper to rent and more expensive to cool. This discount is partly real and partly an invoice arriving in July.',
        'Something is wrong with it. No parking, a bedroom with no window, a landlord who does not do repairs. This is not a discount, it is a warning.',
      ] },
      { kind: 'p', text: 'The first two are good deals. The third is conditional. The fourth is what makes students say cheap housing near ASU is a trap.' },

      { kind: 'h', text: 'The five hidden costs to price in' },
      { kind: 'table', head: ['Cost', 'Typical range', 'How to check before signing'], rows: [
        ['Summer electricity', '$80–150+/mo', 'Ask for last July bill; check AC age and window seals'],
        ['Parking', '$0–150/mo', 'Confirm assigned vs unassigned in writing'],
        ['Commute', 'Time, not money', 'Walk or ride it once, at the time of day you will travel'],
        ['Deposit terms', '0.5–1.5× rent', 'Ask what the itemized deduction policy is'],
        ['Shared bathroom load', 'Quality of life', 'Count people per bathroom, then look at the second one'],
      ] },
      { kind: 'callout', title: 'Ask for the July bill', text: 'The single most useful question when evaluating a cheap Tempe rental is "what was the electric bill last July?" A landlord who has it and shares it is telling you something. A landlord who deflects is also telling you something.' },

      { kind: 'h', text: 'The best-value strategies, ranked' },
      { kind: 'steps', items: [
        'A room in a shared house on the light rail, three to five stops out. Lowest cost per person, short commute, no car needed.',
        'A room in a shared house within biking distance of campus. Slightly more expensive, maximum convenience.',
        'A larger apartment split more ways than it was designed for — legally, with everyone on the lease.',
        'A furnished short-term room for a single semester, if you will not be in Tempe all year.',
      ] },
      { kind: 'p', text: 'What consistently does not work: a cheap studio far from campus with no transit. You pay the full cost of a private unit, get none of the roommate savings, and buy a car-dependent commute in a city where summer makes that commute expensive.' },
    ],
    faqs: [
      { q: 'What is the cheapest way to live near ASU?', a: 'A room in a shared house rented by the room, ideally along the light rail three to five stops from the Tempe campus. Splitting a house more ways lowers cost per person more than any other factor.' },
      { q: 'How much is a cheap room near ASU per month?', a: 'The low end of the market is rooms in shared houses, which price well below a comparable one-bedroom apartment. Compare on an all-in basis — rent plus summer utilities plus parking — because the cheapest rent is often not the cheapest month.' },
      { q: 'Is cheap student housing near ASU a bad idea?', a: 'Not inherently. Cheap because of distance or because a house is split more ways is a real discount. Cheap because of a failing AC, no parking, or an absent landlord is a cost moved somewhere less visible.' },
      { q: 'What should I ask a landlord about a cheap Tempe rental?', a: 'Ask what the electricity bill was last July, whether parking is assigned, who pays which utilities, and what the deposit deduction policy is. Those four answers separate a bargain from a problem.' },
    ],
    related: ['asu-off-campus-housing-cost-breakdown-2027', 'asu-utilities-summer-ac-cost', 'asu-light-rail-apartments-guide'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-off-campus-housing-cost-breakdown-2027': {
    lede: 'A $700 room is not a $700 month. Here is the full line-item budget for an ASU student living off campus in 2027, so the number you plan around is the number you actually pay.',
    takeaways: [
      'Rent is typically 65–75% of the true monthly cost of living off campus near ASU; the remainder is utilities, internet, parking, insurance, and transport.',
      'Plan for an annual spread rather than a monthly average: January and July cost very different amounts in Tempe because of air conditioning.',
      'One-time move-in costs — deposit, application fees, first month, furniture — routinely total two to three times one month of rent.',
      'Comparing off-campus to an ASU dorm requires adjusting for the dorm 9-month term against a 12-month lease.',
    ],
    blocks: [
      { kind: 'p', text: 'Students budget rent and then get surprised twice: once in the first week, by move-in costs, and once in July, by electricity. Both are predictable.' },

      { kind: 'h', text: 'The recurring monthly budget' },
      { kind: 'table', head: ['Line item', 'Typical monthly range', 'Notes'], rows: [
        ['Rent (room in shared house)', 'The largest single item', 'Per room, not per unit'],
        ['Electricity', '$35–60 winter / $80–150+ summer', 'Split by roommate count; AC dominates'],
        ['Water, sewer, trash', '$25–50', 'Often billed to the house and split'],
        ['Internet', '$15–30 per person', 'Cheap when split four ways'],
        ['Renters insurance', '$12–20', 'Frequently required by the lease'],
        ['Parking', '$0–150', 'Zero if included, painful if not'],
        ['Transit or gas', '$30–80', 'Light rail pass vs fuel and campus permit'],
      ] },
      { kind: 'p', text: 'The practical planning rule: take the rent, add 25–35%, and budget that number. If rent is $700, plan on $875–945 all-in. In July, plan higher.' },

      { kind: 'h', text: 'The one-time costs nobody saves for' },
      { kind: 'list', items: [
        'Security deposit — commonly between half a month and a full month of rent in Arizona.',
        'First month rent, due at or before move-in.',
        'Application and administrative fees, per applicant, usually non-refundable.',
        'Furniture, if the place is unfurnished. A bed, desk, and chair is the minimum, and it is not trivial.',
        'Utility account setup deposits, which some providers require from first-time account holders.',
      ] },
      { kind: 'callout', title: 'The real number to have ready', text: 'Between the deposit, the first month, and fees, expect to need roughly two to three times one month rent available on move-in. Students who have exactly one month saved are the ones who lose rooms.' },

      { kind: 'h', text: 'Off campus versus a dorm' },
      { kind: 'p', text: 'An honest comparison has to normalize the term. ASU housing is roughly a 9-month product that bundles utilities, internet, and furniture. A standard off-campus lease is 12 months and bundles nothing.' },
      { kind: 'p', text: 'So compare total annual outlay, not monthly rent. Off campus usually wins in a shared house, especially with three or more roommates, and usually loses in a solo studio. The three months you are not in Tempe are the variable that decides it — which is why subleasing for the summer matters so much to the math.' },

      { kind: 'h', text: 'Where students most often get the budget wrong' },
      { kind: 'steps', items: [
        'Using the average monthly utility figure instead of the July figure, then being short in exactly the month that matters.',
        'Forgetting that a 12-month lease charges rent during months spent at home.',
        'Treating parking as optional when the lease or the Tempe permit zone makes it mandatory.',
        'Not splitting the internet and water bills explicitly in writing, which turns into a roommate argument in month three.',
      ] },
    ],
    faqs: [
      { q: 'How much does it cost to live off campus at ASU in 2027?', a: 'Plan on rent plus 25–35%. Rent is typically 65–75% of the true monthly cost; the balance is electricity, water, internet, renters insurance, parking, and transport. Summer months run considerably higher because of air conditioning.' },
      { q: 'What are the move-in costs for an apartment near ASU?', a: 'Expect to need roughly two to three times one month of rent available: a security deposit, the first month, non-refundable application and admin fees, and furniture if the unit is unfurnished.' },
      { q: 'Is it cheaper to live off campus or in an ASU dorm?', a: 'A shared house off campus with three or more roommates is usually cheaper in total annual outlay; a solo studio usually is not. Compare annual totals rather than monthly rent, because the dorm is a 9-month all-inclusive product and a lease is 12 months with nothing included.' },
      { q: 'How much are utilities in a student rental in Tempe?', a: 'Electricity ranges from roughly $35–60 per month in winter to $80–150 or more in summer before splitting, with water, sewer, and trash adding $25–50 to the household.' },
    ],
    related: ['asu-utilities-summer-ac-cost', 'cheapest-apartments-near-asu-tempe', 'asu-rent-split-roommates-math'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-rent-split-roommates-math': {
    lede: 'The master bedroom with the private bathroom should not cost the same as the windowless box by the laundry. Here are three fair ways to split rent near ASU, the one that causes the fewest arguments, and how to write it down so nobody reopens it in March.',
    takeaways: [
      'Splitting rent equally across unequal bedrooms is the most common cause of roommate conflict in student houses near ASU.',
      'The square-footage method is the most defensible split, because it rests on a measurable number rather than on opinion.',
      'Write the agreed split, the utility split, and the move-out rules into one document everyone signs — separate from the lease.',
      'A joint and several lease means the landlord can pursue any tenant for the whole rent regardless of what your private split says.',
    ],
    blocks: [
      { kind: 'p', text: 'Four people sign a lease on a house near ASU for $2,600. One bedroom is large with its own bathroom. Two are ordinary. One is small and faces the parking lot. If everyone pays $650, three people are subsidizing one, and everyone knows it by October.' },

      { kind: 'h', text: 'Method 1: equal split' },
      { kind: 'p', text: 'Everyone pays total divided by heads. It is only fair when bedrooms are genuinely comparable — same approximate size, same bathroom access, same noise. That is rarer than people assume, and assuming it is what creates the resentment.' },

      { kind: 'h', text: 'Method 2: square footage' },
      { kind: 'p', text: 'Measure each bedroom, total the private square footage, and charge each person their share of the rent in proportion. Shared space is implicitly divided equally, which is correct, since everyone uses the kitchen equally.' },
      { kind: 'p', text: 'This is the method we recommend, for one reason: it runs on a tape measure. Arguments about fairness are unresolvable. Arguments about whether a room is 140 or 120 square feet end in four minutes.' },
      { kind: 'table', head: ['Room', 'Sq ft', 'Share of private space', 'Rent at $2,600'], rows: [
        ['Master with bath', '180', '34%', '$884'],
        ['Bedroom 2', '140', '26%', '$676'],
        ['Bedroom 3', '130', '25%', '$650'],
        ['Small bedroom', '80', '15%', '$390'],
      ] },
      { kind: 'p', text: 'Then adjust for a private bathroom with a flat premium everyone agrees to — commonly $50–100 — rather than trying to fold it into the footage.' },

      { kind: 'h', text: 'Method 3: auction' },
      { kind: 'p', text: 'Each person states the most they would pay for each room; the allocation that maximizes total stated willingness wins, and the total is scaled to the actual rent. It is the most theoretically elegant and it works, but it requires a group that genuinely trusts each other, and it surfaces who has more money in a way some groups handle badly.' },

      { kind: 'h', text: 'Write it down, separately from the lease' },
      { kind: 'p', text: 'Your landlord does not care about your split. Under a joint and several lease — which most student leases near ASU are — the landlord can pursue any one of you for the entire rent. Your internal split is a private agreement, and it only works if it is written.' },
      { kind: 'list', items: [
        'Who pays what, monthly, by name and amount.',
        'How utilities are split, and who holds each account.',
        'What happens if someone moves out mid-lease: who finds the replacement, who covers the gap.',
        'How the security deposit gets divided at the end, including who eats a deduction caused by one person.',
        'Guest, quiet-hours, and shared-supplies rules, because these are what actually get fought about.',
      ] },
      { kind: 'callout', title: 'Do it before signing, not after', text: 'Negotiating the rent split after everyone has moved in means the person in the small room has already lost their leverage. Agree the split while the lease is still unsigned and nobody has a room yet.' },
    ],
    faqs: [
      { q: 'How should roommates split rent with different sized bedrooms?', a: 'Use the square-footage method: measure each private bedroom, total them, and charge each person their proportional share of the rent, then add a flat agreed premium for a private bathroom. It rests on a measurable number, which makes it the easiest split to settle.' },
      { q: 'Is it fair to split rent equally with roommates?', a: 'Only when the bedrooms are genuinely comparable in size, bathroom access, and noise. An equal split across unequal rooms is the most common source of conflict in student houses.' },
      { q: 'Does a roommate rent agreement affect the lease?', a: 'No. Under a joint and several lease the landlord can pursue any tenant for the full rent regardless of your private split. The agreement governs the relationship between roommates, not with the landlord.' },
      { q: 'What should a roommate agreement include?', a: 'Each person monthly amount, how utilities are split and who holds the accounts, what happens if someone leaves mid-lease, how the deposit is divided, and house rules on guests and quiet hours.' },
    ],
    related: ['asu-roommate-matching-guide', 'lease-mistakes-asu-students', 'asu-off-campus-housing-cost-breakdown-2027'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-security-deposit-arizona-law': {
    lede: 'Arizona law caps what a landlord can hold, requires an itemized statement on a deadline, and gives you a right to walk the unit at move-out. Most students lose deposits because they do not know the sequence.',
    takeaways: [
      'Arizona limits a residential security deposit to one and one-half months rent, excluding amounts you voluntarily prepay.',
      'A landlord must provide an itemized statement of deductions and return the balance within 14 business days of the tenancy ending and the tenant requesting it.',
      'Arizona tenants have a statutory right to be present at the move-out inspection — ask for it in writing.',
      'A timestamped photo record from move-in day is the most effective protection against deductions for pre-existing damage.',
    ],
    blocks: [
      { kind: 'p', text: 'A security deposit is not a fee. It is your money, held in trust against damage you cause, and Arizona statute puts real limits on what a landlord can do with it. The Arizona Residential Landlord and Tenant Act is where these rules live, and students almost never read it.' },

      { kind: 'h', text: 'What Arizona law actually says' },
      { kind: 'list', items: [
        'The total of security deposits and non-refundable fees a landlord may demand is capped at one and one-half months rent. Anything you choose to prepay voluntarily sits outside that cap.',
        'Any non-refundable fee must be stated in writing as non-refundable. If it is not stated, it is presumed refundable.',
        'After the tenancy ends, the landlord has 14 business days to give you an itemized list of deductions and return the remainder.',
        'You have the right to be present at the move-out inspection, and the landlord must tell you so in writing.',
      ] },
      { kind: 'callout', title: 'This is general information, not legal advice', text: 'Statutes change and individual situations vary. For a dispute involving real money, the Arizona Residential Landlord and Tenant Act is the primary source, and ASU Student Legal Services exists for exactly this.' },

      { kind: 'h', text: 'Normal wear versus damage' },
      { kind: 'p', text: 'This is where nearly every dispute lives. A landlord may deduct for damage but not for ordinary deterioration from living in a place.' },
      { kind: 'table', head: ['Usually normal wear', 'Usually damage'], rows: [
        ['Faded paint, minor scuffs', 'Holes in drywall, unapproved paint colors'],
        ['Worn carpet in traffic paths', 'Burns, large stains, pet damage'],
        ['Loose hinges, worn fixtures', 'Broken doors, missing fixtures'],
        ['Hard water marks', 'Cracked tile, broken countertop'],
      ] },

      { kind: 'h', text: 'The sequence that protects your money' },
      { kind: 'steps', items: [
        'Move-in day, before anything is unloaded: photograph every room, every appliance, every existing mark, and the inside of cabinets. Keep the timestamps and email the set to yourself and your landlord.',
        'Complete whatever move-in condition checklist the landlord provides, note every defect, and keep a copy signed by both sides.',
        'During the tenancy, report maintenance issues in writing, not by text or in person. A written repair request is a record that the problem was theirs, not yours.',
        'Before move-out, request the inspection in writing and attend it. Being in the room when a landlord points at the carpet is worth more than any email afterwards.',
        'Clean thoroughly and photograph the empty unit, in the same order as your move-in photos. Side-by-side comparisons end arguments.',
        'Give your forwarding address in writing so the itemized statement has somewhere to go, then hold them to the 14-business-day clock.',
      ] },

      { kind: 'h', text: 'If they keep it anyway' },
      { kind: 'p', text: 'Write one clear letter stating what was withheld, why you disagree, and what you are asking for, with your photos attached. Many deductions quietly disappear at that stage. If it does not resolve, Arizona small claims court handles deposit disputes without a lawyer, and ASU Student Legal Services can advise before you file.' },
    ],
    faqs: [
      { q: 'How much can a landlord charge for a security deposit in Arizona?', a: 'Arizona caps security deposits and non-refundable fees at one and one-half months rent, not counting amounts the tenant voluntarily prepays. Any non-refundable fee must be stated in writing as non-refundable.' },
      { q: 'How long does a landlord have to return a deposit in Arizona?', a: 'Fourteen business days after the tenancy ends and the tenant requests it, together with an itemized statement of any deductions.' },
      { q: 'Can I be present at the move-out inspection in Arizona?', a: 'Yes. Arizona tenants have a statutory right to be present, and the landlord is required to notify you of that right in writing. Request it in writing and attend.' },
      { q: 'What counts as normal wear and tear versus damage?', a: 'Faded paint, minor scuffs, worn carpet in walking paths, and hard water marks are normal wear. Holes in drywall, burns, large stains, pet damage, and broken fixtures are damage and can be deducted.' },
    ],
    related: ['asu-apartment-tour-checklist', 'lease-mistakes-asu-students', 'asu-renters-insurance-guide'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-utilities-summer-ac-cost': {
    lede: 'Phoenix summers are not a weather fact, they are a line item. A 115-degree week in a 1970s single-pane rental near ASU can triple your power bill — and December, when it is 68 degrees out, is the hardest time to notice.',
    takeaways: [
      'Air conditioning dominates the electricity bill in a Tempe rental; summer bills commonly run two to three times winter bills.',
      'Building age, window quality, and the age of the AC unit predict summer cost better than square footage does.',
      'Ask for the previous July bill before signing. It is the single most informative document in a Tempe rental search.',
      'An all-bills-included rent that looks expensive in December is often the cheaper option across a full year.',
    ],
    blocks: [
      { kind: 'p', text: 'Students tour apartments near ASU in February and March, when Tempe is pleasant and the air conditioner is off. Then July arrives and the bill does not match the budget. This is the most predictable financial surprise in the ASU rental market, and it is entirely avoidable.' },

      { kind: 'h', text: 'What drives the bill' },
      { kind: 'list', items: [
        'The age and efficiency of the AC unit. An old condenser running constantly through a 110-degree afternoon is the whole story.',
        'Windows. Single-pane, west-facing, un-shaded glass is a heater. Double-pane with decent seals is a different building.',
        'Insulation and roof. Older Tempe rentals frequently have very little of the former.',
        'Thermostat discipline among roommates, which is a social problem dressed as a technical one.',
        'Whether utilities are included in rent, capped at an allowance, or fully yours.',
      ] },

      { kind: 'h', text: 'The three billing structures' },
      { kind: 'table', head: ['Structure', 'What it means', 'Who it suits'], rows: [
        ['All bills included', 'Flat rent, landlord pays utilities', 'Students who want budget certainty; usually priced with a cushion'],
        ['Utility allowance / cap', 'Included up to a monthly limit, overage billed', 'Fine, but read the cap — a low cap in July is just tenant-paid'],
        ['Tenant pays all', 'You hold the account and pay actual usage', 'Cheapest if the building is efficient; worst case in an old one'],
      ] },
      { kind: 'callout', title: 'Read the allowance number, not the word "included"', text: 'A lease advertising utilities included with a $60 monthly electricity allowance is a tenant-paid lease in July. The cap is the only part of that clause that matters.' },

      { kind: 'h', text: 'How to assess a unit in December for a July bill' },
      { kind: 'steps', items: [
        'Ask directly for last July and August electricity bills. Write the request in a message so you have the answer in writing.',
        'Look at the AC condenser outside. There is usually a manufacture date on the label. A unit over fifteen years old is a cost signal.',
        'Check the filter. A filthy filter means the system is not maintained, which means it runs harder for the same cooling.',
        'Press on the window seals and look for single-pane glass. Note which windows face west — afternoon sun in Tempe is the load.',
        'Count the thermostats. One thermostat for a two-story house means one floor will be wrong and someone will overcorrect.',
        'Ask whether the roof and attic have been insulated, and when.',
      ] },

      { kind: 'h', text: 'Reducing the bill once you live there' },
      { kind: 'p', text: 'Within a fixed building, the levers are mostly behavioral and cheap: a programmable schedule rather than manual swings, blackout curtains on west windows, replacing filters on time, running heat-generating appliances at night, and ceiling fans so a slightly higher thermostat setting still feels fine.' },
      { kind: 'p', text: 'Also look at your utility plan. Arizona providers offer time-of-use pricing where electricity costs significantly more in defined peak afternoon hours, and a household that shifts laundry and dishwashing outside those hours can cut a meaningful fraction off the summer bill.' },
    ],
    faqs: [
      { q: 'How much are utilities in a Tempe apartment near ASU?', a: 'Electricity commonly runs about $35–60 per month in winter and $80–150 or more in summer before splitting between roommates, with water, sewer, and trash adding roughly $25–50 to the household.' },
      { q: 'Why are summer electric bills so high in Tempe?', a: 'Air conditioning runs nearly continuously through 110-degree-plus afternoons. Building age, single-pane or west-facing windows, poor insulation, and an old AC unit multiply that load.' },
      { q: 'What should I ask before renting in Tempe to avoid a high summer bill?', a: 'Ask for the previous July and August electricity bills, check the age of the AC condenser and the condition of its filter, look for double-pane windows, and confirm whether any utility allowance in the lease has a cap.' },
      { q: 'Are all-bills-included rentals cheaper near ASU?', a: 'They are usually priced with a cushion, so they look expensive in winter, but in an older building they can be cheaper across a full year and they remove the July surprise entirely.' },
    ],
    related: ['asu-off-campus-housing-cost-breakdown-2027', 'cheapest-apartments-near-asu-tempe', 'asu-apartment-tour-checklist'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-renters-insurance-guide': {
    lede: 'Your landlord insurance covers the building. It does not cover your laptop, your bike, or the water damage you cause to the apartment below. Renters insurance does, for roughly the price of two coffees a month.',
    takeaways: [
      'Renters insurance is required by many student leases near ASU and typically costs $12–20 per month.',
      'The liability portion matters more than the contents portion: it covers damage you cause to the property and injuries to guests.',
      'In a shared house, each roommate generally needs their own policy — one policy does not cover the others belongings.',
      'A parent homeowners policy sometimes extends to a dependent student, but only within limits worth checking before paying for a second policy.',
    ],
    blocks: [
      { kind: 'p', text: 'Renters insurance is the cheapest risk reduction available to a student, and it is the one most students buy carelessly — the wrong amount, of the wrong component, often to satisfy a lease clause rather than to protect anything.' },

      { kind: 'h', text: 'The three things a policy does' },
      { kind: 'list', items: [
        'Personal property. Replaces your belongings after theft, fire, or certain water damage. Bikes and laptops are the two most-claimed items among students.',
        'Liability. Pays if you damage the unit or injure someone — an overflowing tub into the apartment below, a guest hurt in your kitchen. This is the part that protects you from a genuinely large number.',
        'Loss of use. Covers temporary housing if the unit becomes uninhabitable, which in Tempe usually means fire or a serious plumbing failure.',
      ] },
      { kind: 'p', text: 'Students fixate on the first and underbuy the second. Your possessions as a 20-year-old are worth a few thousand dollars. Your liability exposure is not bounded by what you own.' },

      { kind: 'h', text: 'How much coverage' },
      { kind: 'table', head: ['Component', 'Reasonable student level', 'Why'], rows: [
        ['Personal property', '$15,000–25,000', 'Add up electronics, bike, clothes, furniture — it is more than you think'],
        ['Liability', '$100,000 minimum', 'The cheapest part of the premium and the largest exposure'],
        ['Deductible', '$250–500', 'Lower deductible raises premium; at these amounts the difference is small'],
      ] },
      { kind: 'callout', title: 'Check the parent policy first', text: 'Some homeowners policies extend limited coverage to a dependent full-time student living away from home. If that applies, it may satisfy the lease at no extra cost — but confirm the liability limit and whether the landlord will accept it as proof.' },

      { kind: 'h', text: 'Roommates and shared houses' },
      { kind: 'p', text: 'A policy covers the named insured and their property. If three students share a house and one has insurance, the other two are uncovered, and the insured roommate liability coverage does not pay for the uninsured roommate stolen laptop.' },
      { kind: 'p', text: 'Adding roommates as named insureds on one policy is occasionally possible, and usually a bad idea — a claim by one affects all of them, and the arrangement has to be unwound when one person moves out. Separate policies at $15 a month are cleaner.' },

      { kind: 'h', text: 'What it does not cover' },
      { kind: 'list', items: [
        'Flood, which is a separate product, and relevant in parts of the Valley during monsoon season.',
        'Your car and anything stolen from it, which belongs to auto insurance.',
        'Damage from a roommate negligence to your property, in most cases.',
        'Wear, pests, and maintenance failures, which are the landlord responsibility and not an insurable event.',
      ] },
      { kind: 'p', text: 'Buy it, set the liability high, name the landlord as an interested party if the lease asks, and keep the certificate where you can find it in August when the leasing office asks for proof.' },
    ],
    faqs: [
      { q: 'Do ASU students need renters insurance?', a: 'Many student leases near ASU require it, and at roughly $12–20 per month it is worth carrying regardless. The liability coverage, which pays for damage you cause to the property or injury to a guest, is the most valuable part.' },
      { q: 'How much renters insurance should a student get?', a: 'Around $15,000–25,000 of personal property coverage and at least $100,000 of liability, with a $250–500 deductible. Liability is the cheapest component and covers the largest potential loss.' },
      { q: 'Does one renters policy cover all roommates?', a: 'No. A policy covers the named insured and their belongings, so each roommate in a shared house near ASU generally needs their own policy.' },
      { q: 'Can I use my parents insurance instead of renters insurance?', a: 'Sometimes. Some homeowners policies extend limited coverage to a dependent full-time student living away from home. Confirm the liability limit and check that your landlord will accept it as proof of coverage.' },
    ],
    related: ['asu-security-deposit-arizona-law', 'lease-mistakes-asu-students', 'asu-off-campus-housing-cost-breakdown-2027'],
  },
}
