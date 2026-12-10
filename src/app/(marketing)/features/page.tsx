import Link from 'next/link'
import {
  groupsFor, countBy, type Feature, type FeatureGroup,
} from '@/lib/featureMatrix'
import {
  PLANS, PLAN_ORDER, formatUsd, formatPropertyLimit, UNLIMITED_PROPERTIES,
} from '@/lib/landlordPlans'
import { FREE_PROPERTY_LIMIT } from '@/lib/landlordAccess'

/**
 * /features — the whole product, and which half of it costs money.
 *
 * The pricing page answers "what does a plan cost". It does not answer the
 * question a landlord actually asks first, which is "what do I get without
 * paying, and what do I only get if I do". That answer was spread across the
 * plan definitions, the paywall copy, two short lists on the pricing page and
 * the experience of clicking a locked nav item — so a landlord weighing us up
 * had to assemble it themselves, and most of them concluded that everything was
 * paid.
 *
 * So: one page, every feature, with a Free or Plan badge on each, and the price
 * list underneath. Nothing here is written twice — the rows come from
 * `featureMatrix.ts` (whose free/paid flags are checked against the portal's
 * real gate by `npm run verify:features`) and every figure comes from
 * `landlordPlans.ts`, the one price list in the app.
 *
 * A server component on purpose: it is a page people link to and search
 * engines read, there is nothing to interact with, and shipping it as static
 * HTML means the feature list is in the markup rather than behind a fetch.
 */

const FREE_LANDLORD_FEATURES = countBy('landlord', 'free')

function Badge({ feature }: { feature: Feature }) {
  const free = feature.access === 'free'
  return (
    <span className={`fx-badge ${free ? 'free' : 'plan'}`}>
      {free ? 'Free' : 'Plan'}
    </span>
  )
}

function Group({ group }: { group: FeatureGroup }) {
  return (
    <section className="fx-group" id={group.id}>
      <div className="fx-ghead">
        <h3 className="fx-gl">{group.label}</h3>
        <p className="fx-gb">{group.blurb}</p>
      </div>
      <ul className="fx-rows">
        {group.features.map(f => (
          <li className="fx-row" key={f.id}>
            <div className="fx-rmain">
              <div className="fx-rl">
                {f.label}
                {f.isNew && <span className="fx-new">New</span>}
              </div>
              <div className="fx-rd">{f.detail}</div>
            </div>
            <Badge feature={f} />
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function FeaturesPage() {
  const landlord = groupsFor('landlord')
  const student = groupsFor('student')

  return (
    <div className="fx-page">
      <style>{CSS}</style>

      {/* ── Hero ───────────────────────────────────────────────────────────── */}
      <header className="fx-hero">
        <div className="fx-kicker">Features &amp; pricing</div>
        <h1 className="fx-h1">
          Everything HomeHive does,<br />and exactly what it costs
        </h1>
        <p className="fx-lede">
          Students pay nothing, ever. Landlords build, publish and market their properties for
          free — a plan is what opens the renters those listings bring in, and everything that runs
          the tenancy afterwards. Every row below says which it is.
        </p>
        <div className="fx-cta">
          <Link href="/list-your-place" className="fx-btn primary">List your place free</Link>
          <Link href="/pricing" className="fx-btn">See plan pricing</Link>
        </div>
      </header>

      {/* ── The two promises ───────────────────────────────────────────────── */}
      <section className="fx-promises">
        <div className="fx-promise students">
          <div className="fx-pt">Students</div>
          <div className="fx-pbig">Free. All of it.</div>
          <p className="fx-pd">
            Browse, shortlist, match with roommates, book tours, sign your lease and pay rent — no
            account required to start, no fee at any point. Not a trial. We make money from
            landlords, and charging students would make us just another rental site.
          </p>
        </div>
        <div className="fx-promise landlords">
          <div className="fx-pt">Landlords</div>
          <div className="fx-pbig">
            Free to list.<br />Free to market.
          </div>
          <p className="fx-pd">
            Up to {FREE_PROPERTY_LIMIT} properties, the full editor, live listings in front of
            students, and {FREE_LANDLORD_FEATURES} free tools including the whole promotion kit —
            flyers, posts and tracked links. No card to get started.
          </p>
        </div>
      </section>

      {/* ── Where the line sits ────────────────────────────────────────────── */}
      <section className="fx-line">
        <h2 className="fx-h2">Where the paid line actually sits</h2>
        <div className="fx-cols">
          <div className="fx-col free">
            <div className="fx-ct">Free, no plan</div>
            <ul>
              <li>Up to {FREE_PROPERTY_LIMIT} properties, fully built</li>
              <li>Your listing live and public, immediately</li>
              <li>The whole promotion kit — posts, flyers, tracked links</li>
              <li>An email each time a student enquires (details masked)</li>
            </ul>
          </div>
          <div className="fx-col paid">
            <div className="fx-ct">What a plan opens</div>
            <ul>
              <li>The contact details of every student who enquires</li>
              <li>Screening, tours, roommate groups, performance data</li>
              <li>Leases, renewals, tenant records, move-out reports</li>
              <li>Online rent collection, late fees, reminders, expenses</li>
            </ul>
          </div>
        </div>
        <p className="fx-note">
          Nothing you build on the free tier is thrown away, and no tier holds a feature back from
          another — the only difference between plans is how many properties you can have live at
          once.
        </p>
      </section>

      {/* ── Landlord features ──────────────────────────────────────────────── */}
      <section className="fx-section">
        <h2 className="fx-h2">For landlords, feature by feature</h2>
        {landlord.map(g => <Group group={g} key={g.id} />)}
      </section>

      {/* ── Pricing ────────────────────────────────────────────────────────── */}
      <section className="fx-section" id="pricing">
        <h2 className="fx-h2">The price list</h2>
        <p className="fx-sublede">
          One axis: how many properties you can have live. Count your doors and the plan follows.
          Every tier is the whole product.
        </p>

        <div className="fx-plans">
          <div className="fx-plan">
            <div className="fx-pn">Free</div>
            <div className="fx-price">$0<span>/mo</span></div>
            <div className="fx-plim">
              Up to {FREE_PROPERTY_LIMIT} properties, live and public
            </div>
            <ul className="fx-pf">
              <li>Build and publish your listings</li>
              <li>The full promotion kit</li>
              <li>Masked inquiry alerts</li>
            </ul>
            <Link href="/list-your-place" className="fx-btn full">Start free</Link>
          </div>

          {PLAN_ORDER.map(tier => {
            const p = PLANS[tier]
            return (
              <div className={`fx-plan${p.highlight ? ' hot' : ''}`} key={tier}>
                {p.highlight && <div className="fx-tag">Most popular</div>}
                <div className="fx-pn">{p.name}</div>
                <div className="fx-price">
                  {formatUsd(p.priceCents)}<span>/mo</span>
                </div>
                <div className="fx-plim">
                  {p.propertyLimit >= UNLIMITED_PROPERTIES
                    ? 'Unlimited properties live'
                    : `${formatPropertyLimit(p.propertyLimit)} ${p.propertyLimit === 1 ? 'property' : 'properties'} live`}
                </div>
                <ul className="fx-pf">
                  {p.features.slice(0, 4).map(f => <li key={f}>{f}</li>)}
                </ul>
                <Link href="/pricing" className={`fx-btn full${p.highlight ? ' primary' : ''}`}>
                  Choose {p.name}
                </Link>
              </div>
            )
          })}
        </div>

        <div className="fx-fees">
          <h3 className="fx-h3">Fees we do not charge</h3>
          <ul>
            <li><strong>No per-lead charge.</strong> However many students enquire, they are all yours.</li>
            <li><strong>No commission.</strong> We take nothing from the rent you collect.</li>
            <li><strong>No listing or setup fee</strong>, and no charge to publish.</li>
            <li><strong>No broker fee to students</strong>, at any point.</li>
          </ul>
          <p className="fx-note">
            The one charge that is not a plan: a tenant paying rent by card or bank transfer sees a
            processing surcharge at checkout. That covers what the card networks charge and is never
            taken out of your rent — your landlord surfaces show rent, utilities and late fees only.
          </p>
        </div>
      </section>

      {/* ── Student features ───────────────────────────────────────────────── */}
      <section className="fx-section">
        <h2 className="fx-h2">For students — every row is free</h2>
        <p className="fx-sublede">
          There is no student tier, no premium search and no paywalled listing. This is the whole
          list.
        </p>
        {student.map(g => <Group group={g} key={g.id} />)}
      </section>

      <footer className="fx-foot">
        <div className="fx-fh">Ready when you are</div>
        <div className="fx-cta">
          <Link href="/list-your-place" className="fx-btn primary">List your place free</Link>
          <Link href="/homes" className="fx-btn">Browse listings</Link>
          <Link href="/pricing" className="fx-btn">Pricing &amp; FAQ</Link>
        </div>
        <p className="fx-note" style={{ marginTop: 18 }}>
          Questions about any row on this page? <a href="mailto:hello@homehive.live">hello@homehive.live</a>
          {' · '}
          <Link href="/for-landlords">More for landlords</Link>
        </p>
      </footer>
    </div>
  )
}

/**
 * The home-page palette: cream ground, maroon structure, gold for action.
 *
 * Gold is 1.6:1 on cream, so it never carries text on a light band — it is used
 * here only as a fill under white text and as a rule, exactly as the home page
 * design system requires.
 */
const CSS = `
  @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@300;400;500;600;700&family=Fraunces:wght@300;400;600&display=swap');

  .fx-page { font-family: 'DM Sans', sans-serif; background: #FBF7F4; color: #1F1517; }
  .fx-page section, .fx-hero, .fx-foot { max-width: 1020px; margin: 0 auto; padding: 0 20px; }

  .fx-hero { padding-top: 56px; padding-bottom: 36px; text-align: center; }
  .fx-kicker { font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 1.6px; color: #8C1D40; }
  .fx-h1 { font-family: 'Fraunces', serif; font-size: 46px; line-height: 1.08; font-weight: 400; letter-spacing: -1.4px; margin: 14px 0 0; }
  .fx-lede { font-size: 16px; line-height: 1.7; color: #6E5B59; max-width: 680px; margin: 18px auto 0; }
  .fx-cta { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; margin-top: 24px; }

  .fx-btn { display: inline-block; text-decoration: none; font-size: 14px; font-weight: 700; padding: 12px 22px; border-radius: 10px; border: 1.5px solid #E3D9D5; background: #fff; color: #1F1517; }
  .fx-btn:hover { border-color: #8C1D40; color: #8C1D40; }
  .fx-btn.primary { background: #8C1D40; border-color: #8C1D40; color: #fff; }
  .fx-btn.primary:hover { background: #6c002a; color: #fff; }
  .fx-btn.full { display: block; text-align: center; margin-top: 16px; }

  .fx-promises { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; padding-top: 12px; padding-bottom: 12px; }
  .fx-promise { border-radius: 16px; padding: 26px 24px; border: 1.5px solid #E6DCD7; background: #fff; }
  .fx-promise.landlords { background: #1F1517; border-color: #1F1517; color: #FBF7F4; }
  .fx-pt { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 1.2px; color: #8C1D40; }
  .fx-promise.landlords .fx-pt { color: #FFC627; }
  .fx-pbig { font-family: 'Fraunces', serif; font-size: 30px; line-height: 1.12; font-weight: 400; letter-spacing: -0.9px; margin: 10px 0 12px; }
  .fx-pd { font-size: 14px; line-height: 1.72; color: #6E5B59; }
  .fx-promise.landlords .fx-pd { color: #D8CFCB; }

  .fx-h2 { font-family: 'Fraunces', serif; font-size: 30px; font-weight: 400; letter-spacing: -0.9px; margin: 0 0 6px; }
  .fx-h3 { font-size: 16px; font-weight: 700; margin-bottom: 10px; }
  .fx-sublede { font-size: 14.5px; line-height: 1.7; color: #6E5B59; max-width: 640px; margin-bottom: 22px; }
  .fx-section { padding-top: 44px; }

  .fx-line { padding-top: 44px; }
  .fx-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 18px; }
  .fx-col { border-radius: 14px; padding: 20px 22px; background: #fff; border: 1.5px solid #E6DCD7; }
  .fx-col.free { border-color: #0f7a43; }
  .fx-ct { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 1.1px; margin-bottom: 12px; color: #8C1D40; }
  .fx-col.free .fx-ct { color: #0f7a43; }
  .fx-col ul, .fx-fees ul { list-style: none; display: flex; flex-direction: column; gap: 9px; }
  .fx-col li, .fx-fees li { font-size: 14px; line-height: 1.6; color: #3D2F31; padding-left: 20px; position: relative; }
  .fx-col li::before, .fx-fees li::before { content: '—'; position: absolute; left: 0; color: #C9A227; font-weight: 700; }
  .fx-note { font-size: 13px; line-height: 1.7; color: #8A7875; margin-top: 16px; max-width: 700px; }
  .fx-note a { color: #8C1D40; }

  .fx-group { margin-bottom: 26px; }
  .fx-ghead { border-bottom: 2px solid #E6DCD7; padding-bottom: 10px; margin-bottom: 4px; }
  .fx-gl { font-size: 17px; font-weight: 700; letter-spacing: -0.2px; }
  .fx-gb { font-size: 13.5px; line-height: 1.65; color: #8A7875; margin-top: 4px; max-width: 700px; }
  .fx-rows { list-style: none; }
  .fx-row { display: flex; gap: 16px; align-items: flex-start; justify-content: space-between; padding: 14px 0; border-bottom: 1px solid #EFE7E3; }
  .fx-rmain { min-width: 0; }
  .fx-rl { font-size: 14.5px; font-weight: 700; color: #1F1517; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .fx-rd { font-size: 13.5px; line-height: 1.65; color: #6E5B59; margin-top: 3px; max-width: 760px; }
  .fx-new { font-size: 9.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; background: #FFC627; color: #1F1517; border-radius: 20px; padding: 2px 8px; }

  .fx-badge { flex-shrink: 0; font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.7px; padding: 4px 11px; border-radius: 20px; }
  .fx-badge.free { background: #0f7a43; color: #fff; }
  .fx-badge.plan { background: #F3EBE7; color: #6E5B59; }

  .fx-plans { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; }
  .fx-plan { background: #fff; border: 1.5px solid #E6DCD7; border-radius: 15px; padding: 22px 20px; display: flex; flex-direction: column; position: relative; }
  .fx-plan.hot { border-color: #8C1D40; box-shadow: 0 10px 30px rgba(140,29,64,0.1); }
  .fx-tag { position: absolute; top: -11px; left: 20px; background: #8C1D40; color: #fff; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; padding: 4px 10px; border-radius: 20px; }
  .fx-pn { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 1px; color: #8C1D40; }
  .fx-price { font-family: 'Fraunces', serif; font-size: 34px; font-weight: 400; letter-spacing: -1.2px; margin: 8px 0 2px; }
  .fx-price span { font-family: 'DM Sans', sans-serif; font-size: 13px; font-weight: 500; color: #8A7875; letter-spacing: 0; }
  .fx-plim { font-size: 12.5px; font-weight: 600; color: #3D2F31; line-height: 1.5; min-height: 34px; }
  .fx-pf { list-style: none; margin-top: 12px; display: flex; flex-direction: column; gap: 7px; flex: 1; }
  .fx-pf li { font-size: 12.5px; line-height: 1.55; color: #6E5B59; padding-left: 15px; position: relative; }
  .fx-pf li::before { content: '·'; position: absolute; left: 3px; color: #C9A227; font-weight: 700; }

  .fx-fees { background: #fff; border: 1.5px solid #E6DCD7; border-radius: 15px; padding: 24px; margin-top: 26px; }

  .fx-foot { padding-top: 52px; padding-bottom: 80px; text-align: center; }
  .fx-fh { font-family: 'Fraunces', serif; font-size: 26px; font-weight: 400; letter-spacing: -0.8px; margin-bottom: 18px; }
  .fx-foot .fx-note { margin-left: auto; margin-right: auto; }
  .fx-foot a { color: #8C1D40; }

  @media (max-width: 900px) {
    .fx-plans { grid-template-columns: 1fr 1fr; }
  }
  @media (max-width: 680px) {
    .fx-h1 { font-size: 34px; letter-spacing: -1px; }
    .fx-h2 { font-size: 25px; }
    .fx-promises, .fx-cols, .fx-plans { grid-template-columns: 1fr; }
    .fx-row { flex-direction: row-reverse; justify-content: flex-end; }
  }
`
