import { publicDb } from '@/lib/homeData'
import { PUBLIC_STATUS_FILTER } from '@/lib/properties'
import { PLANS, PLAN_ORDER, formatUsd, formatPropertyLimit } from '@/lib/landlordPlans'
import { FREE_PROPERTY_LIMIT } from '@/lib/landlordAccess'
import '@/styles/brand-tokens.css'

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://homehive.live'

// A marketing page with one public number on it. It used to be rendered from
// scratch on every visit for no reason anyone intended: the count went through
// the cookie-reading server client, and reading cookies opts a route out of
// prerendering entirely. The count is the same for every visitor, so it is
// read anonymously and cached with the page.
export const revalidate = 300

export const metadata = {
  title: 'List Your Place Free on HomeHive — ASU Student Rentals in Tempe',
  description: 'Post your rental or sublease near ASU for free — live to students the same day, no review queue, no card. Landlord plans from $19.99/month unlock the leads: no per-lead fees, no commission.',
  keywords: [
    'list property near ASU',
    'rent to ASU students',
    'landlord housing platform Tempe',
    'list property Arizona State',
    'student rental Tempe AZ',
    'list house near ASU',
  ],
  openGraph: {
    title: 'List Your Place Free on HomeHive — ASU Student Rentals in Tempe',
    description: 'Post your rental or sublease near ASU for free — live to students the same day, no review queue, no card. Landlord plans from $19.99/month unlock the leads: no per-lead fees, no commission.',
    url: `${SITE_URL}/for-landlords`,
    siteName: 'HomeHive',
    type: 'website' as const,
    images: [
      {
        url: `${SITE_URL}/opengraph-image`,
        width: 1200,
        height: 630,
        alt: 'HomeHive — List Your Place Near ASU',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image' as const,
    title: 'List Your Place on HomeHive',
    description: 'List your place free and reach pre-vetted ASU students looking for housing. Plans from $19.99/month unlock the leads.',
    images: [`${SITE_URL}/opengraph-image`],
  },
  alternates: { canonical: `${SITE_URL}/for-landlords` },
}

const breadcrumbSchema = {
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
    { '@type': 'ListItem', position: 2, name: 'For Landlords', item: `${SITE_URL}/for-landlords` },
  ],
}

// Public social proof, so it counts what a student would actually find: test
// listings, unapproved and archived rows are all excluded. An unfiltered count
// here quoted our own test data back to prospective landlords.
async function getListingCount(): Promise<number> {
  const { count } = await publicDb
    .from('properties')
    .select('*', { count: 'exact', head: true })
    .eq('is_active', true)
    .eq('admin_status', 'active')
    .eq('is_test', false)
    .is('archived_at', null)
    .or(PUBLIC_STATUS_FILTER)
  return count ?? 0
}

export default async function ForLandlordsPage() {
  const listingCount = await getListingCount()

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }}
      />
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,300..700;1,6..72,300..700&family=Geist:wght@300;400;500;600;700&display=swap');
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
        body { font-family: var(--hh-font-ui); background: var(--hh-bg); color: var(--hh-text); }

        .wrap { max-width: 1000px; margin: 0 auto; padding: 0 24px; }
        .section { padding: 72px 0; }
        .section + .section { border-top: 1px solid var(--hh-border-faint); }

        /* HERO */
        .hero { padding: 80px 0 72px; text-align: center; }
        .hero-label { display: inline-flex; align-items: center; gap: 7px; background: #f0fdf4; color: #166534; font-size: 11px; font-weight: 700; letter-spacing: 0.8px; text-transform: uppercase; padding: 5px 12px; border-radius: 20px; margin-bottom: 24px; border: 1px solid #bbf7d0; }
        .hero-h1 { font-family: var(--hh-font-display); font-size: 54px; font-weight: 300; line-height: 1.08; letter-spacing: -1.5px; color: var(--hh-text); margin-bottom: 20px; max-width: 720px; margin-left: auto; margin-right: auto; }
        .hero-h1 em { font-style: italic; color: var(--hh-primary); }
        .hero-sub { font-size: 17px; color: var(--hh-text-muted); line-height: 1.7; max-width: 520px; margin: 0 auto 36px; }
        .hero-cta-row { display: flex; align-items: center; justify-content: center; gap: 14px; flex-wrap: wrap; }
        .btn-primary { display: inline-block; background: var(--hh-primary); color: #fff; padding: 14px 32px; border-radius: 8px; font-size: 15px; font-weight: 600; text-decoration: none; font-family: var(--hh-font-ui); transition: background 0.2s; }
        .btn-primary:hover { opacity: 0.88; }
        .btn-ghost { display: inline-block; color: var(--hh-text-muted); padding: 14px 20px; border-radius: 8px; font-size: 14px; font-weight: 500; text-decoration: none; transition: color 0.15s; }
        .btn-ghost:hover { color: var(--hh-text); }

        /* PAIN POINTS */
        .pain-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; }
        .pain-card { background: #fff; border: 1px solid var(--hh-border-faint); border-radius: 14px; padding: 24px; }
        .pain-platform { font-size: 11px; font-weight: 700; letter-spacing: 0.6px; text-transform: uppercase; color: var(--hh-text-muted); margin-bottom: 8px; }
        .pain-problem { font-size: 14px; color: var(--hh-text); line-height: 1.6; }
        .pain-strike { text-decoration: line-through; color: var(--hh-text-muted); }
        .pain-vs { text-align: center; font-size: 13px; font-weight: 600; color: var(--hh-primary); margin: 28px 0 20px; }
        .hive-card { background: var(--hh-primary); border-radius: 14px; padding: 24px 28px; color: #fff; }
        .hive-card-title { font-family: var(--hh-font-display); font-size: 20px; font-weight: 300; margin-bottom: 12px; letter-spacing: -0.3px; }
        .hive-points { display: flex; flex-direction: column; gap: 8px; }
        .hive-pt { font-size: 14px; display: flex; align-items: flex-start; gap: 8px; line-height: 1.5; }
        .hive-check { color: var(--hh-accent-strong); flex-shrink: 0; font-weight: 700; margin-top: 1px; }

        /* HOW IT WORKS */
        .section-label { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; color: var(--hh-text-muted); margin-bottom: 10px; }
        .section-h2 { font-family: var(--hh-font-display); font-size: 38px; font-weight: 300; letter-spacing: -0.8px; color: var(--hh-text); margin-bottom: 10px; }
        .section-sub { font-size: 15px; color: var(--hh-text-muted); line-height: 1.7; margin-bottom: 40px; max-width: 520px; }
        .steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; }
        .step-card { background: #fff; border: 1px solid var(--hh-border-faint); border-radius: 14px; padding: 24px; position: relative; }
        .step-num { font-family: var(--hh-font-display); font-size: 40px; font-weight: 300; color: var(--hh-border-faint); letter-spacing: -1px; line-height: 1; margin-bottom: 12px; }
        .step-title { font-size: 15px; font-weight: 600; color: var(--hh-text); margin-bottom: 6px; }
        .step-desc { font-size: 13px; color: var(--hh-text-muted); line-height: 1.6; }

        /* LISTING TYPES */
        .type-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
        .type-card { background: #fff; border: 1px solid var(--hh-border-faint); border-radius: 14px; padding: 24px; }
        .type-icon { font-size: 28px; margin-bottom: 12px; }
        .type-title { font-size: 15px; font-weight: 700; color: var(--hh-text); margin-bottom: 6px; }
        .type-desc { font-size: 13px; color: var(--hh-text-muted); line-height: 1.6; margin-bottom: 12px; }
        .type-tag { display: inline-block; font-size: 11px; font-weight: 600; padding: 3px 9px; border-radius: 20px; background: rgba(140,29,64,0.08); color: var(--hh-primary); border: 1px solid rgba(140,29,64,0.15); }

        /* PRICING */
        .tier-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; max-width: 820px; margin: 0 auto 24px; }
        .tier-box { background: #fff; border: 1.5px solid var(--hh-border-faint); border-radius: 16px; padding: 26px 22px; position: relative; text-align: center; }
        .tier-box-featured { border: 2px solid var(--hh-primary); }
        .tier-box-flag { position: absolute; top: -11px; left: 50%; transform: translateX(-50%); background: var(--hh-primary); color: var(--hh-accent); font-size: 10px; font-weight: 700; letter-spacing: 0.5px; text-transform: uppercase; padding: 3px 11px; border-radius: 20px; white-space: nowrap; }
        .tier-box-name { font-size: 14px; font-weight: 700; color: var(--hh-text); text-transform: uppercase; letter-spacing: 0.6px; }
        .tier-box-price { font-family: var(--hh-font-display); font-size: 42px; font-weight: 300; color: var(--hh-text); letter-spacing: -2px; line-height: 1; margin: 12px 0 2px; }
        .tier-box-price span { font-family: var(--hh-font-body, inherit); font-size: 14px; color: var(--hh-text-muted); letter-spacing: 0; }
        .tier-box-limit { font-size: 13px; font-weight: 600; color: var(--hh-primary); }
        .tier-box-aud { font-size: 13px; color: var(--hh-text-muted); line-height: 1.6; margin: 12px 0 0; }
        .tier-included { background: #fff; border: 1.5px solid var(--hh-border-faint); border-radius: 16px; padding: 24px 28px; max-width: 820px; margin: 0 auto 28px; }
        .tier-included-h { font-size: 12px; font-weight: 700; letter-spacing: 0.8px; text-transform: uppercase; color: var(--hh-text-muted); margin-bottom: 16px; }
        .tier-included-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 24px; }
        .pricing-feat { display: flex; align-items: center; gap: 10px; font-size: 14px; color: var(--hh-text); }
        .feat-check { width: 20px; height: 20px; border-radius: 50%; background: #f0fdf4; border: 1px solid #bbf7d0; display: flex; align-items: center; justify-content: center; font-size: 11px; color: #166534; flex-shrink: 0; }

        /* BOTTOM CTA */
        .bottom-cta { background: var(--hh-hive-800); border-radius: 20px; padding: 56px 40px; text-align: center; margin: 0 0 80px; }
        .bottom-cta-h2 { font-family: var(--hh-font-display); font-size: 38px; font-weight: 300; color: #fff; letter-spacing: -0.8px; margin-bottom: 12px; }
        .bottom-cta-h2 em { font-style: italic; color: var(--hh-accent); }
        .bottom-cta-sub { font-size: 15px; color: rgba(255,255,255,0.6); margin-bottom: 32px; }
        .btn-gold { display: inline-block; background: var(--hh-accent); color: var(--hh-ink-900); padding: 14px 32px; border-radius: 8px; font-size: 15px; font-weight: 700; text-decoration: none; font-family: var(--hh-font-ui); transition: background 0.2s; }
        .btn-gold:hover { background: #f0b820; }

        @media (max-width: 768px) {
          .hero-h1 { font-size: 38px; letter-spacing: -1px; }
          .pain-grid { grid-template-columns: 1fr; }
          .steps { grid-template-columns: 1fr; }
          .type-grid { grid-template-columns: 1fr; }
          .bottom-cta { padding: 40px 24px; }
          .bottom-cta-h2 { font-size: 28px; }
          .section-h2 { font-size: 28px; }
          .hero { padding: 48px 0 40px; }
        }
      `}</style>

      {/* HERO */}
      <div className="hero">
        <div className="wrap">
          <div className="hero-label">🏠 For Landlords &amp; Subleasing Students</div>
          <h1 className="hero-h1">
            Your listing, not lost in the<br /><em>Facebook jungle.</em>
          </h1>
          <p className="hero-sub">
            Skip Zillow fees and the endless scroll of Marketplace posts. Posting is free and your place is live to pre-vetted ASU students the same day — no noise, no scams, no card to be seen.
          </p>
          <div className="hero-cta-row">
            {/* Writing the listing is free, needs no account, and since Dec
                2026 publishing it is free too — the plan buys the leads, not
                the visibility. The price is stated under the fold and again at
                the end of the form. Asking for a card before anybody has seen
                a question was the old order, and it is the wrong one. */}
            <a href="/list-your-place" className="btn-primary">Write your listing — free →</a>
            <a href="#how-it-works" className="btn-ghost">See how it works ↓</a>
          </div>
        </div>
      </div>

      {/* PAIN POINTS */}
      <div className="section">
        <div className="wrap">
          <div className="section-label">The problem</div>
          <div className="section-h2">Every other platform is working against you.</div>
          <div className="section-sub">You post, cross your fingers, and compete with 200 other listings. Meanwhile students can't tell real offers from scams.</div>

          <div className="pain-grid">
            <div className="pain-card">
              <div className="pain-platform">Zillow / Redfin</div>
              <p className="pain-problem"><span className="pain-strike">$30–$300/month</span> per listing. You're buried under paid ads. No student-specific filters. Leads are unvetted and low quality.</p>
            </div>
            <div className="pain-card">
              <div className="pain-platform">Facebook Marketplace</div>
              <p className="pain-problem"><span className="pain-strike">Unlimited scam reports.</span> Your listing drowns in the feed within hours. Responding to 50 low-quality DMs wastes your weekend.</p>
            </div>
            <div className="pain-card">
              <div className="pain-platform">Craigslist</div>
              <p className="pain-problem"><span className="pain-strike">Zero vetting.</span> Ghosting is the norm. No way to pre-screen tenants, no trust signals, no structured workflow.</p>
            </div>
          </div>

          <div className="pain-vs">vs.</div>

          <div className="hive-card">
            <div className="hive-card-title">HomeHive is built for this exact market.</div>
            <div className="hive-points">
              <div className="hive-pt"><span className="hive-check">✓</span> ASU students only — filtered, verified, actively searching near Tempe</div>
              <div className="hive-pt"><span className="hive-check">✓</span> Built-in lead pre-screening so you only talk to serious prospects</div>
              <div className="hive-pt"><span className="hive-check">✓</span> Your own landlord dashboard — leads, tenants, and leases in one place</div>
              <div className="hive-pt"><span className="hive-check">✓</span> One flat monthly price — no broker fees, no per-lead charges, no commission</div>
            </div>
          </div>
        </div>
      </div>

      {/* HOW IT WORKS */}
      <div className="section" id="how-it-works">
        <div className="wrap">
          <div className="section-label">How it works</div>
          <div className="section-h2">Live in 5 minutes.</div>
          <div className="section-sub">No lengthy approval process. No forms that feel like tax returns. Just a simple flow that gets you in front of students fast.</div>

          <div className="steps">
            <div className="step-card">
              <div className="step-num">01</div>
              <div className="step-title">Create your account</div>
              <div className="step-desc">First name, email, phone, password. That's it. Your landlord dashboard is ready immediately.</div>
            </div>
            <div className="step-card">
              <div className="step-num">02</div>
              <div className="step-title">Create your listing</div>
              <div className="step-desc">Walk through our 6-step guided wizard. Select listing type, describe your space, set your price, and add photos. No experience needed.</div>
            </div>
            <div className="step-card">
              <div className="step-num">03</div>
              <div className="step-title">Get vetted leads</div>
              <div className="step-desc">Students apply directly. Pre-screen answers (budget, lifestyle, move-in date) arrive in your inbox before you spend a minute talking.</div>
            </div>
          </div>
        </div>
      </div>

      {/* LISTING TYPES */}
      <div className="section">
        <div className="wrap">
          <div className="section-label">Listing types</div>
          <div className="section-h2">Whatever your situation, we've got the right type.</div>
          <div className="section-sub">Not everyone listing on HomeHive is a traditional landlord — and that's exactly the point.</div>

          <div className="type-grid">
            <div className="type-card">
              <div className="type-icon">🏠</div>
              <div className="type-title">Standard Rental</div>
              <div className="type-desc">You own or manage a property and want to rent a room or the whole unit to a student. Standard lease, your rules.</div>
              <span className="type-tag">Owner / Manager</span>
            </div>
            <div className="type-card">
              <div className="type-icon">✈️</div>
              <div className="type-title">Sublease</div>
              <div className="type-desc">You're a current tenant heading out for a summer or semester. Find a subletter who takes your spot temporarily while you keep your lease.</div>
              <span className="type-tag">Current tenant</span>
            </div>
            <div className="type-card">
              <div className="type-icon">🤝</div>
              <div className="type-title">Lease Transfer</div>
              <div className="type-desc">You want out of your lease entirely. Find someone to take over your lease from a specific date — clean handoff, no penalties.</div>
              <span className="type-tag">Current tenant</span>
            </div>
          </div>
        </div>
      </div>

      {/* FREE MARKETING TOOLS
          Added when promotion became a free feature. It goes immediately before
          pricing on purpose: the objection this page has to clear is "a listing
          nobody sees is worth nothing", and the answer is that getting it seen
          costs nothing either. */}
      <div className="section">
        <div className="wrap">
          <div className="section-label">Free marketing kit</div>
          <div className="section-h2">We don&apos;t just host your listing. We help you push it.</div>
          <div className="section-sub">
            Posting is free — and so is everything that gets the listing in front of students.
            You know which laundry room has a noticeboard and which group chat your current
            tenants are in. This is the kit for it, open on every account including a free one.
          </div>

          <div className="type-grid">
            <div className="type-card">
              <div className="type-icon">📝</div>
              <div className="type-title">Posts, already written</div>
              <div className="type-desc">
                A group post for the ASU housing pages, a reply for someone asking in a thread, an
                email a department can forward, and a text — all built from your listing, in your
                voice, so nothing in them can contradict the rent on your page.
              </div>
              <span className="type-tag">Free</span>
            </div>
            <div className="type-card">
              <div className="type-icon">🖨️</div>
              <div className="type-title">Flyers you actually print</div>
              <div className="type-desc">
                A campus flyer with eight tear-off tabs, a half-sheet handout and a fold-up table
                tent, laid out at real paper size with a QR code that stays sharp at any printer
                resolution.
              </div>
              <span className="type-tag">Free</span>
            </div>
            <div className="type-card">
              <div className="type-icon">🔗</div>
              <div className="type-title">Links that tell you what worked</div>
              <div className="type-desc">
                One short link per place you post. Without it, every arrival reads as
                &ldquo;direct&rdquo; and the group post that filled the house looks identical to the
                flyer nobody scanned.
              </div>
              <span className="type-tag">Free</span>
            </div>
          </div>

          <a
            href="/features"
            className="btn-ghost"
            style={{ display: 'block', textAlign: 'center', maxWidth: '340px', margin: '24px auto 0' }}
          >
            Every feature, free versus plan &rarr;
          </a>
        </div>
      </div>

      {/* PRICING */}
      <div className="section">
        <div className="wrap">
          <div className="section-label">Pricing</div>
          <div className="section-h2">One price. Every feature.</div>
          <div className="section-sub">
            Listing is free — post up to {FREE_PROPERTY_LIMIT} properties, publish them live to
            students immediately, and promote them with the whole marketing kit at no cost. A
            plan is what unlocks the students who inquire, priced by
            how many properties you list and nothing else. No per-lead charges, no commission
            when a room fills, no setup fee. Cancel any time.
          </div>

          <div className="tier-row">
            {PLAN_ORDER.map(t => {
              const plan = PLANS[t]
              return (
                <div key={t} className={`tier-box${plan.highlight ? ' tier-box-featured' : ''}`}>
                  {plan.highlight && <div className="tier-box-flag">Most popular</div>}
                  <div className="tier-box-name">{plan.name}</div>
                  <div className="tier-box-price">{formatUsd(plan.priceCents)}<span>/mo</span></div>
                  <div className="tier-box-limit">
                    {formatPropertyLimit(plan.propertyLimit)}{' '}
                    {plan.propertyLimit === 1 ? 'property' : 'properties'}
                  </div>
                  <p className="tier-box-aud">{plan.audience}</p>
                </div>
              )
            })}
          </div>

          <div className="tier-included">
            <div className="tier-included-h">Every plan includes</div>
            <div className="tier-included-grid">
              {[
                'Unlimited listing views',
                'Unlimited leads — nothing to unlock',
                'Lead pre-screening & background checks',
                'Full landlord dashboard and CRM',
                'Digital leases & online rent collection',
                'Tours, maintenance & move-out tracking',
              ].map(f => (
                <div key={f} className="pricing-feat">
                  <div className="feat-check">✓</div>
                  <span>{f}</span>
                </div>
              ))}
            </div>
          </div>

          <a href="/list-your-place" className="btn-primary" style={{ display: 'block', textAlign: 'center', maxWidth: '320px', margin: '0 auto' }}>
            Write your listing →
          </a>
          <div style={{ marginTop: '12px', fontSize: '12px', color: 'var(--hh-text-muted)', textAlign: 'center' }}>
            {listingCount} propert{listingCount === 1 ? 'y' : 'ies'} already listed on HomeHive.
          </div>
        </div>
      </div>

      {/* BOTTOM CTA */}
      <div className="wrap">
        <div className="bottom-cta">
          <div className="bottom-cta-h2">Your next tenant is already<br /><em>searching on HomeHive.</em></div>
          <div className="bottom-cta-sub">It takes 5 minutes to list, and plans start at $19.99 a month. The students are ready. All that's missing is you.</div>
          <a href="/list-your-place" className="btn-gold">Get started →</a>
        </div>
      </div>
    </>
  )
}
