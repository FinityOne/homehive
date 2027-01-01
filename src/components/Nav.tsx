'use client'

import '@/styles/brand-tokens.css'
import { useState, useEffect } from 'react'
import { usePathname } from 'next/navigation'
import Link from 'next/link'
import { supabase, getCurrentUser } from '@/lib/supabase'
import { getShortlist, onShortlistChange } from '@/lib/shortlist'
import Icon, { type IconName } from './NavIcons'

function getInitials(email: string, fullName?: string): string {
  if (fullName) {
    const parts = fullName.trim().split(' ')
    if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
    return parts[0][0].toUpperCase()
  }
  return email[0].toUpperCase()
}

// The desktop bar shows every public *destination*, flat. The "More" dropdown
// this replaced hid half the site behind a caret and a row of 15px icons —
// decoration at that size, and a second click between a visitor and the page
// they came for. One row of words is the whole readable site, legible at a
// glance, with no state to open.
//
// What the bar holds is pages you READ. The two things you DO — say what you
// are looking for, or list a place — are flows, and they live in the Get
// started menu at the right (START_OPTIONS below). That split is why the row
// is shorter than it was: a link and a flow were competing for the same word.
//
// `/pricing` is on the bar because it is the question a landlord arrives
// holding. It was reachable only from the footer and two in-page buttons, so
// anyone who wanted to know what this costs had to go looking for it.
//
// Order is the two audiences in sequence: what a student does (browse,
// match), what anyone reads (how it works, guides), what a host needs
// (pricing, the pitch). The bar stays text-only — at 15px beside a word an
// icon is noise, and Airbnb, Zillow and Redfin all leave their top-level
// words bare. The phone drawer below keeps its icons, where a full-width row
// needs one.
// `short` is the same link in fewer words, swapped in by CSS on narrow
// desktop widths. The row fits a laptop only if the longest word gives way,
// and the alternative — dropping a link below some width — is the dropdown
// again, one media query at a time.
//
// Six words, down from eight. Two pairs were asking the same question twice:
//
//   * "Guides" and "Blog" were two doors onto one library. /blog IS the
//     library — "Journal" in its own title, "guides" in its own description —
//     and /student-guide is the longest guide in it. Two top-level words for
//     one body of reading made a visitor choose between them before knowing
//     what either held. One word now, pointing at the hub, with the long
//     guide pinned to the top of it. `also` keeps the link lit on the guide's
//     own page, which keeps its URL and its rankings.
//   * "Browse" and "Looking for a place" were one job at two levels of
//     effort: look at what is listed, or say what you want and be matched.
//     The second is a *flow* with a form at the end of it, not a destination
//     to read, so it moved to the Get started menu on the right, beside the
//     other flow — listing a place — where a visitor picks which of the two
//     things they came to do.
const NAV_LINKS: { href: string; label: string; short?: string; also?: string[] }[] = [
  { href: '/homes',         label: 'Browse'       },
  { href: '/roommates',     label: 'Roommates'    },
  { href: '/how-it-works',  label: 'How it works' },
  { href: '/blog',          label: 'Guides',      also: ['/student-guide'] },
  { href: '/pricing',       label: 'Pricing'      },
  { href: '/for-landlords', label: 'For hosts'    },
]

// ─── THE TWO FLOWS (top right) ───────────────────────────────────────────────
// The bar used to end in one CTA — "List your place" — which named half of
// what the site is for, and the half the smaller audience wants. A student
// arriving without a home in mind had no equivalent action; the nearest thing
// was a centre-rail link competing with seven other words.
//
// Both jobs now sit behind one control, because they are genuinely two
// different flows and a visitor knows which is theirs before they know
// anything else about the site. Two options, never three: this is the door,
// not a menu of the site.
const START_OPTIONS: { href: string; label: string; sub: string; icon: IconName }[] = [
  {
    href: '/looking',
    label: "I'm looking for a place",
    sub: 'Tell us what you need — we match you to homes near ASU',
    icon: 'compass',
  },
  {
    href: '/list-your-place',
    label: 'I have a place to rent out',
    sub: 'List it free and reach ASU students in minutes',
    icon: 'key',
  },
]

// ─── THE PHONE MENU ──────────────────────────────────────────────────────────
// One door on a phone: the hamburger at the right of the top bar. The bottom
// tab bar this replaced put five peer destinations under the thumb on a
// *marketing* site, where a visitor has exactly one job — find a place, or
// list one — and five tabs is five ways to not do it.
//
// Every row answers a question the arriving visitor is actually holding,
// written as the answer rather than as a section name: "Browse homes near ASU"
// over "Homes", "What renting here costs" over "Guides". The subtitle is the
// second half of the answer, so nobody has to open a page to find out whether
// it was the right row.
type MenuRow = { href: string; label: string; sub: string; icon: IconName; live?: boolean }

/** Someone looking for a place. */
const FIND_MENU: MenuRow[] = [
  { href: '/homes',         label: 'Browse homes near ASU',   sub: 'Filter by price, beds and distance to campus', icon: 'search',  live: true },
  { href: '/looking',       label: "Can't find it? Tell us",   sub: 'Say what you need and we match you to places',  icon: 'compass' },
  { href: '/saved',         label: 'Saved homes',              sub: 'Your shortlist, with the rent split worked out', icon: 'heart'   },
  { href: '/roommates',     label: 'Find a roommate',          sub: 'Split a place with someone you picked',         icon: 'users'   },
  { href: '/blog',          label: 'What renting here costs',  sub: 'Neighbourhoods, budgets, leases, subletting',   icon: 'book'    },
  { href: '/how-it-works',  label: 'How HomeHive works',       sub: 'Tour, sign and pay rent — free for students',   icon: 'checkCircle' },
]

/** Someone with a place to fill — a landlord, or a student subleasing. */
const LIST_MENU: MenuRow[] = [
  { href: '/list-your-place', label: 'List your place free',  sub: 'Live to ASU students in minutes, no card',      icon: 'key'     },
  { href: '/for-landlords',   label: 'Who will see it',       sub: 'How students find and reach your listing',      icon: 'megaphone' },
  { href: '/pricing',         label: 'Plans and pricing',     sub: 'Posting is free — a plan unlocks the leads',     icon: 'creditCard' },
]

// A link reads as current on its own page and on anything beneath it: the
// reading sections have article pages under them, and a post that lit up no
// link at all was how the bar looked identical on every page of the blog.
// `also` covers the pages a merged link answers for but does not point at —
// Guides points at /blog and is still the right lit word on /student-guide.
function isCurrent(pathname: string, href: string, also: string[] = []): boolean {
  return [href, ...also].some(h => pathname === h || pathname.startsWith(`${h}/`))
}

export default function Nav() {
  const [scrolled,     setScrolled]     = useState(false)
  const [mobileOpen,   setMobileOpen]   = useState(false)
  const [profileOpen,  setProfileOpen]  = useState(false)
  const [startOpen,    setStartOpen]    = useState(false)
  const [search,       setSearch]       = useState('')
  const [savedCount,   setSavedCount]   = useState(0)

  const pathname = usePathname() ?? '/'
  // The home page was deliberately stripped back to the listings themselves:
  // no search field, no filter chips, just the featured slider and the way
  // into a listing. The nav's own search field would put one straight back
  // on that page, so it is suppressed there and there only — every other
  // route keeps it, and /homes carries the real search either way.
  const hideNavSearch = pathname === '/'

  useEffect(() => {
    const sync = () => setSavedCount(getShortlist().length)
    sync()
    return onShortlistChange(sync)
  }, [])

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault()
    const q = search.trim()
    window.location.href = q ? `/homes?q=${encodeURIComponent(q)}` : '/homes'
  }
  const [user, setUser] = useState<{
    email: string; fullName: string; role: string; avatarUrl: string | null
  } | null>(null)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    document.body.style.overflow = mobileOpen ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [mobileOpen])

  // Back/forward with a sheet open would otherwise land on the new page with
  // the sheet still up. Every in-app link already closes its own overlay, so
  // this only has to cover history navigation — and as an event handler rather
  // than a pathname effect, it does not fire four setStates on every render
  // path a navigation touches.
  useEffect(() => {
    const closeAll = () => {
      setMobileOpen(false)
      setProfileOpen(false)
      setStartOpen(false)
    }
    window.addEventListener('popstate', closeAll)
    return () => window.removeEventListener('popstate', closeAll)
  }, [])

  // Escape closes the phone sheets too, not just the desktop menus.
  useEffect(() => {
    if (!mobileOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [mobileOpen])

  useEffect(() => {
    const load = async (id: string, email: string, fullName: string) => {
      const { data: p } = await supabase.from('profiles').select('role, avatar_url').eq('id', id).single()
      setUser({ email, fullName, role: p?.role || 'tenant', avatarUrl: p?.avatar_url || null })
    }
    getCurrentUser().then(user => {
      if (user) load(user.id, user.email || '', user.user_metadata?.full_name || '')
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, s) => {
      if (s?.user) load(s.user.id, s.user.email || '', s.user.user_metadata?.full_name || '')
      else setUser(null)
    })
    return () => subscription.unsubscribe()
  }, [])

  // A click anywhere else, or Escape, closes the two menus the bar has: the
  // account, and Get started. The links themselves are still flat — neither
  // of these holds a destination, they hold who you are and what you came to
  // do.
  useEffect(() => {
    if (!profileOpen && !startOpen) return
    const close = () => { setProfileOpen(false); setStartOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    document.addEventListener('click', close)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('click', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [profileOpen, startOpen])

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    setUser(null)
    setProfileOpen(false)
    setStartOpen(false)
    setMobileOpen(false)
    window.location.href = '/'
  }

  // The icon is a field now rather than a character glued to the front of the
  // label, so the badge can draw it at the badge's own size and colour. The
  // student badge also stops using honey as *text* — 1.6:1 on cream — and
  // takes the readable honey-700 instead.
  const roleMeta = (role: string): { bg: string; color: string; label: string; icon: IconName } =>
    role === 'admin'    ? { bg: '#f3f0ff', color: '#6d28d9', label: 'Admin', icon: 'shieldCheck' } :
    role === 'landlord' ? { bg: 'rgba(140,29,64,0.08)', color: 'var(--hh-hive-800)', label: 'Host', icon: 'key' } :
                          { bg: 'rgba(255,198,39,0.16)', color: 'var(--hh-honey-700)', label: 'Student', icon: 'graduationCap' }

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Geist:wght@300;400;500;600;700&display=swap');

        /* ─── SHELL ─────────────────────────────────────────────── */
        .nav {
          background: var(--hh-bg);
          border-bottom: 1px solid transparent;
          padding: 0 22px;
          height: 72px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          position: sticky;
          top: 0;
          z-index: 200;
          font-family: var(--hh-font-ui, 'Geist', sans-serif);
          transition: border-color 0.25s, box-shadow 0.25s;
          /* Eight words want the air the old four-and-a-caret bar spent on
             padding, so the spacing that used to be the laptop exception is
             now the rule at every desktop width. */
          gap: 18px;
        }
        .nav.scrolled {
          border-color: var(--hh-border);
          box-shadow: 0 1px 24px rgba(31,21,23,0.07);
        }

        /* ─── LOGO ───────────────────────────────────────────────── */
        .nav-logo {
          text-decoration: none;
          display: inline-flex;
          align-items: center;
          flex-shrink: 0;
          opacity: 1;
          transition: opacity 0.15s;
        }
        .nav-logo:hover { opacity: 0.75; }
        .nav-logo img { height: 29px; width: auto; display: block; }

        /* ─── CENTER LINKS ───────────────────────────────────────── */
        .nav-center {
          display: flex;
          align-items: center;
          gap: 2px;
          flex: 1;
          min-width: 0;
          padding: 0;
          /* Eight flat words is a wider row than four plus a caret was. The
             pills tighten first and the search pill goes second (below), so
             this only catches the narrowest desktop widths — and the row
             scrolls rather than pushing the CTA off the bar. No menu opens
             out of this box any more, so clipping it is safe. */
          overflow-x: auto;
          scrollbar-width: none;
        }
        .nav-center::-webkit-scrollbar { display: none; }
        .nav-link {
          font-size: 15px;
          font-weight: 450;
          color: var(--hh-text-2);
          text-decoration: none;
          padding: 9px 10px;
          border-radius: 9px;
          transition: color 0.15s, background 0.15s;
          white-space: nowrap;
          letter-spacing: -0.012em;
          display: flex;
          align-items: center;
          gap: 6px;
          line-height: 1;
          /* In a scrollable row a flex child shrinks before the row scrolls,
             which squashes the pill instead of overflowing it. */
          flex-shrink: 0;
        }
        .nav-link:hover { color: var(--hh-text); background: var(--hh-bg-alt); }
        .nl-narrow { display: none; }
        /* The bar had no current-page state at all, so every page looked like
           the same page. A filled pill in the maroon wash, not an underline:
           the hover is already a pill, and two different shapes for "could go
           here" and "am here" is one shape too many. */
        .nav-link.active {
          color: var(--hh-primary);
          font-weight: 600;
          background: var(--hh-hive-50);
        }
        .nav-saved-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 19px; height: 19px; padding: 0 6px; border-radius: 100px; background: var(--hh-primary); color: #fff; font-size: 11.5px; font-weight: 700; line-height: 1; }

        /* ─── SAVED (right rail, beside the avatar) ──────────────── */
        /* Saved sits with the account, not with the destinations: it is
           personal state, and it is where every listings app files it. */
        .nav-saved-btn {
          position: relative;
          display: inline-flex; align-items: center; gap: 7px;
          height: 40px; padding: 0 13px;
          border-radius: 100px;
          border: 1px solid var(--hh-border);
          background: #fff;
          color: var(--hh-text-2);
          font-size: 14.5px; font-weight: 500;
          font-family: var(--hh-font-ui, 'Geist', sans-serif);
          text-decoration: none; white-space: nowrap;
          letter-spacing: -0.01em;
          transition: border-color 0.15s, color 0.15s, background 0.15s;
        }
        .nav-saved-btn:hover { border-color: var(--hh-primary); color: var(--hh-primary); }
        .nav-saved-btn svg { flex-shrink: 0; }
        .nav-saved-btn.has-items { color: var(--hh-primary); border-color: rgba(140,29,64,0.28); }

        /* ─── NAVBAR SEARCH ──────────────────────────────────────── */
        .nav-search {
          display: flex;
          align-items: center;
          gap: 7px;
          background: var(--hh-bg-alt);
          border: 1px solid var(--hh-border);
          border-radius: 100px;
          padding: 6px 17px;
          height: 40px;
          width: 252px;
          max-width: 24vw;
          margin-right: 6px;
          flex-shrink: 0;
          transition: border-color 0.15s, box-shadow 0.15s, width 0.2s;
        }
        .nav-search:focus-within {
          border-color: var(--hh-primary);
          box-shadow: 0 0 0 3px rgba(140,29,64,0.08);
          background: #fff;
        }
        .nav-search svg { flex-shrink: 0; color: var(--hh-ink-300); }
        .nav-search input {
          border: none;
          background: none;
          outline: none;
          font-size: 14.5px;
          color: var(--hh-text);
          font-family: var(--hh-font-ui, 'Geist', sans-serif);
          width: 100%;
          letter-spacing: -0.01em;
        }
        .nav-search input::placeholder { color: var(--hh-text-placeholder, #8E7B79); }

        /* Live dot on Browse */
        .nav-live-dot {
          width: 5px;
          height: 5px;
          border-radius: 50%;
          background: #22c55e;
          flex-shrink: 0;
          animation: livePulse 2.4s ease-in-out infinite;
        }
        @keyframes livePulse {
          0%, 100% { box-shadow: 0 0 0 0 rgba(34,197,94,0.45); opacity: 1; }
          50%       { box-shadow: 0 0 0 4px rgba(34,197,94,0); opacity: 0.65; }
        }

        /* ─── RIGHT ──────────────────────────────────────────────── */
        .nav-right {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-shrink: 0;
        }


        /* Sign in */
        .nav-signin {
          font-size: 15px;
          font-weight: 450;
          color: var(--hh-text-2);
          text-decoration: none;
          padding: 9px 14px;
          border-radius: 9px;
          transition: color 0.15s, background 0.15s;
          white-space: nowrap;
          letter-spacing: -0.01em;
        }
        .nav-signin:hover { color: var(--hh-text); background: var(--hh-bg-alt); }

        /* Primary CTA — fully rounded pill */
        .nav-cta {
          background: var(--hh-ink-900);
          color: #fff;
          font-size: 14.5px;
          font-weight: 600;
          padding: 12px 18px;
          border-radius: 100px;
          border: none;
          cursor: pointer;
          font-family: var(--hh-font-ui, 'Geist', sans-serif);
          text-decoration: none;
          white-space: nowrap;
          letter-spacing: -0.01em;
          transition: background 0.2s, transform 0.15s, box-shadow 0.2s;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          line-height: 1;
        }
        .nav-cta:hover  {
          background: var(--hh-hive-800);
          transform: translateY(-1px);
          box-shadow: 0 6px 18px -8px rgba(74,15,34,0.55);
        }
        .nav-cta:active { transform: translateY(0); box-shadow: none; }
        .nav-cta.open { background: var(--hh-hive-800); }
        .nav-cta-caret {
          display: inline-flex;
          transition: transform 0.18s;
          opacity: 0.8;
          margin-right: -2px;
        }
        .nav-cta.open .nav-cta-caret { transform: rotate(180deg); }

        /* ─── GET STARTED MENU ───────────────────────────────────── */
        /* Two rows, each one a whole sentence about a different flow. The
           panel is wider than the button because the difference between the
           flows is the point — a bare "Looking / Listing" pair would make a
           student guess which of the two forms they are about to open. */
        .start-wrap { position: relative; }
        .start-menu {
          position: absolute;
          top: calc(100% + 10px);
          right: 0;
          width: 352px;
          background: #fff;
          border: 1px solid var(--hh-border);
          border-radius: 16px;
          box-shadow: 0 18px 48px -14px rgba(31,21,23,0.26), 0 2px 8px rgba(31,21,23,0.05);
          padding: 7px;
          z-index: 260;
          animation: startIn 0.16s ease-out;
        }
        @keyframes startIn {
          from { opacity: 0; transform: translateY(-6px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        .start-opt {
          display: flex;
          align-items: flex-start;
          gap: 12px;
          padding: 13px 13px;
          border-radius: 11px;
          text-decoration: none;
          transition: background 0.15s;
        }
        .start-opt:hover { background: var(--hh-bg-alt); }
        .start-opt + .start-opt { margin-top: 2px; }
        .start-opt-icon {
          flex-shrink: 0;
          width: 34px; height: 34px;
          border-radius: 10px;
          display: flex; align-items: center; justify-content: center;
          background: var(--hh-hive-50);
          color: var(--hh-primary);
        }
        .start-opt-text { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1; }
        .start-opt-label {
          font-size: 14.5px; font-weight: 600; color: var(--hh-text);
          letter-spacing: -0.012em; line-height: 1.25;
        }
        .start-opt-sub {
          font-size: 12.5px; color: var(--hh-text-muted);
          line-height: 1.45; letter-spacing: -0.004em;
        }
        .start-opt-chevron {
          flex-shrink: 0; color: var(--hh-ink-300);
          display: flex; align-items: center; align-self: center;
          transition: transform 0.15s, color 0.15s;
        }
        .start-opt:hover .start-opt-chevron { color: var(--hh-primary); transform: translateX(2px); }

        /* ─── PROFILE AVATAR ─────────────────────────────────────── */
        .profile-wrap { position: relative; }
        .profile-avatar {
          width: 38px;
          height: 38px;
          border-radius: 50%;
          background: var(--hh-hive-800);
          color: var(--hh-accent);
          font-size: 13px;
          font-weight: 600;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          border: 2px solid var(--hh-border);
          transition: border-color 0.15s, transform 0.15s;
          font-family: var(--hh-font-ui, 'Geist', sans-serif);
          letter-spacing: 0.4px;
          flex-shrink: 0;
          user-select: none;
        }
        .profile-avatar:hover { border-color: var(--hh-primary); transform: scale(1.06); }
        .profile-avatar.open  { border-color: var(--hh-primary); }

        /* ─── DROPDOWN ───────────────────────────────────────────── */
        .profile-dropdown {
          position: absolute;
          top: calc(100% + 10px);
          right: 0;
          background: #fff;
          border: 1px solid var(--hh-border);
          border-radius: 14px;
          box-shadow: 0 16px 48px rgba(31,21,23,0.12), 0 2px 8px rgba(31,21,23,0.06);
          min-width: 246px;
          overflow: hidden;
          animation: dropIn 0.15s ease;
          z-index: 300;
        }
        @keyframes dropIn {
          from { opacity: 0; transform: translateY(-8px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        .dropdown-header {
          padding: 14px 16px 13px;
          border-bottom: 1px solid var(--hh-bg-alt);
          background: var(--hh-bg);
        }
        .dropdown-name {
          font-size: 13px;
          font-weight: 600;
          color: var(--hh-text);
          margin-bottom: 2px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          letter-spacing: -0.01em;
        }
        .dropdown-email {
          font-size: 11px;
          color: var(--hh-text-muted);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          margin-bottom: 8px;
        }
        .dropdown-role-badge {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          font-size: 10px;
          font-weight: 600;
          letter-spacing: 0.4px;
          text-transform: uppercase;
          padding: 3px 9px;
          border-radius: 100px;
        }
        .dropdown-item {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 10px 16px;
          font-size: 13px;
          color: var(--hh-text-2);
          text-decoration: none;
          cursor: pointer;
          transition: background 0.12s;
          border: none;
          background: none;
          width: 100%;
          font-family: var(--hh-font-ui, 'Geist', sans-serif);
          text-align: left;
          letter-spacing: -0.01em;
        }
        .dropdown-item:hover { background: var(--hh-bg); color: var(--hh-text); }
        /* Sized for a 15px stroked icon rather than for whatever height the
           font gave the character this chip used to hold — which is why the
           old row of typographic stand-ins never sat on one baseline. The
           tint is a class, so icon colour and wash are set together. */
        .dropdown-item .di-icon {
          width: 28px;
          height: 28px;
          border-radius: 8px;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          background: var(--hh-bg-alt);
          color: var(--hh-ink-600);
          transition: background 0.12s, color 0.12s;
        }
        .dropdown-item:hover .di-icon { color: var(--hh-text); }
        .di-icon.tint-hive   { background: var(--hh-hive-50); color: var(--hh-hive-800); }
        .di-icon.tint-admin  { background: #f3f0ff; color: #6d28d9; }
        .di-icon.tint-danger { background: rgba(192,57,43,0.07); color: #c0392b; }
        .dropdown-item:hover .di-icon.tint-hive   { color: var(--hh-hive-800); }
        .dropdown-item:hover .di-icon.tint-admin  { color: #6d28d9; }
        .dropdown-item:hover .di-icon.tint-danger { color: #c0392b; }
        .dropdown-item.danger { color: #c0392b; }
        .dropdown-item.danger:hover { background: rgba(192,57,43,0.05); }
        .dropdown-divider { height: 1px; background: var(--hh-bg-alt); margin: 4px 0; }

        /* ─── MOBILE TOP-BAR SEARCH PILL ─────────────────────────── */
        .mob-searchpill {
          display: none;
          align-items: center;
          gap: 8px;
          flex: 1;
          min-width: 0;
          margin-left: 10px;
          height: 40px;
          padding: 0 14px;
          border-radius: 100px;
          background: var(--hh-bg-alt);
          border: 1px solid var(--hh-border);
          color: var(--hh-text-muted);
          font-size: 13.5px;
          font-family: var(--hh-font-ui, 'Geist', sans-serif);
          text-decoration: none;
          letter-spacing: -0.01em;
          -webkit-tap-highlight-color: transparent;
        }
        .mob-searchpill svg { flex-shrink: 0; color: var(--hh-ink-300); }
        .mob-searchpill span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .mob-searchpill:active { border-color: var(--hh-primary); }

        /* ─── HAMBURGER (phone, far right) ───────────────────────── */
        /* The only navigation control on a phone. Right-hand side because
           that is where a thumb on a 6" screen actually reaches, and because
           the drawer it opens slides in from the same edge. */
        .mob-burger {
          display: none;
          position: relative;
          width: 44px; height: 44px;
          margin-right: -8px;
          align-items: center; justify-content: center;
          background: none; border: none; padding: 0;
          cursor: pointer; flex-shrink: 0;
          color: var(--hh-text);
          -webkit-tap-highlight-color: transparent;
        }
        .mob-burger-bars { display: block; width: 20px; height: 14px; position: relative; }
        .mob-burger-bars span {
          position: absolute; left: 0; right: 0; height: 2px; border-radius: 2px;
          background: currentColor;
          transition: transform 0.22s cubic-bezier(0.22,1,0.36,1), opacity 0.14s;
        }
        .mob-burger-bars span:nth-child(1) { top: 0 }
        .mob-burger-bars span:nth-child(2) { top: 6px }
        .mob-burger-bars span:nth-child(3) { top: 12px }
        /* Open: the bars become the X, so the one control is also the way back
           out — a phone user never has to hunt for a second close button. */
        .mob-burger.is-open .mob-burger-bars span:nth-child(1) { transform: translateY(6px) rotate(45deg) }
        .mob-burger.is-open .mob-burger-bars span:nth-child(2) { opacity: 0 }
        .mob-burger.is-open .mob-burger-bars span:nth-child(3) { transform: translateY(-6px) rotate(-45deg) }
        /* Saved count, as a dot rather than a number: the count itself is one
           tap away and a numeral here would compete with the logo. */
        .mob-burger-dot {
          position: absolute; top: 7px; right: 6px;
          width: 7px; height: 7px; border-radius: 50%;
          background: var(--hh-primary);
          border: 1.5px solid var(--hh-bg);
        }

        /* ─── MOBILE DRAWER ──────────────────────────────────────── */
        .mob-drawer {
          position: fixed;
          top: 58px;
          left: 0;
          right: 0;
          bottom: 0;
          background: var(--hh-bg);
          z-index: 190;
          display: flex;
          flex-direction: column;
          transform: translateX(100%);
          /* Visibility is transitioned too so it flips only at the END of the
             close, letting the panel slide out instead of vanishing. */
          transition: transform 0.3s cubic-bezier(0.22, 1, 0.36, 1), visibility 0.3s;
          overflow-y: auto;
          font-family: var(--hh-font-ui, 'Geist', sans-serif);
        }
        /* Hidden as well as translated: a drawer parked off-screen is still in
           the tab order, so a phone user tabbing the page fell into ten hidden
           links. The transform still carries the motion. */
        .mob-drawer { visibility: hidden; }
        .mob-drawer.open { transform: translateX(0); visibility: visible; }
        /* On a tablet-width window a full-bleed sheet reads as a broken page
           rather than a menu, so it becomes a right-hand panel. */
        @media (min-width: 620px) and (max-width: 999px) {
          .mob-drawer {
            left: auto;
            width: 420px;
            border-left: 1px solid var(--hh-border);
            box-shadow: -18px 0 48px rgba(31,21,23,0.12);
          }
        }

        /* Drawer search — the one input on the phone nav */
        .mob-search {
          display: flex; align-items: center; gap: 9px;
          margin: 14px 16px 6px;
          padding: 0 15px; height: 48px;
          background: var(--hh-bg-alt);
          border: 1.5px solid var(--hh-border);
          border-radius: 100px;
          transition: border-color 0.15s, background 0.15s;
        }
        .mob-search:focus-within { border-color: var(--hh-primary); background: #fff; }
        .mob-search svg { flex-shrink: 0; color: var(--hh-ink-300); }
        .mob-search input {
          border: none; background: none; outline: none;
          /* 16px or iOS Safari zooms the page on focus */
          font-size: 16px;
          color: var(--hh-text);
          font-family: var(--hh-font-ui, 'Geist', sans-serif);
          width: 100%;
          letter-spacing: -0.01em;
        }
        .mob-search input::placeholder { color: var(--hh-text-placeholder, #8E7B79); }

        .mob-links { flex: 1; }
        .mob-link {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 15px 20px;
          font-size: 16px;
          font-weight: 400;
          color: var(--hh-text);
          text-decoration: none;
          border-bottom: 1px solid var(--hh-border-faint);
          transition: background 0.12s;
          letter-spacing: -0.01em;
        }
        .mob-link:hover { background: var(--hh-bg-alt); }
        .mob-link:active { background: var(--hh-bg-alt); }
        .mob-link-inner { display: flex; align-items: center; gap: 12px; }
        /* The row's answer, not a tagline: whether this is the right row is
           decided here rather than on the page it opens. */
        .mob-link-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
        .mob-link-title { font-size: 15.5px; font-weight: 500; letter-spacing: -0.01em; display: flex; align-items: center; gap: 7px; }
        .mob-link-sub { font-size: 12.5px; color: var(--hh-text-muted); line-height: 1.35; font-weight: 400; }
        /* A 28px chip keeps every label in the drawer starting at the same x,
           which the bare-glyph rows never did: each stand-in character had its
           own width, so "For hosts" and "Blog" began at two different places. */
        .mob-link-icon {
          width: 28px; height: 28px;
          border-radius: 8px;
          display: flex; align-items: center; justify-content: center;
          flex-shrink: 0;
          background: var(--hh-bg-alt);
          color: var(--hh-ink-600);
        }
        .mob-link-chevron { display: flex; color: var(--hh-ink-300); flex-shrink: 0; }

        .mob-link-label { color: var(--hh-text-muted); font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase; font-weight: 500; padding: 14px 20px 6px; }

        .mob-bottom {
          padding: 16px 20px calc(40px + env(safe-area-inset-bottom, 0px));
          border-top: 1px solid var(--hh-border);
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .mob-main-cta {
          background: var(--hh-ink-900);
          color: #fff;
          padding: 15px;
          border-radius: 100px;
          text-align: center;
          font-size: 15px;
          font-weight: 600;
          text-decoration: none;
          font-family: var(--hh-font-ui, 'Geist', sans-serif);
          letter-spacing: -0.01em;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
        }
        .mob-user-row {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 14px;
          background: var(--hh-bg-alt);
          border-radius: 10px;
          border: 1px solid var(--hh-border);
        }
        .mob-user-avatar {
          width: 36px;
          height: 36px;
          border-radius: 50%;
          background: var(--hh-hive-800);
          color: var(--hh-accent);
          font-size: 13px;
          font-weight: 600;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .mob-user-name { font-size: 13px; font-weight: 500; color: var(--hh-text); letter-spacing: -0.01em; }
        .mob-user-email { font-size: 11px; color: var(--hh-text-muted); }
        .mob-signout {
          background: none;
          border: 1px solid var(--hh-border);
          border-radius: 100px;
          padding: 12px;
          font-size: 14px;
          font-weight: 500;
          color: var(--hh-text-2);
          cursor: pointer;
          font-family: var(--hh-font-ui, 'Geist', sans-serif);
          width: 100%;
          transition: background 0.15s;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
        }
        .mob-signout:hover { background: var(--hh-bg-alt); }
        .mob-portal-link {
          display: flex;
          align-items: center;
          gap: 8px;
          text-align: left;
          font-size: 13px;
          color: var(--hh-text-muted);
          text-decoration: none;
          padding: 6px 4px;
          letter-spacing: -0.01em;
        }
        .mob-portal-link:hover { color: var(--hh-text); }
        /* Thumb-sized rows, not 25px text links */
        .mob-portal-link { min-height: 44px; align-items: center; }
        .mob-portal-link svg { color: var(--hh-ink-400); flex-shrink: 0; }
        .mob-portal-link:hover svg { color: var(--hh-text-2); }
        .mob-signin-link {
          font-size: 14px;
          color: var(--hh-text-muted);
          text-decoration: none;
          padding: 10px;
          letter-spacing: -0.01em;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
        }

        /* ─── RESPONSIVE ─────────────────────────────────────────── */
        /* The flat bar carries every public page, so it needs the width to
           show them. Below 1000px it cannot, and the honest answer is the one
           door rather than a row that scrolls under the Saved button: the
           drawer already holds all of these links, Pricing included, with a
           line of explanation each. The old cut was 860, back when the bar
           was four words and a caret. */
        @media (max-width: 999px) {
          .nav { padding: 0 16px; height: 58px; }
          .nav-center, .nav-right { display: none; }
          .mob-searchpill { display: flex; }
          .mob-burger { display: inline-flex; }
        }
        /* The phone bar now reaches tablet widths, where a search pill that
           stretches the whole bar stops reading as a field. */
        @media (min-width: 620px) and (max-width: 999px) {
          .mob-searchpill { max-width: 420px; margin-right: auto; }
        }
        /* The search pill is what the links are weighed against, and it
           loses: it costs a quarter of the bar to duplicate a field /homes
           already has, and the alternative is clipping a destination off the
           end of the row. So it shows only where the eight words are already
           comfortable, which is a wide monitor and nothing smaller. */
        @media (min-width: 1000px) and (max-width: 1599px) {
          .nav-search { display: none; }
        }
        /* Tablet-width desktop: the last of the air, taken from the pills
           rather than from the list of links. */
        @media (min-width: 1000px) and (max-width: 1280px) {
          .nav { padding: 0 15px; gap: 10px; }
          .nav-link { padding: 8px 6px; font-size: 14.5px; }
          .nav-saved-btn { padding: 0 10px; }
          .nav-cta { padding: 11px 14px; font-size: 14px; }
          .nl-wide { display: none; }
          .nl-narrow { display: inline; }
          /* The word is the hit target at this width; "Saved" is an icon the
             whole site already uses, and the heart keeps its count badge. */
          .nav-saved-btn .nsb-label { display: none; }
        }
        @media (min-width: 1000px) {
          .mob-drawer, .mob-searchpill, .mob-burger { display: none !important; }
        }
      `}</style>

      {/* ── DESKTOP NAV ─────────────────────────────────────────── */}
      <nav className={`nav${scrolled ? ' scrolled' : ''}`}>

        {/* Logo */}
        <a href="/" className="nav-logo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/hh-logo.png" alt="HomeHive" />
        </a>

        {/* Center links */}
        <div className="nav-center">
          {/* Minimal search — routes to the browse page */}
          {!hideNavSearch && (
          <form className="nav-search" onSubmit={submitSearch} role="search">
            <Icon name="search" size={16} strokeWidth={2.1} />
            <input
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search homes near ASU…"
              aria-label="Search homes"
            />
          </form>
          )}
          {NAV_LINKS.map(({ href, label, short, also }) => {
            const current = isCurrent(pathname, href, also)
            return (
              <a
                key={href}
                href={href}
                className={`nav-link${current ? ' active' : ''}`}
                aria-current={current ? 'page' : undefined}
              >
                <span className={short ? 'nl-wide' : undefined}>{label}</span>
                {short && <span className="nl-narrow">{short}</span>}
              </a>
            )
          })}

        </div>

        {/* Right */}
        <div className="nav-right">
          {/* Saved, immediately left of the account — the two things that are
              "mine". The season pill that used to sit here was not an action
              and competed with the one CTA; it still shows in the drawer. */}
          <a
            href="/saved"
            className={`nav-saved-btn${savedCount > 0 ? ' has-items' : ''}`}
            aria-label={savedCount > 0 ? `Saved homes (${savedCount})` : 'Saved homes'}
          >
            <Icon name="heart" size={16} strokeWidth={2} filled={savedCount > 0} />
            <span className="nsb-label">Saved</span>
            {savedCount > 0 && <span className="nav-saved-badge">{savedCount}</span>}
          </a>

          {/* Auth */}
          {user ? (
            <div className="profile-wrap" onClick={e => { e.stopPropagation(); setStartOpen(false); setProfileOpen(o => !o) }}>
              <div className={`profile-avatar${profileOpen ? ' open' : ''}`} style={{ overflow: 'hidden', padding: 0 }}>
                {user.avatarUrl
                  ? <img src={user.avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', borderRadius: '50%' }} />
                  : getInitials(user.email, user.fullName)
                }
              </div>

              {profileOpen && (
                <div className="profile-dropdown" onClick={e => e.stopPropagation()}>
                  <div className="dropdown-header">
                    <div className="dropdown-name">{user.fullName || user.email}</div>
                    <div className="dropdown-email">{user.email}</div>
                    {(() => {
                      const m = roleMeta(user.role)
                      return (
                        <span className="dropdown-role-badge" style={{ background: m.bg, color: m.color }}>
                          <Icon name={m.icon} size={11} strokeWidth={2.2} />
                          {m.label}
                        </span>
                      )
                    })()}
                  </div>

                  <a href="/dashboard" className="dropdown-item" target="_blank" rel="noopener noreferrer">
                    <span className="di-icon">
                      <Icon name="home" size={15} />
                    </span>
                    My Dashboard
                  </a>
                  {(user.role === 'landlord' || user.role === 'admin') && (
                    <a href="/landlord/dashboard" className="dropdown-item" target="_blank" rel="noopener noreferrer">
                      <span className="di-icon tint-hive">
                        <Icon name="key" size={15} />
                      </span>
                      Landlord portal
                    </a>
                  )}
                  {user.role === 'admin' && (
                    <a href="/admin" className="dropdown-item" target="_blank" rel="noopener noreferrer">
                      <span className="di-icon tint-admin">
                        <Icon name="shieldCheck" size={15} />
                      </span>
                      Admin Portal
                    </a>
                  )}

                  <div className="dropdown-divider" />

                  <a href="/saved" className="dropdown-item">
                    <span className="di-icon tint-hive">
                      <Icon name="heart" size={15} filled={savedCount > 0} />
                    </span>
                    Saved homes
                    {savedCount > 0 && (
                      <span className="nav-saved-badge" style={{ marginLeft: 'auto' }}>{savedCount}</span>
                    )}
                  </a>
                  <a href="/profile" className="dropdown-item">
                    <span className="di-icon">
                      <Icon name="user" size={15} />
                    </span>
                    My Profile
                  </a>
                  <button className="dropdown-item danger" onClick={handleSignOut}>
                    <span className="di-icon tint-danger">
                      <Icon name="logOut" size={15} />
                    </span>
                    Sign out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <a href="/login" className="nav-signin">Sign in</a>
          )}

          {/* Primary CTA — the door to both flows.
              Each option opens the form that performs the job rather than the
              pitch page about it; /for-landlords is still on the bar, and is
              linked from the listing form's first screen, for anyone who
              wants the pitch first. */}
          <div className="start-wrap" onClick={e => { e.stopPropagation(); setProfileOpen(false); setStartOpen(o => !o) }}>
            <button
              type="button"
              className={`nav-cta${startOpen ? ' open' : ''}`}
              aria-haspopup="menu"
              aria-expanded={startOpen}
            >
              Get started
              <span className="nav-cta-caret">
                <Icon name="chevronDown" size={15} strokeWidth={2.2} />
              </span>
            </button>

            {startOpen && (
              <div className="start-menu" role="menu" onClick={e => e.stopPropagation()}>
                {START_OPTIONS.map(({ href, label, sub, icon }) => (
                  <a key={href} href={href} role="menuitem" className="start-opt">
                    <span className="start-opt-icon">
                      <Icon name={icon} size={17} strokeWidth={1.9} />
                    </span>
                    <span className="start-opt-text">
                      <span className="start-opt-label">{label}</span>
                      <span className="start-opt-sub">{sub}</span>
                    </span>
                    <span className="start-opt-chevron">
                      <Icon name="chevronRight" size={16} strokeWidth={2} />
                    </span>
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Phone bar: logo, the search pill, and the one menu control.
            Search stays a labelled pill rather than a bare glyph — the
            placeholder is what tells a student the search is for homes near
            ASU — and everything else lives behind the hamburger. */}
        {!hideNavSearch && (
          <Link href="/homes" className="mob-searchpill" aria-label="Search homes near ASU">
            <Icon name="search" size={17} strokeWidth={2.1} />
            <span>Search homes near ASU</span>
          </Link>
        )}
        <button
          className={`mob-burger${mobileOpen ? ' is-open' : ''}`}
          onClick={() => setMobileOpen(o => !o)}
          aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={mobileOpen}
          aria-controls="mob-drawer"
        >
          <span className="mob-burger-bars" aria-hidden="true"><span /><span /><span /></span>
          {savedCount > 0 && !mobileOpen && <span className="mob-burger-dot" aria-hidden="true" />}
        </button>
      </nav>

      {/* ── MOBILE DRAWER ───────────────────────────────────────── */}
      <div id="mob-drawer" className={`mob-drawer${mobileOpen ? ' open' : ''}`}>

        {/* Search first. It is the job; everything below is navigation.
            There is no close button in here: the hamburger that opened the
            panel becomes the X, so the control never moves under the thumb. */}
        <form className="mob-search" onSubmit={submitSearch} role="search">
          <Icon name="search" size={18} strokeWidth={2.1} />
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search homes near ASU…"
            aria-label="Search homes"
          />
        </form>

        {/* The two jobs, each row answering a question rather than naming a
            section. Nothing else is in here — a marketing site has two
            audiences and every row belongs to one of them. */}
        <div className="mob-links">
          <div className="mob-link-label">Looking for a place</div>
          {FIND_MENU.map(({ href, label, sub, icon, live }) => (
            <a key={href} href={href} className="mob-link" onClick={() => setMobileOpen(false)}>
              <span className="mob-link-inner">
                <span className="mob-link-icon">
                  <Icon name={icon} size={17} />
                </span>
                <span className="mob-link-text">
                  <span className="mob-link-title">
                    {label}
                    {live && <span className="nav-live-dot" />}
                  </span>
                  <span className="mob-link-sub">{sub}</span>
                </span>
              </span>
              <span className="mob-link-chevron">
                <Icon name="chevronRight" size={17} strokeWidth={2} />
              </span>
            </a>
          ))}

          <div className="mob-link-label" style={{ marginTop: 8 }}>Have a place to rent out</div>
          {LIST_MENU.map(({ href, label, sub, icon }) => (
            <a key={href} href={href} className="mob-link" onClick={() => setMobileOpen(false)}>
              <span className="mob-link-inner">
                <span className="mob-link-icon">
                  <Icon name={icon} size={17} />
                </span>
                <span className="mob-link-text">
                  <span className="mob-link-title">{label}</span>
                  <span className="mob-link-sub">{sub}</span>
                </span>
              </span>
              <span className="mob-link-chevron">
                <Icon name="chevronRight" size={17} strokeWidth={2} />
              </span>
            </a>
          ))}
        </div>

        {/* Bottom actions */}
        <div className="mob-bottom">
          <a href="/list-your-place" className="mob-main-cta" onClick={() => setMobileOpen(false)}>
            List your place
            <Icon name="arrowRight" size={17} strokeWidth={2} />
          </a>
          {user ? (
            <>
              <div className="mob-user-row">
                <div className="mob-user-avatar" style={{ overflow: 'hidden', padding: 0 }}>
                  {user.avatarUrl
                    ? <img src={user.avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                    : getInitials(user.email, user.fullName)
                  }
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="mob-user-name">{user.fullName || user.email}</div>
                  <div className="mob-user-email">{user.email}</div>
                </div>
                {(() => {
                  const m = roleMeta(user.role)
                  return (
                    <span className="dropdown-role-badge" style={{ flexShrink: 0, background: m.bg, color: m.color }}>
                      <Icon name={m.icon} size={11} strokeWidth={2.2} />
                      {m.label}
                    </span>
                  )
                })()}
              </div>

              <a href="/saved" className="mob-portal-link" onClick={() => setMobileOpen(false)}>
                <Icon name="heart" size={16} filled={savedCount > 0} />
                Saved homes
                {savedCount > 0 && <span className="nav-saved-badge" style={{ marginLeft: 4 }}>{savedCount}</span>}
              </a>
              <a href="/dashboard" className="mob-portal-link" target="_blank" rel="noopener noreferrer" onClick={() => setMobileOpen(false)}>
                <Icon name="home" size={16} />
                My Dashboard
                <Icon name="arrowRight" size={15} style={{ marginLeft: 'auto' }} />
              </a>
              {(user.role === 'landlord' || user.role === 'admin') && (
                <a href="/landlord/dashboard" className="mob-portal-link" target="_blank" rel="noopener noreferrer" onClick={() => setMobileOpen(false)}>
                  <Icon name="key" size={16} />
                  Landlord portal
                  <Icon name="arrowRight" size={15} style={{ marginLeft: 'auto' }} />
                </a>
              )}
              {user.role === 'admin' && (
                <a href="/admin" className="mob-portal-link" target="_blank" rel="noopener noreferrer" onClick={() => setMobileOpen(false)}>
                  <Icon name="shieldCheck" size={16} />
                  Admin Portal
                  <Icon name="arrowRight" size={15} style={{ marginLeft: 'auto' }} />
                </a>
              )}
              <a href="/profile" className="mob-portal-link" onClick={() => setMobileOpen(false)}>
                <Icon name="user" size={16} />
                My Profile
                <Icon name="arrowRight" size={15} style={{ marginLeft: 'auto' }} />
              </a>
              <button className="mob-signout" onClick={handleSignOut}>
                <Icon name="logOut" size={16} />
                Sign out
              </button>
            </>
          ) : (
            <>
              <a href="/saved" className="mob-portal-link" onClick={() => setMobileOpen(false)}>
                <Icon name="heart" size={16} filled={savedCount > 0} />
                Saved homes
                {savedCount > 0 && <span className="nav-saved-badge" style={{ marginLeft: 4 }}>{savedCount}</span>}
              </a>
              <a href="/login" className="mob-signin-link" onClick={() => setMobileOpen(false)}>
                Already have an account? Sign in
                <Icon name="arrowRight" size={15} />
              </a>
            </>
          )}
        </div>
      </div>

    </>
  )
}
