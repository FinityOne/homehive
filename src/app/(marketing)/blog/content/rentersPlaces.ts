/* Renter-facing articles about location, commute, and the four ASU campuses. */

import type { ArticleBody } from './types'

export const RENTERS_PLACES_BODIES: Record<string, ArticleBody> = {
  // ───────────────────────────────────────────────────────────────────────────
  'walk-to-asu-tempe-campus-apartments': {
    lede: '"Walking distance to ASU" is the most abused phrase in Tempe real estate. Here are the genuine 5, 10, and 15-minute walking rings around the Tempe campus — and which of those walks are pleasant in January and punishing in August.',
    takeaways: [
      'A true 10-minute walk to the ASU Tempe campus covers roughly half a mile, not the two miles many listings imply.',
      'Walk time should be measured to your college building, not to the campus edge — crossing the Tempe campus itself can add ten minutes.',
      'Any walk over about fifteen minutes becomes a different decision in summer, when afternoon temperatures regularly exceed 110 degrees.',
      'Shade, crossings, and the Rural Road and Apache Boulevard intersections affect real walk time more than straight-line distance does.',
    ],
    blocks: [
      { kind: 'p', text: 'Distance to campus is the single largest driver of rent near ASU, which is exactly why listings are so loose about it. A unit two miles out is described as walkable. A unit across a six-lane road is described as steps from campus. Both statements are doing work.' },
      { kind: 'p', text: 'Walking speed for an unhurried person carrying a backpack is roughly three miles an hour. That gives you the honest conversion, and it is less generous than the listings.' },

      { kind: 'h', text: 'The real rings' },
      { kind: 'table', head: ['Walk time', 'Distance', 'What that covers', 'Rent'], rows: [
        ['5 minutes', '~0.25 mi', 'Immediately adjacent streets, parts of the Mill Avenue corridor', 'Highest in the market'],
        ['10 minutes', '~0.5 mi', 'North of campus toward Mill, blocks east toward Rural', 'High'],
        ['15 minutes', '~0.75 mi', 'Across Apache, south toward Broadway, east past Rural', 'Moderate'],
        ['25+ minutes', '1.25 mi+', 'Bike or light rail territory, not a daily walk in summer', 'Lowest'],
      ] },

      { kind: 'h', text: 'Measure to your building, not to the campus' },
      { kind: 'p', text: 'The Tempe campus is large. A 10-minute walk to the campus boundary plus an 8-minute walk across it to an engineering lecture hall is an 18-minute commute, and nobody describes it that way in a listing.' },
      { kind: 'p', text: 'Before you sign, find the building where most of your classes actually meet and measure to that. Students in colleges clustered at one end of campus can effectively halve their commute by choosing the right side of campus to live on.' },
      { kind: 'callout', title: 'The August test', text: 'Walk the route once at 3pm on the hottest day you are in Tempe before you sign. A 15-minute walk at 112 degrees is not the same product as a 15-minute walk in February, and the lease runs through both.' },

      { kind: 'h', text: 'What makes a walk worse than the map says' },
      { kind: 'list', items: [
        'Major arterial crossings. Rural Road and Apache Boulevard add real minutes waiting at signals, and crossing mid-block is not an option.',
        'Shade. A shaded route and an exposed route of identical length are different experiences from May through September.',
        'Elevation and underpasses, which are minor in Tempe but matter at the canal crossings.',
        'Where you actually enter campus. Some perimeter entrances put you much closer to the core than others.',
      ] },

      { kind: 'h', text: 'When to stop walking and start riding' },
      { kind: 'p', text: 'Past about three quarters of a mile, biking dominates walking on every dimension except summer sweat, and the light rail dominates both for anything over a mile and a half. Students who accept that early get a much better rent-to-convenience trade than students who insist on walking and pay the campus-adjacent premium for it.' },
    ],
    faqs: [
      { q: 'How far is walking distance to ASU Tempe?', a: 'A genuine 10-minute walk is about half a mile, and 15 minutes is about three quarters of a mile. Listings frequently describe units a mile or more away as walkable, which is a bike or light rail commute in practice.' },
      { q: 'What should I measure when checking distance to ASU?', a: 'Measure to the building where most of your classes meet, not to the campus edge. The Tempe campus is large enough that crossing it can add ten minutes to the walk.' },
      { q: 'Is it too hot to walk to ASU in summer?', a: 'Afternoon temperatures regularly exceed 110 degrees from June through September, which makes walks over roughly fifteen minutes genuinely difficult. Walk your intended route in the afternoon heat before committing to it for a year.' },
      { q: 'Are apartments within walking distance of ASU more expensive?', a: 'Yes. Proximity to the Tempe campus is the largest single driver of rent in the market, and the five-minute ring is the most expensive area for students.' },
    ],
    related: ['tempe-neighborhoods-ranked', 'asu-light-rail-apartments-guide', 'cheapest-apartments-near-asu-tempe'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-light-rail-apartments-guide': {
    lede: 'The Valley Metro light rail turns a six-mile gap into a short ride, and rent falls off faster than travel time rises. For an ASU student without a car, it is the best value structure in the entire Tempe market.',
    takeaways: [
      'Rent near ASU declines with distance from the Tempe campus faster than light rail travel time increases, which makes stops several stations out the best value in the market.',
      'Living near a light rail station removes the need for a car, a campus parking permit, and apartment parking fees at once.',
      'Walk time from the apartment to the station matters as much as ride time; a 12-minute walk to the platform cancels the advantage.',
      'Check service frequency at the hours you travel — late-night and weekend headways are longer than weekday peaks.',
    ],
    blocks: [
      { kind: 'p', text: 'Most students evaluate housing on distance to campus. The better variable is total door-to-door time, and once a train is involved those two stop agreeing.' },
      { kind: 'p', text: 'A room half a mile from campus and a room near a station three stops out can have similar door-to-door times, and very different rent. That gap is the opportunity.' },

      { kind: 'h', text: 'The arithmetic of a transit commute' },
      { kind: 'p', text: 'Total commute is four parts, and students usually only think about one of them:' },
      { kind: 'steps', items: [
        'Walk from your unit to the station. This is the part that ruins otherwise good options — anything over about seven minutes starts to hurt, every day, in summer.',
        'Wait for the train, which averages half the headway. At 12-minute frequency that is a 6-minute expected wait; at 20 minutes it is 10.',
        'Ride time, which is the only genuinely predictable part.',
        'Walk from the campus station to your building, which is the step everyone forgets and which can be ten minutes on a campus the size of ASU Tempe.',
      ] },
      { kind: 'p', text: 'Add those honestly and compare to a walk. The transit option often still wins on cost per minute, but only if part one is short.' },

      { kind: 'h', text: 'What you stop paying for' },
      { kind: 'list', items: [
        'A car, insurance, and gas, which for a student is frequently the second-largest expense after rent.',
        'An ASU campus parking permit.',
        'Apartment parking, which runs up to $150 a month when it is not included.',
        'The cost of parking enforcement mistakes, which is not zero in Tempe.',
      ] },
      { kind: 'callout', title: 'Verify the station walk yourself', text: 'Walk from the unit door to the platform before signing, at the time of day you would actually travel. Map walking estimates do not account for the arterial crossing between you and the station, and that crossing is often the whole problem.' },

      { kind: 'h', text: 'Choosing a stop' },
      { kind: 'table', head: ['Position on the line', 'Rent', 'Typical trade'], rows: [
        ['Campus-adjacent stations', 'Highest', 'You are paying for proximity you could get by walking'],
        ['Two to four stops out', 'Moderate', 'The value zone — short ride, materially lower rent'],
        ['Five or more stops out', 'Lowest', 'Real savings; ride time and late-night service start to bite'],
      ] },
      { kind: 'p', text: 'Also check the neighborhood immediately around the station, on foot, in the evening. Transit adjacency is a different kind of location than campus adjacency, and the right answer varies block by block rather than by stop.' },

      { kind: 'h', text: 'Who this does not suit' },
      { kind: 'p', text: 'Students with late labs, clinical rotations, or jobs that end after service thins out should price a car in anyway. Students at Polytechnic get nothing from this strategy — that campus is not on the line. And if you already own a car and will keep it, the savings shrink to the parking fee alone, which changes the calculation considerably.' },
    ],
    faqs: [
      { q: 'Can you live near ASU without a car?', a: 'Yes. The Valley Metro light rail connects the Tempe campus to neighborhoods several miles out, and students who live near a station can skip a car, a campus parking permit, and apartment parking fees entirely.' },
      { q: 'How far from ASU can I live and still commute by light rail?', a: 'Two to four stops out is the value zone — a short ride with materially lower rent. Five or more stops saves more but ride time and thinner late-night service start to matter.' },
      { q: 'What matters most when choosing a light rail apartment near ASU?', a: 'The walk from your door to the platform. Anything beyond about seven minutes cancels most of the advantage, especially in summer. Walk it yourself before signing.' },
      { q: 'Does the light rail serve all ASU campuses?', a: 'No. It connects Tempe and Downtown Phoenix, but the Polytechnic campus in Mesa is not on the line, so that campus effectively requires a car.' },
    ],
    related: ['walk-to-asu-tempe-campus-apartments', 'cheapest-apartments-near-asu-tempe', 'asu-parking-apartments-guide'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-parking-apartments-guide': {
    lede: 'Students budget carefully for an ASU parking permit and then discover the harder problem is where the car sleeps. A campus permit does not get you home, and the parking clause in your lease is the one that decides whether owning a car near ASU works at all.',
    takeaways: [
      'An ASU parking permit covers campus lots only — it has nothing to do with parking at your apartment.',
      'Assigned parking and unassigned parking are materially different products; get which one you have in writing.',
      'Many Tempe residential streets near ASU are permit-restricted, which makes free street parking unavailable rather than merely competitive.',
      'Confirm guest parking and the towing policy before signing, because both become expensive surprises.',
    ],
    blocks: [
      { kind: 'p', text: 'Two separate parking problems exist for a student with a car at ASU, and conflating them is how people end up paying twice and still circling at 11pm.' },
      { kind: 'p', text: 'Problem one is parking on campus during the day, which an ASU permit solves. Problem two is parking at home at night, which your lease solves, or does not.' },

      { kind: 'h', text: 'What to establish before signing' },
      { kind: 'list', items: [
        'Is parking included in rent, or billed separately? If separately, what is the monthly amount and can it be raised mid-lease?',
        'Is the space assigned to you by number, or is it first-come within a shared lot? Unassigned parking in a full building is not parking.',
        'How many spaces does the unit get? A 4-bedroom house with two spaces and four cars is a standing roommate conflict.',
        'Where do guests park, and for how long, and does it require a pass from the office?',
        'What is the towing policy, who enforces it, and what does it cost to recover a vehicle?',
        'Is the street outside permit-restricted, and does the lease entitle you to a residential permit?',
      ] },
      { kind: 'callout', title: 'The clause to read twice', text: 'If the lease says parking is "subject to availability," you do not have parking. You have the possibility of parking, which is a different thing to discover in August when every space is taken.' },

      { kind: 'h', text: 'Tempe residential permit zones' },
      { kind: 'p', text: 'Many of the streets closest to the Tempe campus are permit-restricted specifically to stop students and event traffic from parking in neighborhoods all day. On those streets, enforcement is real and routine.' },
      { kind: 'p', text: 'This matters most for the houses that look like the perfect find: close to campus, cheap, with a driveway that holds two cars and a lease signed by four students. The two who do not get the driveway have no legal place to leave a vehicle.' },

      { kind: 'h', text: 'The honest comparison' },
      { kind: 'table', head: ['Option', 'Monthly cost', 'What you give up'], rows: [
        ['Car + campus permit + apartment space', 'Highest', 'Nothing; this is the convenient option'],
        ['Car at home, transit to campus', 'Moderate', 'Campus permit cost; gain a parked car you rarely move'],
        ['No car, near light rail', 'Lowest', 'Spontaneity, and late-night or off-line trips'],
      ] },
      { kind: 'p', text: 'A surprising number of ASU students land best on the middle row — keep the car for groceries, trips, and the job in Scottsdale, and take the train to campus so you never buy a permit or fight for a campus space.' },

      { kind: 'h', text: 'If you already signed and parking is bad' },
      { kind: 'p', text: 'Ask the office about a paid assigned space, even if it was not offered; buildings often hold a few. Check whether a nearby garage sells monthly permits, which is frequently cheaper than people assume. And settle the allocation among roommates in writing before the resentment compounds — if two of four get the driveway, the other two should pay slightly less rent.' },
    ],
    faqs: [
      { q: 'Does an ASU parking permit let me park at my apartment?', a: 'No. An ASU permit covers campus lots only. Parking at your residence is governed entirely by your lease, and the two are separate costs.' },
      { q: 'What should I ask about parking before signing a lease near ASU?', a: 'Whether parking is included or billed separately, whether the space is assigned by number or first-come, how many spaces the unit gets, where guests park, and what the towing policy is.' },
      { q: 'Can I park on the street near ASU?', a: 'Often not. Many residential streets near the Tempe campus are permit-restricted with active enforcement, so street parking is unavailable rather than merely competitive.' },
      { q: 'Is it worth having a car at ASU?', a: 'Many students do best keeping a car at home for errands and jobs while commuting to campus by light rail, which avoids both a campus permit and the competition for campus spaces.' },
    ],
    related: ['asu-light-rail-apartments-guide', 'asu-apartment-tour-checklist', 'lease-mistakes-asu-students'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-west-campus-housing-guide': {
    lede: 'Almost everything written about ASU housing is written about Tempe. If you study at the West Valley campus in Glendale, that advice is not just unhelpful — it is wrong about the price, the inventory, and the commute.',
    takeaways: [
      'The ASU West Valley campus in Glendale is a smaller, quieter rental market than Tempe, and generally cheaper per bedroom.',
      'Inventory around the West Valley campus is dominated by conventional apartments and suburban houses rather than purpose-built student housing.',
      'The light rail does not serve the West Valley campus, so most students there drive or use bus connections.',
      'Students enrolled at West Valley sometimes live in Tempe for the social scene and commute — a real option, but a 30-plus-minute drive each way.',
    ],
    blocks: [
      { kind: 'p', text: 'The West Valley campus sits in northwest Phoenix near Glendale, and it is a genuinely different housing market from Tempe: fewer students per square mile, almost no by-the-bed student towers, and neighborhoods built for families rather than for undergraduates.' },
      { kind: 'p', text: 'That has advantages. It is quieter, less competitive, and typically cheaper. It also means the standard ASU housing playbook does not apply.' },

      { kind: 'h', text: 'What the market looks like' },
      { kind: 'list', items: [
        'Conventional apartment complexes leasing by the unit, not by the bed, on standard 12-month terms.',
        'Single-family rental houses in the surrounding neighborhoods, which work well for a group of three or four.',
        'Very little purpose-built student housing, which means fewer amenities and also less of the premium you pay for them.',
        'Less seasonal pressure — the February pre-leasing scramble that defines Tempe is much weaker here.',
      ] },
      { kind: 'callout', title: 'By the unit, not by the bed', text: 'Most West Valley inventory is leased by the apartment, so you need the full group assembled before you can sign and you are jointly liable for the whole rent. The individual by-the-bed lease common in Tempe is rare here.' },

      { kind: 'h', text: 'Getting to campus' },
      { kind: 'p', text: 'There is no light rail connection to the West Valley campus. Practically, students drive, use bus routes with transfers, or live close enough to bike. This changes the housing calculus substantially: parking at your residence matters more, and the car costs you avoided in Tempe come back.' },
      { kind: 'p', text: 'If you are choosing between a unit five minutes from campus and a cheaper one twenty minutes away, price the car time and fuel honestly, and remember that Phoenix summer makes a bike commute over about fifteen minutes unpleasant for a third of the year.' },

      { kind: 'h', text: 'Should you live in Tempe and commute?' },
      { kind: 'p', text: 'Some West Valley students do exactly this, because the social center of gravity at ASU is Tempe. It is a legitimate choice with a clear cost: a 30-plus-minute drive each way in traffic, done several times a week, plus parking at both ends.' },
      { kind: 'table', head: ['', 'Live near West Valley', 'Live in Tempe, commute'], rows: [
        ['Rent', 'Lower', 'Higher'],
        ['Commute', 'Short', '30+ minutes each way'],
        ['Social access', 'Limited', 'Full'],
        ['Car required', 'Usually', 'Yes, for this plan'],
      ] },
      { kind: 'p', text: 'The deciding question is how many days a week you are physically on campus. Two days a week makes the Tempe commute very reasonable. Five days a week makes it a part-time job.' },
    ],
    faqs: [
      { q: 'Where should ASU West Valley students live?', a: 'In the Glendale and northwest Phoenix neighborhoods around the campus, which are cheaper per bedroom than Tempe and mostly consist of conventional apartments and rental houses rather than student towers.' },
      { q: 'Is housing near ASU West Valley cheaper than Tempe?', a: 'Generally yes. The market has less student demand per square mile, little purpose-built student housing, and much weaker seasonal pre-leasing pressure.' },
      { q: 'Can I take the light rail to ASU West Valley?', a: 'No. The light rail does not serve the West Valley campus. Students there drive, bike if close, or use bus routes with transfers.' },
      { q: 'Can ASU West Valley students live in Tempe?', a: 'Some do, for the social scene, and commute 30-plus minutes each way by car. It works well for students on campus only two or three days a week and poorly for those there five days.' },
    ],
    related: ['asu-polytechnic-housing-guide', 'asu-downtown-phoenix-housing-guide', 'asu-off-campus-housing-cost-breakdown-2027'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-polytechnic-housing-guide': {
    lede: 'Polytechnic sits in southeast Mesa, well off the light rail, surrounded by neighborhoods that were never built for students. That makes it the cheapest ASU campus to live near, and the one where choosing the wrong street costs you an hour a day.',
    takeaways: [
      'The ASU Polytechnic campus in Mesa is the least expensive of the four ASU housing markets and the most car-dependent.',
      'There is no light rail service to Polytechnic, so transport planning is the first constraint rather than an afterthought.',
      'Inventory is mostly suburban rental houses and conventional apartments, which favors groups of three or four over solo renters.',
      'Programs at Polytechnic often involve lab and shop time with fixed hours, which makes a short, reliable commute more valuable than it is at other campuses.',
    ],
    blocks: [
      { kind: 'p', text: 'Polytechnic is the ASU campus that housing advice forgets. It sits in southeast Mesa on a former airbase, it is physically separated from the dense student neighborhoods of Tempe, and the surrounding area is suburban in a way that genuinely changes how you should search.' },

      { kind: 'h', text: 'The good part: price' },
      { kind: 'p', text: 'Southeast Mesa is the cheapest rental submarket of the four ASU campuses. The same money that rents a bedroom in a shared house near Mill Avenue rents considerably more space here, and you compete with far fewer students for it.' },
      { kind: 'p', text: 'The inventory skews toward suburban rental houses — three and four bedrooms, a yard, a garage, a driveway that actually fits the cars. For a group of three or four, this is the best space-per-dollar available anywhere in the ASU system.' },

      { kind: 'h', text: 'The hard part: getting there' },
      { kind: 'list', items: [
        'No light rail. This is the defining constraint. Plan on a car, or on living close enough to bike year-round.',
        'Bus service exists but with longer headways and transfers than the Tempe corridor, which makes it workable but not forgiving of a tight class schedule.',
        'Summer biking in Mesa is as hot as summer biking anywhere in the Valley, so a bike-only plan needs a hot-weather backup.',
        'Lab and shop courses with fixed start times punish an unreliable commute more than lecture-based schedules do.',
      ] },
      { kind: 'callout', title: 'Drive the commute at the hour you will drive it', text: 'Southeast Mesa traffic is very different at 7:45am than at noon. Before signing, drive from the unit to your building at your actual class time, and then decide whether the cheaper street is still cheaper.' },

      { kind: 'h', text: 'How to choose a street' },
      { kind: 'steps', items: [
        'Start from your building on campus and draw a realistic 15-minute drive. Almost everything you want is inside it.',
        'Prefer units with off-street parking for every tenant. Car dependence plus inadequate parking is the classic Polytechnic mistake.',
        'Check grocery and essentials access. Suburban Mesa can mean a ten-minute drive for things that are a five-minute walk in Tempe.',
        'If anyone in the group does not have a car, verify the bus route and its frequency at the hours they need, not just that a route exists.',
      ] },

      { kind: 'h', text: 'The Tempe question' },
      { kind: 'p', text: 'Polytechnic students sometimes live in Tempe for the social life and commute out. It is a longer drive than the West Valley equivalent and worth doing only for students who are on campus two or three days a week. For anyone with daily labs, living near Polytechnic and visiting Tempe on weekends is the better trade.' },
    ],
    faqs: [
      { q: 'Where do ASU Polytechnic students live?', a: 'Mostly in southeast Mesa neighborhoods within a short drive of campus, in suburban rental houses and conventional apartments. It is the cheapest of the four ASU housing markets and the most car-dependent.' },
      { q: 'Is there light rail to ASU Polytechnic?', a: 'No. Polytechnic is not served by the light rail. Students drive, bike if they live very close, or use bus routes with transfers and longer waits.' },
      { q: 'Is housing near ASU Polytechnic cheap?', a: 'It is the least expensive ASU submarket. The same budget that rents a bedroom near Mill Avenue rents substantially more space in southeast Mesa, with much less student competition.' },
      { q: 'Do I need a car at ASU Polytechnic?', a: 'Effectively yes, unless you live close enough to bike year-round and have a hot-weather backup. Transit coverage is thinner than at Tempe or Downtown Phoenix.' },
    ],
    related: ['asu-west-campus-housing-guide', 'asu-downtown-phoenix-housing-guide', 'asu-parking-apartments-guide'],
  },

  // ───────────────────────────────────────────────────────────────────────────
  'asu-downtown-phoenix-housing-guide': {
    lede: 'Downtown Phoenix is a real downtown — towers, garages, and rent set by young professionals rather than by students. Here is how an ASU Downtown student finds the units priced for a student in a market that mostly is not.',
    takeaways: [
      'The ASU Downtown Phoenix campus sits in an urban market where rent is set by professional renters, not by student demand.',
      'The light rail connects Downtown Phoenix directly to the Tempe campus, which makes living in one and studying in the other genuinely practical.',
      'Parking downtown is a garage cost rather than a parking lot question, and it is frequently unbundled from rent.',
      'Students in nursing and health programs should check clinical placement locations before signing, since rotations may be nowhere near campus.',
    ],
    blocks: [
      { kind: 'p', text: 'ASU Downtown houses nursing, health solutions, journalism, and public service programs, and it does so in the middle of an actual city center. That produces a housing market unlike anything around the Tempe campus.' },
      { kind: 'p', text: 'The buildings are larger, newer, and marketed at working professionals. The amenity sets are impressive and priced accordingly. There is almost no by-the-bed student leasing. And the competition for units is not other 19-year-olds, it is people with salaries.' },

      { kind: 'h', text: 'Where students find value downtown' },
      { kind: 'list', items: [
        'Older mid-rise and low-rise buildings in the surrounding neighborhoods, which lack the amenity packages and the premium attached to them.',
        'Shared apartments — splitting a two-bedroom downtown is dramatically cheaper per person than a studio, and most downtown inventory is designed for couples and singles rather than groups.',
        'Units a few light rail stops out of the core, which drop in price quickly while staying on a direct line to both campuses.',
        'Buildings where parking is unbundled, if you do not have a car. You stop paying for a space you do not use.',
      ] },
      { kind: 'callout', title: 'Check what rent includes downtown', text: 'Downtown leases commonly separate parking, storage, and amenity or technology fees from base rent. Compare total monthly outlay rather than the advertised figure, because the gap between the two is larger here than in Tempe.' },

      { kind: 'h', text: 'The Tempe connection' },
      { kind: 'p', text: 'The light rail runs between Downtown Phoenix and the Tempe campus, which makes two otherwise awkward plans workable: a Downtown student who wants Tempe social life, and a Tempe-based student taking a course downtown. Ride time is substantial but entirely predictable, and it requires no car.' },
      { kind: 'p', text: 'This is the only pair of ASU campuses where living at one and studying at the other is routinely practical.' },

      { kind: 'h', text: 'A specific warning for health students' },
      { kind: 'p', text: 'Nursing and health program clinical placements are assigned to hospitals and sites around the Valley, not to campus. A unit that is a four-minute walk to your college building may be a 40-minute drive from your rotation, and rotations often start very early.' },
      { kind: 'p', text: 'Before signing a 12-month lease, find out how placements are assigned and where they tend to be. Students who optimize purely for walking distance to the campus building sometimes regret it in their clinical semester.' },
      { kind: 'table', head: ['Priority', 'Best downtown choice'], rows: [
        ['Lowest rent', 'Shared older apartment a few stops out of the core'],
        ['Shortest walk to class', 'Core buildings, highest cost, unbundled parking'],
        ['Clinical flexibility', 'Near a freeway entrance, with parking'],
        ['Tempe social life', 'Anywhere on the light rail line'],
      ] },
    ],
    faqs: [
      { q: 'Where should ASU Downtown Phoenix students live?', a: 'Older mid-rise buildings in the surrounding neighborhoods, shared two-bedrooms, or units a few light rail stops out of the core. Rent downtown is set by professional renters, so students find value by avoiding the newest amenity buildings.' },
      { q: 'Can I live in Tempe and study at ASU Downtown?', a: 'Yes. The light rail runs directly between the Tempe and Downtown Phoenix campuses, making it the one ASU campus pair where living at one and studying at the other is routinely practical without a car.' },
      { q: 'Is Downtown Phoenix expensive for ASU students?', a: 'It is priced for working professionals rather than students, and leases often unbundle parking, storage, and amenity fees from base rent. Comparing total monthly cost rather than advertised rent is essential.' },
      { q: 'What should ASU nursing students consider when renting downtown?', a: 'Clinical placements are assigned to hospitals across the Valley, not to campus, and often start early. Factor freeway access and parking into the decision rather than optimizing only for walking distance to the college building.' },
    ],
    related: ['asu-light-rail-apartments-guide', 'asu-west-campus-housing-guide', 'asu-grad-student-housing-guide'],
  },
}
