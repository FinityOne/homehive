'use client'

import { useState, useEffect, useRef } from 'react'
import { supabase } from '@/lib/supabase'
import { loadCurrentProfile } from '@/lib/currentProfile'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useAnalytics } from '@/lib/analytics'
import Icon, { type IconName } from '@/components/NavIcons'
import { useLandlordPlan } from '@/lib/useLandlordPlan'
import { navItemLocked } from '@/lib/landlordAccess'
import ActivityBell from '@/components/activity/ActivityBell'
import { useLandlordActivity, prefetchActivity } from '@/lib/useLandlordActivity'
import { BADGE_CAP } from '@/lib/landlordActivity'
import NavPending from '@/components/loading/NavPending'

// ─── HELPERS ─────────────────────────────────────────────────────────────────
function getInitials(email: string, fullName?: string): string {
  if (fullName) {
    const parts = fullName.trim().split(' ')
    if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
    return parts[0][0].toUpperCase()
  }
  return email[0].toUpperCase()
}

// ─── TYPES ─────────────────────────────────────────────────────────────────────
type NavItem = {
  href: string
  label: string
  icon: IconName
  exact?: boolean
  /** Shown in the mobile bottom bar. Everything else lives behind the menu. */
  primary?: boolean
  /** Shorter label for the bottom bar, where space is tight. */
  short?: string
}
/** A labelled run of nav items. An unlabelled group renders with no heading. */
type NavGroup = { label?: string; items: NavItem[] }

/**
 * Nav is grouped by where the landlord is in the tenancy lifecycle, in the order
 * the work actually happens: fill the property → run the tenancy → close it out.
 * That's the same spine Buildium/AppFolio/DoorLoop use (leasing → residents →
 * accounting → settings), and it means a landlord looking for "who applied" or
 * "who still owes me" only has to scan one short group rather than 13 flat links.
 */
const NAV_GROUPS: Record<'tenant' | 'landlord' | 'admin', NavGroup[]> = {
  tenant: [
    {
      items: [
        { href: '/dashboard',       label: 'Overview',        icon: 'grid',       exact: true, primary: true },
        { href: '/dashboard/lease', label: 'My Lease & Rent', icon: 'home',       primary: true, short: 'Lease' },
        // Conversations with landlords about places they asked about. High in
        // the list because an unanswered reply is the one thing here that goes
        // stale — a listing is still there tomorrow, a landlord waiting on an
        // answer may not be.
        { href: '/dashboard/messages', label: 'Messages',      icon: 'mail',       primary: true },
        { href: '/homes',           label: 'Browse Homes',    icon: 'search',     primary: true, short: 'Browse' },
        { href: '/dashboard/roommates', label: 'Roommate match', icon: 'heart',   primary: true, short: 'Match' },
        { href: '/groups',          label: 'My Groups',       icon: 'users',      primary: true, short: 'Groups' },
        { href: '/dashboard/list',  label: 'List your place', icon: 'plusCircle', primary: true, short: 'List' },
      ],
    },
  ],
  landlord: [
    {
      items: [
        // Not `exact`: the overview's depth pages (traffic report, analytics,
        // portfolio) live under it, and the sidebar should keep saying where
        // the landlord is rather than going dark the moment they go deeper.
        { href: '/landlord/dashboard', label: 'Overview', icon: 'grid', primary: true },
        // The inbox sits at the top, where every product that has one puts it.
        // It is the page a landlord opens to find out whether anything needs
        // them, so it cannot be the thing they have to go looking for.
        { href: '/landlord/activity', label: 'Activity', icon: 'bell', primary: true },
      ],
    },
    {
      // Filling the property — ordered as the funnel runs.
      label: 'Leasing',
      items: [
        { href: '/landlord/listings',          label: 'Listings',         icon: 'building',    primary: true },
        // Promotion sits right after Listings, and before everything paid,
        // because it is the next thing to do once a listing is live and it is
        // free — a landlord on no plan should meet an open door here rather
        // than four locks in a row. `exact` so a deeper promote page keeps the
        // highlight on this one item rather than lighting up two.
        //
        // Share links used to sit here as a sibling. It is a child of this
        // page in every sense — Promote mints the links and links to the list
        // of them — and a nav entry for a page you reach by doing the thing
        // above it costs a slot and teaches nothing.
        { href: '/landlord/promote',           label: 'Promote',          icon: 'megaphone',   exact: true, primary: true },
        { href: '/landlord/performance',       label: 'Performance',      icon: 'eye',         primary: true },
        { href: '/landlord/leads',             label: 'Leads',            icon: 'target',      primary: true },
        // Next to Leads because it is the same demand arriving through a
        // different door — a student who messages about a listing has made an
        // inquiry, and the route writes the `leads` row to prove it. Primary:
        // somebody waiting on a reply is the most time-sensitive thing a
        // landlord has, so it belongs in the mobile bar.
        { href: '/landlord/messages',          label: 'Messages',         icon: 'mail',        primary: true },
        { href: '/landlord/comments',          label: 'Comments',         icon: 'message' },
        { href: '/landlord/calendar',          label: 'Tours & Calendar', icon: 'calendar',    short: 'Tours' },
        { href: '/landlord/roommates',         label: 'Roommates',        icon: 'users' },
        { href: '/landlord/background-checks', label: 'Screening',        icon: 'shieldCheck' },
      ],
    },
    {
      // The people, and the money they owe. Leases is the hub — each one owns
      // its own tenants, rent ledger and documents.
      //
      // Maintenance, Move-out and the turn board used to live here too, which
      // was the group's real problem: four of its seven items were about a
      // resident and three were about a building with nobody in it. A landlord
      // looking for "who still owes me" was scanning past make-ready work to
      // find it. The building now has its own group below.
      label: 'Residents',
      items: [
        { href: '/landlord/leases',     label: 'Leases',     icon: 'fileText',   primary: true },
        { href: '/landlord/renewals',   label: 'Renewals',   icon: 'refresh',    primary: true },
        // Next to Renewals because the two are the same kind of event seen from
        // opposite ends: one tenant staying on, one needing out early. A
        // landlord dealing with either is changing who is on a signed lease.
        { href: '/landlord/takeovers',  label: 'Sublets',    icon: 'swap' },
        { href: '/landlord/tenants',    label: 'Tenants',    icon: 'userCheck' },
        { href: '/landlord/financials', label: 'Financials', icon: 'creditCard', primary: true },
        // Was also 'bell', which Activity owns — two items with one glyph in a
        // sidebar that collapses to icons only is two items a landlord cannot
        // tell apart. Reminders sends things, so it carries the send glyph; the
        // bell stays with the inbox that wears the unread badge.
        { href: '/landlord/reminders',  label: 'Reminders',  icon: 'send' },
      ],
    },
    {
      // The asset itself, between and around tenancies. None of these are about
      // a resident: they are about a building that has to be licensed, kept up,
      // emptied and handed over.
      label: 'Property',
      items: [
        { href: '/landlord/maintenance', label: 'Maintenance', icon: 'wrench' },
        // Sits between Maintenance and Move-out because that is literally where
        // a turn sits: it is the window a move-out opens and the make-ready work
        // that has to fit inside it.
        { href: '/landlord/turns',       label: 'Turn Board',  icon: 'key', short: 'Turns' },
        { href: '/landlord/inspections', label: 'Move-out',    icon: 'clipboardCheck' },
        { href: '/landlord/compliance',  label: 'Compliance',  icon: 'shield' },
      ],
    },
    {
      label: 'Account',
      items: [
        { href: '/landlord/automations',    label: 'Automations',    icon: 'zap' },
        { href: '/landlord/customizations', label: 'Customizations', icon: 'sparkles' },
        { href: '/landlord/billing',        label: 'Plan & Billing', icon: 'receipt' },
      ],
    },
  ],
  admin: [
    {
      items: [
        { href: '/admin', label: 'Overview', icon: 'grid', exact: true, primary: true },
      ],
    },
    // Grouped on the same principle as the landlord nav above: the groups
    // follow the work, not the database. Who is on the platform → what they
    // list → what it earns → how we grow it. "Operations" previously held
    // properties, leads, payments and role requests in one undifferentiated
    // run, so the money hub — the page an admin opens daily — was the third
    // item in a four-item miscellany.
    {
      label: 'People',
      items: [
        { href: '/admin/users/tenants',   label: 'Tenants',          icon: 'user',   primary: true },
        { href: '/admin/users/landlords', label: 'Landlords',        icon: 'home',   primary: true },
        { href: '/admin/users/admins',    label: 'Admin Team',       icon: 'shield' },
        // There was a fourth item here, "Upgrade Requests". Landlord access is
        // self-serve and approves itself, so there was nothing behind it to
        // decide; who holds the role is already answered by Landlords above.
      ],
    },
    {
      label: 'Portfolio',
      items: [
        { href: '/admin/properties', label: 'Properties', icon: 'building', primary: true, short: 'Props' },
        { href: '/admin/leads',      label: 'Leads',      icon: 'target' },
        // Demand, not supply: the only list on the platform that says what
        // students are asking for and we do not have. It sits under Portfolio
        // because it is read against the inventory on the two links above it —
        // a request with no match is a gap in Properties, and that is the
        // comparison an admin is making when they open it.
        { href: '/admin/housing-requests', label: 'Housing Requests', icon: 'search', short: 'Wanted' },
      ],
    },
    {
      label: 'Money',
      items: [
        { href: '/admin/payments', label: 'Payments & Revenue', icon: 'creditCard', primary: true, short: 'Money' },
      ],
    },
    {
      label: 'Growth',
      items: [
        { href: '/admin/marketing', label: 'Marketing', icon: 'megaphone' },
        // The one queue in Growth with somebody's money behind it: a landlord
        // has paid $4.99 and two thirds of what they bought is waiting for an
        // admin to read it. First in the group, and the only item here with a
        // clock on it.
        { href: '/admin/featured',  label: 'Featured Boost', icon: 'star', short: 'Boost' },
        // The supply side of Marketing: the image and caption that go into ASU
        // Facebook groups. It sits next to the dashboard that measures them,
        // because the links it writes are what that dashboard counts.
        { href: '/admin/promo',     label: 'Social Promo', icon: 'image', short: 'Promo' },
        // Promo posts the inventory; this posts the product. It sits directly
        // under Promo because the two are chosen between rather than used
        // together — an admin with a post to make opens one or the other.
        { href: '/admin/content',   label: 'Content Studio', icon: 'megaphone', short: 'Content' },
        // The rest of the doing, in the order it happens: mint a tracked
        // destination, print the thing that carries it, then get the landlords
        // distributing their own listings. All three feed the same dashboard
        // above, which is why they are here rather than in a group of their own.
        { href: '/admin/growth/links',     label: 'Links & QR',      icon: 'link',    short: 'Links' },
        { href: '/admin/growth/materials', label: 'Print Materials', icon: 'printer', short: 'Print' },
        { href: '/admin/growth/landlords', label: 'Landlord Reach',  icon: 'send',    short: 'Reach' },
        { href: '/admin/visitors',  label: 'Visitors',  icon: 'eye' },
      ],
    },
  ],
}

// ─── THEMES ───────────────────────────────────────────────────────────────────
const THEMES = {
  /**
   * The member portal chrome.
   *
   * These are the same values as the tokens in `src/lib/tenantTheme.ts`, which
   * is the stylesheet every tenant *page* now runs on. They were close but not
   * equal — the workspace behind the content was a cool grey `#f5f4f0` against
   * the pages' cream, the hairlines were a different warmth from the cards
   * sitting on them, and the ink was a neutral `#1a1a1a` where the pages use
   * the logo's warm `#1F1517`. Small gaps, but they are the ones that make a
   * sidebar look stuck onto a page rather than part of it, so the shell and
   * the content now read from one palette.
   */
  tenant: {
    '--sb-bg':            '#ffffff',
    '--sb-border':        '#E3D9D5',
    '--tb-bg':            '#ffffff',
    '--tb-border':        '#E3D9D5',
    '--logo-color':       '#1F1517',
    '--logo-em':          '#FFC627',
    '--nav-color':        '#6E5B59',
    '--nav-hover-bg':     '#FBF8F5',
    '--nav-hover-color':  '#1F1517',
    '--nav-active-bg':    '#FBEEF2',
    '--nav-active-color': '#8C1D40',
    '--avatar-bg':        '#8C1D40',
    '--avatar-color':     '#FFC627',
    '--user-text':        '#1F1517',
    '--user-sub':         '#8E7B79',
    '--divider':          '#E3D9D5',
    '--so-color':         '#8E7B79',
    '--so-hover-bg':      '#FBEEF2',
    '--so-hover-color':   '#8C1D40',
    '--ham-color':        '#6E5B59',
    // The page field, from the logo's cream. Every tenant card is white and
    // sits on this, so it has to be the cream the pages assume.
    '--main-bg':          '#FFF7F2',
    '--psw-hover-bg':     'rgba(74,15,34,0.04)',
    '--dd-bg':            '#ffffff',
    '--dd-shadow':        '0 4px 20px rgba(74,15,34,0.12)',
  },
  /**
   * The landlord portal: a light admin shell with a green accent.
   *
   * It was a dark navy sidebar. The portal is a tool somebody works in for an
   * hour at a time next to a spreadsheet and a bank tab, and a dark rail beside
   * a white workspace fights that — it reads as a marketing chrome wrapped
   * around an application rather than part of one. Light throughout lets the
   * content carry the contrast, which is what a working surface wants.
   *
   * Two colours do the work, and they do different jobs:
   *   • **Dark** marks where you *are*. The active row is a near-black pill,
   *     which is unmistakable at a glance and never competes with the data.
   *   • **Green** marks what you can *do* — the brand mark, primary buttons,
   *     the upgrade card. It is the one saturated colour in the chrome.
   */
  landlord: {
    '--sb-bg':            '#ffffff',
    '--sb-border':        '#e8ebe9',
    '--tb-bg':            '#ffffff',
    '--tb-border':        '#e8ebe9',
    '--logo-color':       '#14181b',
    '--logo-em':          '#0f7a43',
    '--nav-color':        '#5c6360',
    '--nav-hover-bg':     '#f3f5f4',
    '--nav-hover-color':  '#14181b',
    // The active row is a dark pill, so "you are here" is unmissable without
    // spending the accent colour on it — the accent is reserved for actions.
    '--nav-active-bg':    '#15191c',
    '--nav-active-color': '#ffffff',
    '--avatar-bg':        '#e3f2e9',
    '--avatar-color':     '#0f7a43',
    '--user-text':        '#14181b',
    '--user-sub':         '#8a918e',
    '--divider':          '#eceeed',
    '--so-color':         '#8a918e',
    '--so-hover-bg':      '#fdeceb',
    '--so-hover-color':   '#d13b30',
    '--ham-color':        '#5c6360',
    '--main-bg':          '#f6f8f7',
    '--psw-hover-bg':     '#f3f5f4',
    '--dd-bg':            '#ffffff',
    '--dd-shadow':        '0 8px 30px rgba(20,24,27,0.12)',
    // The brand accent, used by the shell for anything pressable.
    '--brand':            '#0f7a43',
    '--brand-ink':        '#0b6336',
    '--brand-soft':       '#e8f4ed',
  },
  /**
   * The admin portal: the landlord shell, in teal.
   *
   * It was a dark zinc rail with a violet accent, and it made the back office
   * look like a different product from the thing it administers — an admin who
   * moves between the two all day was re-learning the chrome on every switch.
   * The structure here is deliberately identical to `landlord` above (light
   * rail, near-black active pill, one saturated accent reserved for actions),
   * because it *is* the same application.
   *
   * Only the accent differs: teal rather than green. Enough to answer "which
   * portal am I in" at a glance — together with the ADMIN badge beside the
   * logo — without turning admin into its own visual language. Teal is also
   * what the money area already uses for structure, and the admin portal is
   * mostly money.
   */
  admin: {
    '--sb-bg':            '#ffffff',
    '--sb-border':        '#e7ebec',
    '--tb-bg':            '#ffffff',
    '--tb-border':        '#e7ebec',
    '--logo-color':       '#14181b',
    '--logo-em':          '#146b7d',
    '--nav-color':        '#5c6360',
    '--nav-hover-bg':     '#f2f5f6',
    '--nav-hover-color':  '#14181b',
    // Same dark pill as the landlord portal: position is marked by weight, not
    // by colour, so the accent is free to mean "pressable".
    '--nav-active-bg':    '#15191c',
    '--nav-active-color': '#ffffff',
    '--avatar-bg':        '#def0f3',
    '--avatar-color':     '#146b7d',
    '--user-text':        '#14181b',
    '--user-sub':         '#8a918e',
    '--divider':          '#eceeef',
    '--so-color':         '#8a918e',
    '--so-hover-bg':      '#fdeceb',
    '--so-hover-color':   '#d13b30',
    '--ham-color':        '#5c6360',
    '--main-bg':          '#f5f8f8',
    '--psw-hover-bg':     '#f2f5f6',
    '--dd-bg':            '#ffffff',
    '--dd-shadow':        '0 8px 30px rgba(20,24,27,0.12)',
    '--brand':            '#146b7d',
    '--brand-ink':        '#0f5663',
    '--brand-soft':       '#e4f1f4',
  },
}

const PSW_DOT   = { tenant: '#FFC627', landlord: '#10b981', admin: '#146b7d' }
// The switcher's visible names. The `tenant` KEY is internal — it is the
// NAV_GROUPS/THEMES key and the role string in `profiles.role` — but what a
// person reads is "Member": this portal is a student's account on HomeHive,
// and most of the people in it are not anybody's tenant yet. They are looking
// for a place, matching with roommates, or listing a sublet.
const PSW_LABEL = { tenant: 'Member', landlord: 'Landlord', admin: 'Admin' }

// ─── COMPONENT ────────────────────────────────────────────────────────────────
export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router   = useRouter()
  const ph       = useAnalytics()

  const [user, setUser] = useState<{
    email: string; fullName: string; role: string; avatarUrl: string | null
  } | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  /** Desktop: sidebar collapsed to an icon-only rail. Persisted per browser. */
  const [railed, setRailed] = useState(false)
  /** Collapsed nav groups, keyed as `${portal}:${groupLabel}`. Persisted too. */
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({})
  const [profileOpen, setProfileOpen] = useState(false)
  const [overduePaymentsCount, setOverduePaymentsCount] = useState(0)
  const [newUserCounts, setNewUserCounts] = useState<Record<string, number>>({ tenant: 0, landlord: 0, admin: 0 })
  const profileRef = useRef<HTMLDivElement>(null)

  // ── Restore sidebar shape (rail + collapsed groups) ──
  useEffect(() => {
    try {
      setRailed(localStorage.getItem('hh.nav.railed') === '1')
      const raw = localStorage.getItem('hh.nav.collapsedGroups')
      if (raw) setCollapsedGroups(JSON.parse(raw) as Record<string, boolean>)
    } catch { /* private mode / storage disabled — defaults are fine */ }
  }, [])

  const toggleRail = () => {
    setRailed(r => {
      const next = !r
      try { localStorage.setItem('hh.nav.railed', next ? '1' : '0') } catch {}
      return next
    })
  }

  const toggleGroup = (key: string) => {
    setCollapsedGroups(prev => {
      const next = { ...prev, [key]: !prev[key] }
      try { localStorage.setItem('hh.nav.collapsedGroups', JSON.stringify(next)) } catch {}
      return next
    })
  }

  // ── Auth ──
  useEffect(() => {
    // The role lookup is shared with the landlord portal gate and cached for
    // the life of the document. Both used to ask for the same `profiles` row
    // at the same moment on every landlord page view, and the gate blocks the
    // page's own queries until it has an answer — so the duplicate was not
    // just a wasted request, it was time on the critical path.
    const loadUser = async () => {
      const profile = await loadCurrentProfile()
      if (!profile) { router.push('/login'); return }
      const { userId, email, fullName, role, avatarUrl } = profile
      setUser({ email, fullName, role, avatarUrl })
      ph?.identify(userId, { email, name: fullName, role })

      // There used to be a second request here, counting pending landlord
      // upgrade requests for a badge. Nothing can be pending any more.
      if (role === 'admin') {
        fetch('/api/admin/users/new-counts')
          .then(r => r.json())
          .then((data: Record<string, number>) => setNewUserCounts(data))
          .catch(() => {})
      }
      // Fetch overdue payment count for landlord badge
      if (role === 'landlord' || role === 'admin') {
        fetch('/api/payments/overdue-count')
          .then(r => r.json())
          .then((data: { count: number }) => setOverduePaymentsCount(data.count))
          .catch(() => {})
      }
      // The activity feed is shared with the bell and the sidebar badge, and
      // cached at module scope — so this is one request for all three, started
      // as soon as we know who is looking.
      if (role === 'landlord' || role === 'admin') prefetchActivity()
    }
    loadUser()
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => {
      if (session?.user) loadUser()
      else { setUser(null); router.push('/login') }
    })
    return () => subscription.unsubscribe()
  }, [router])

  // Close profile dropdown on outside click
  useEffect(() => {
    if (!profileOpen) return
    const handler = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [profileOpen])

  useEffect(() => { setSidebarOpen(false); setProfileOpen(false) }, [pathname])
  useEffect(() => {
    document.body.style.overflow = sidebarOpen ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [sidebarOpen])

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    ph?.reset()
    setUser(null)
    window.location.href = '/'
  }

  // ── Portal / nav ──
  const currentPortal: 'tenant' | 'landlord' | 'admin' =
    pathname.startsWith('/landlord') ? 'landlord' :
    pathname.startsWith('/admin')    ? 'admin'    : 'tenant'

  const role = user?.role || 'tenant'
  const canSeePortals = {
    tenant:   true,
    landlord: role === 'landlord' || role === 'admin',
    admin:    role === 'admin',
  }
  const navGroups    = NAV_GROUPS[currentPortal]
  // The bottom bar only fits a handful of tabs; the rest stay in the menu.
  const mobileTabs   = navGroups.flatMap(g => g.items).filter(i => i.primary).slice(0, 5)
  const theme        = THEMES[currentPortal]
  const otherPortals = (['tenant', 'landlord', 'admin'] as const)
    .filter(p => p !== currentPortal && canSeePortals[p])
  const PORTAL_HREF  = { tenant: '/dashboard', landlord: '/landlord/dashboard', admin: '/admin' }

  // Which nav items need a plan. A landlord on the free tier keeps the whole
  // menu — hiding paid sections would leave them thinking the product is a
  // listing form, when the sections they cannot open yet are the reason to pay.
  // The lock is the honest version: visible, labelled, and one click from the
  // screen that explains it.
  const plan = useLandlordPlan(role === 'landlord' && currentPortal === 'landlord')
  // The same shared feed the bell reads, so the sidebar badge and the bell can
  // never show two different numbers — and marking read in one clears both.
  const { unreadCount: activityUnread } = useLandlordActivity(currentPortal === 'landlord')
  const onFreeTier = plan?.hasAccess === false
  const isLocked = (href: string) => onFreeTier && navItemLocked(href)

  const isActive = (item: NavItem) =>
    pathname === item.href ||
    (!item.exact && item.href !== '/' && pathname.startsWith(item.href + '/'))

  // Count badges, keyed by the nav item they belong to.
  const badgeFor = (href: string): {
    count: number; color: string; prefix?: string; suffix?: string
  } | null => {
    // One badge colour per audience, all from the portal's own palette — these
    // were a violet and a navy left over from the dark admin shell, which on a
    // white rail read as three unrelated products' badges in one list.
    if (href === '/admin/users/tenants' && newUserCounts['tenant'] > 0)
      return { count: newUserCounts['tenant'], color: '#146b7d', prefix: '+' }
    if (href === '/admin/users/landlords' && newUserCounts['landlord'] > 0)
      return { count: newUserCounts['landlord'], color: '#0f7a43', prefix: '+' }
    if (href === '/admin/users/admins' && newUserCounts['admin'] > 0)
      return { count: newUserCounts['admin'], color: '#15191c', prefix: '+' }
    if (href === '/landlord/financials' && overduePaymentsCount > 0)
      return { count: overduePaymentsCount, color: '#ef4444' }
    // Capped by `badgeLabel`'s rule rather than this function's, because the
    // bell shows the same number and the two must read identically.
    if (href === '/landlord/activity' && activityUnread > 0)
      return { count: Math.min(activityUnread, BADGE_CAP), color: '#ef4444',
               suffix: activityUnread > BADGE_CAP ? '+' : undefined }
    return null
  }

  const avatarEl = user ? (
    user.avatarUrl
      ? <img src={user.avatarUrl} alt="" style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover', display: 'block' }} />
      : getInitials(user.email, user.fullName)
  ) : null

  const portalLabel = { tenant: 'Member', landlord: 'Landlord', admin: 'Admin' }

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:ital,wght@1,600&family=DM+Sans:wght@300;400;500;600&display=swap');
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

        /* ── OUTER SHELL ── */
        .app-outer {
          display: flex; flex-direction: column; min-height: 100vh;
        }

        /* ══════════════════════════════════════════
           TOP BAR
        ══════════════════════════════════════════ */
        .app-topbar {
          height: 56px; flex-shrink: 0;
          background: var(--tb-bg);
          border-bottom: 1px solid var(--tb-border);
          display: flex; align-items: center;
          padding: 0 20px;
          position: sticky; top: 0; z-index: 200;
        }

        /* Logo */
        .tb-logo {
          text-decoration: none; flex-shrink: 0; display: inline-flex; align-items: center;
        }
        .tb-logo img { height: 26px; width: auto; display: block; }

        /* Portal badge next to logo */
        /* Tinted with the brand where one is defined, rather than with the
           active-row colour — on a light shell that is now near-black, and a
           black chip beside the logo reads as a warning rather than a label. */
        .tb-portal-badge {
          margin-left: 10px; flex-shrink: 0;
          font-size: 10px; font-weight: 700; letter-spacing: 0.5px; text-transform: uppercase;
          padding: 3px 9px; border-radius: 5px;
          background: var(--brand-soft, var(--nav-active-bg));
          color: var(--brand, var(--nav-active-color));
        }

        /* Vertical divider */
        .tb-divider {
          width: 1px; height: 20px; background: var(--tb-border);
          margin: 0 16px; flex-shrink: 0;
        }

        /* Spacer pushes profile to the right */
        .tb-spacer { flex: 1; }

        /* Mobile hamburger — hidden on desktop */
        .tb-hamburger {
          display: none;
          background: none; border: none; cursor: pointer; padding: 6px;
          flex-direction: column; gap: 5px; align-items: center;
          width: 36px; height: 36px; justify-content: center; margin-right: 4px;
        }
        .tb-hamburger span {
          display: block; width: 18px; height: 2px;
          background: var(--ham-color); border-radius: 2px;
          transition: all 0.25s; transform-origin: center;
        }
        .tb-hamburger.open span:nth-child(1) { transform: translateY(7px) rotate(45deg); }
        .tb-hamburger.open span:nth-child(2) { opacity: 0; transform: scaleX(0); }
        .tb-hamburger.open span:nth-child(3) { transform: translateY(-7px) rotate(-45deg); }

        /* Desktop sidebar collapse toggle — hidden on mobile, where the
           hamburger already owns this job. */
        .tb-rail-btn {
          display: flex; align-items: center; justify-content: center;
          width: 32px; height: 32px; border-radius: 8px; margin-right: 10px;
          background: none; border: none; cursor: pointer;
          color: var(--ham-color); flex-shrink: 0;
          transition: background 0.15s, color 0.15s;
        }
        .tb-rail-btn:hover { background: var(--nav-hover-bg); color: var(--nav-hover-color); }

        /* ── PROFILE AREA (top-right) ── */
        .tb-profile { position: relative; flex-shrink: 0; }

        .tb-profile-btn {
          display: flex; align-items: center; gap: 8px;
          background: none; border: none; cursor: pointer; padding: 5px 8px;
          border-radius: 8px; transition: background 0.15s;
        }
        .tb-profile-btn:hover { background: var(--nav-hover-bg); }

        .tb-avatar {
          width: 30px; height: 30px; border-radius: 50%; flex-shrink: 0;
          background: var(--avatar-bg); color: var(--avatar-color);
          font-size: 11px; font-weight: 700; font-family: 'DM Sans', sans-serif;
          display: flex; align-items: center; justify-content: center; overflow: hidden;
        }
        .tb-user-name {
          font-size: 13px; font-weight: 500; color: var(--user-text);
          font-family: 'DM Sans', sans-serif; white-space: nowrap;
          max-width: 140px; overflow: hidden; text-overflow: ellipsis;
        }
        .tb-chevron {
          color: var(--user-sub); transition: transform 0.2s; flex-shrink: 0;
          display: flex; align-items: center;
        }
        .tb-chevron.open { transform: rotate(180deg); }

        /* Dropdown */
        .tb-dropdown {
          position: absolute; top: calc(100% + 8px); right: 0;
          min-width: 200px;
          background: var(--dd-bg); border: 1px solid var(--tb-border);
          border-radius: 10px; overflow: hidden;
          box-shadow: var(--dd-shadow); z-index: 300;
        }
        .tb-dd-header {
          padding: 12px 14px 10px;
          border-bottom: 1px solid var(--divider);
        }
        .tb-dd-name  { font-size: 13px; font-weight: 600; color: var(--user-text); font-family: 'DM Sans', sans-serif; }
        .tb-dd-email { font-size: 11px; color: var(--user-sub); font-family: 'DM Sans', sans-serif; margin-top: 1px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

        .tb-dd-item {
          display: flex; align-items: center; gap: 9px; padding: 10px 14px;
          font-size: 13px; font-family: 'DM Sans', sans-serif;
          color: var(--nav-color); text-decoration: none; width: 100%;
          background: none; border: none; cursor: pointer; text-align: left;
          transition: background 0.15s, color 0.15s;
        }
        .tb-dd-item:hover { background: var(--nav-hover-bg); color: var(--nav-hover-color); }
        .tb-dd-icon { display: flex; align-items: center; justify-content: center; width: 16px; flex-shrink: 0; }
        .tb-dd-divider { height: 1px; background: var(--divider); }
        .tb-dd-signout { color: var(--so-color); }
        .tb-dd-signout:hover { background: var(--so-hover-bg); color: var(--so-hover-color); }

        /* ══════════════════════════════════════════
           BODY: SIDEBAR + MAIN
        ══════════════════════════════════════════ */
        .app-body {
          display: flex; flex: 1; min-height: 0;
        }

        /* ── SIDEBAR ── */
        .app-sidebar {
          /* Widened from 232px. The rows below carry a 20px icon and 14.5px
             label — comfortable to hit and to read at arm's length — and at
             the old width the longer labels ("Tours & Calendar") clipped. */
          width: 268px; flex-shrink: 0;
          background: var(--sb-bg); border-right: 1px solid var(--sb-border);
          display: flex; flex-direction: column;
          position: sticky; top: 56px; height: calc(100vh - 56px); overflow-y: auto;
          overflow-x: hidden;
          transition: width 0.18s ease;
        }
        /* Icon-only rail. Width is the only thing that animates; labels are
           swapped out entirely so they never wrap mid-transition. */
        .app-sidebar.railed { width: 76px; }
        .app-sidebar::-webkit-scrollbar { width: 6px; }
        .app-sidebar::-webkit-scrollbar-thumb { background: var(--divider); border-radius: 3px; }
        .app-sidebar::-webkit-scrollbar-track { background: transparent; }

        .sb-nav { padding: 10px 10px 8px; }

        /* Stage groupings. The heading is the collapse control — a whole-width
           button so the hit target matches what the eye reads as one row. */
        .sb-group { margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--divider); }
        .sb-group:first-child { margin-top: 0; padding-top: 0; border-top: none; }
        .sb-group-btn {
          display: flex; align-items: center; gap: 6px; width: 100%;
          background: none; border: none; cursor: pointer;
          padding: 14px 12px 7px; border-radius: 7px;
          font-size: 11px; font-weight: 700; color: var(--user-sub);
          text-transform: uppercase; letter-spacing: 1px;
          font-family: 'DM Sans', sans-serif; text-align: left;
          transition: color 0.15s;
        }
        .sb-group-btn:hover { color: var(--nav-hover-color); }
        .sb-group-btn .sb-group-chevron {
          margin-left: auto; opacity: 0.65;
          transition: transform 0.18s ease;
        }
        .sb-group-btn.collapsed .sb-group-chevron { transform: rotate(-90deg); }

        /* Collapsing uses a grid-rows trick so it animates to the content's
           real height without us having to measure anything in JS. */
        .sb-group-items {
          display: grid; grid-template-rows: 1fr;
          transition: grid-template-rows 0.18s ease, opacity 0.18s ease;
        }
        .sb-group-items > div { overflow: hidden; min-height: 0; }
        .sb-group-items.collapsed { grid-template-rows: 0fr; opacity: 0; }

        /* Rows are deliberately generous: 20px icon, 14.5px label, 42px tall.
           This is a tool someone navigates dozens of times an hour, and the
           previous 13px/16px row was tuned for density at the cost of being
           tiring to aim at. */
        .sb-nav-item {
          display: flex; align-items: center; gap: 12px; padding: 10px 12px;
          border-radius: 10px; font-size: 14.5px; font-family: 'DM Sans', sans-serif;
          letter-spacing: -0.012em;
          color: var(--nav-color); text-decoration: none;
          transition: background 0.15s, color 0.15s; margin-bottom: 2px;
          position: relative; white-space: nowrap;
        }
        .sb-nav-item:hover  { background: var(--nav-hover-bg); color: var(--nav-hover-color); }
        /* The active row is a solid pill rather than a tint plus a marker
           bar. At this size the pill alone is unmistakable, and it leaves the
           accent colour free to mean "pressable" everywhere else. */
        .sb-nav-item.active {
          background: var(--nav-active-bg); color: var(--nav-active-color); font-weight: 600;
        }
        .sb-nav-item.active::before { content: none; }
        .sb-nav-icon { display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
        .sb-nav-label { flex: 1; overflow: hidden; text-overflow: ellipsis; }
        /* The pending dot is taken out of the row's flow entirely. In the flex
           run it would cost every row 5px plus a 12px gap of permanent dead
           space to hold a mark that is invisible almost always — and squeezing
           the label to make room for a loading hint is the wrong trade. The
           row is already position:relative, so it parks on the right edge
           and costs nothing, railed or not. */
        .sb-nav-item .hh-link-hint {
          position: absolute; right: 11px; top: 50%; transform: translateY(-50%);
        }
        .sb-nav-badge {
          margin-left: auto; color: #fff; font-size: 11px; font-weight: 700;
          padding: 2px 8px; border-radius: 10px; flex-shrink: 0;
          font-family: 'DM Sans', sans-serif; line-height: 1.5;
        }
        /* On the dark active pill a coloured badge loses its contrast, so it
           inverts to a translucent white chip instead. */
        .sb-nav-item.active .sb-nav-badge {
          background: rgba(255,255,255,0.22) !important; color: #fff;
        }
        /* Free tier: a locked row stays readable and clickable — dimming it to
           grey would make the product look broken rather than purchasable. */
        .sb-nav-item.locked { color: var(--nav-color); opacity: 0.82; }
        .sb-nav-item.locked:hover { opacity: 1; }
        .sb-nav-lock { margin-left: auto; font-size: 10px; flex-shrink: 0; opacity: 0.75; }
        .app-sidebar.railed .sb-nav-lock {
          position: absolute; top: 4px; right: 6px; font-size: 8px;
        }

        /* ── FREE-TIER UPSELL ──
           The one place in the chrome that is allowed a tinted fill, because
           it is selling rather than navigating. It wears the brand green, not
           the active-row dark, so it never reads as "you are here". */
        .sb-upsell {
          margin: 14px 12px 4px; padding: 14px 15px;
          background: var(--brand-soft, var(--nav-active-bg));
          border: 1px solid var(--divider);
          border-radius: 12px; font-family: 'DM Sans', sans-serif;
          text-decoration: none; display: block;
        }
        .sb-upsell:hover { border-color: var(--brand, var(--nav-active-color)); }
        .sb-upsell-title {
          font-size: 13px; font-weight: 700; color: var(--brand, var(--nav-active-color));
          line-height: 1.35; margin-bottom: 4px;
        }
        .sb-upsell-body { font-size: 12px; color: var(--user-sub); line-height: 1.45; }
        .sb-upsell-cta {
          font-size: 12px; font-weight: 700; color: var(--brand, var(--nav-active-color));
          margin-top: 7px; display: block;
        }
        .app-sidebar.railed .sb-upsell { display: none; }

        /* ── RAIL MODE ── */
        .app-sidebar.railed .sb-nav { padding: 10px 8px 8px; }
        .app-sidebar.railed .sb-nav-item { justify-content: center; padding: 11px 0; gap: 0; }
        .app-sidebar.railed .sb-nav-item.active::before { left: -8px; }
        .app-sidebar.railed .sb-nav-label { display: none; }
        .app-sidebar.railed .sb-group-btn { display: none; }
        .app-sidebar.railed .sb-group-items { grid-template-rows: 1fr; opacity: 1; }
        .app-sidebar.railed .sb-group { margin-top: 8px; padding-top: 8px; }
        .app-sidebar.railed .sb-psw-label,
        .app-sidebar.railed .sb-psw-arrow { display: none; }
        .app-sidebar.railed .sb-psw-item { justify-content: center; }
        .app-sidebar.railed .sb-portals-label { display: none; }
        /* Count badges shrink to a dot in the rail — the number has nowhere to go. */
        .app-sidebar.railed .sb-nav-badge {
          position: absolute; top: 5px; right: 9px;
          min-width: 8px; height: 8px; padding: 0; border-radius: 50%;
          font-size: 0; border: 2px solid var(--sb-bg);
        }

        /* Tooltip for rail mode, so an icon is never an unlabelled guess. */
        .sb-tip {
          position: absolute; left: calc(100% + 10px); top: 50%;
          transform: translateY(-50%) translateX(-4px);
          background: var(--dd-bg); color: var(--user-text);
          border: 1px solid var(--tb-border); box-shadow: var(--dd-shadow);
          padding: 5px 9px; border-radius: 6px; font-size: 12px; font-weight: 500;
          font-family: 'DM Sans', sans-serif; white-space: nowrap;
          opacity: 0; pointer-events: none; z-index: 260;
          transition: opacity 0.14s ease, transform 0.14s ease;
        }
        .app-sidebar.railed .sb-nav-item:hover .sb-tip,
        .app-sidebar.railed .sb-psw-item:hover .sb-tip {
          opacity: 1; transform: translateY(-50%) translateX(0);
        }

        .sb-portals {
          margin-top: auto; padding: 10px 10px 16px;
          border-top: 1px solid var(--divider);
        }
        .sb-portals-label {
          font-size: 10px; font-weight: 700; color: var(--user-sub);
          text-transform: uppercase; letter-spacing: 0.9px;
          padding: 2px 8px 6px; font-family: 'DM Sans', sans-serif;
        }
        .sb-psw-item {
          display: flex; align-items: center; gap: 10px; padding: 7px 9px;
          border-radius: 8px; font-size: 12.5px; font-family: 'DM Sans', sans-serif;
          color: var(--nav-color); text-decoration: none;
          transition: background 0.15s, color 0.15s; margin-bottom: 1px;
          position: relative; white-space: nowrap;
        }
        .sb-psw-item:hover { background: var(--psw-hover-bg); color: var(--nav-hover-color); }
        .sb-psw-dot   { width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; }
        .sb-psw-label { flex: 1; }
        .sb-psw-arrow { opacity: 0.45; display: flex; }

        /* ── MAIN CONTENT ── */
        .app-main {
          flex: 1; min-width: 0;
          background: var(--main-bg);
        }

        /* ── OVERLAY (mobile sidebar) ── */
        .sb-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.45); z-index: 150; }

        /* ══════════════════════════════════════════
           MOBILE BOTTOM TAB BAR
        ══════════════════════════════════════════ */
        .mob-bottom-nav {
          display: none;
          position: fixed; bottom: 0; left: 0; right: 0;
          background: var(--sb-bg); border-top: 1px solid var(--sb-border);
          z-index: 100;
          padding-bottom: env(safe-area-inset-bottom, 0px);
        }
        .mob-bottom-inner { display: flex; align-items: stretch; }
        .mob-tab {
          flex: 1; display: flex; flex-direction: column; align-items: center;
          justify-content: center; gap: 3px; padding: 10px 4px 8px;
          color: var(--nav-color); text-decoration: none; font-family: 'DM Sans', sans-serif;
          transition: color 0.15s; position: relative;
        }
        .mob-tab.active { color: var(--nav-active-color); }
        .mob-tab.active::before {
          content: ''; position: absolute; top: 0; left: 50%; transform: translateX(-50%);
          width: 20px; height: 2px; border-radius: 0 0 2px 2px; background: var(--nav-active-color);
        }
        .mob-tab-icon  { display: flex; align-items: center; justify-content: center; height: 19px; }
        .mob-tab-label { font-size: 10px; font-weight: 600; letter-spacing: 0.2px; }

        /* ══════════════════════════════════════════
           RESPONSIVE
        ══════════════════════════════════════════ */
        @media (max-width: 768px) {
          .tb-hamburger   { display: flex; }
          .tb-rail-btn    { display: none; }
          .tb-user-name   { display: none; }
          .tb-chevron     { display: none; }
          .mob-bottom-nav { display: block; }
          .app-main       { padding-bottom: 64px; }
          .app-sidebar {
            display: none;
            position: fixed; top: 56px; left: 0; bottom: 0;
            z-index: 200; width: 268px; height: auto;
            box-shadow: 4px 0 28px rgba(0,0,0,0.18);
          }
          /* The mobile drawer is always full-width — the rail is desktop-only. */
          .app-sidebar.open { display: flex; flex-direction: column; }
          .app-sidebar.railed { width: 268px; }
          .app-sidebar.railed .sb-nav-label,
          .app-sidebar.railed .sb-psw-label,
          .app-sidebar.railed .sb-portals-label { display: block; }
          .app-sidebar.railed .sb-group-btn,
          .app-sidebar.railed .sb-psw-arrow { display: flex; }
          .app-sidebar.railed .sb-nav { padding: 10px 10px 8px; }
          .app-sidebar.railed .sb-nav-item { justify-content: flex-start; padding: 10px 12px; gap: 12px; }
          .app-sidebar.railed .sb-nav-item.active::before { left: -10px; }
          .app-sidebar.railed .sb-psw-item { justify-content: flex-start; }
          /* Groups stay collapsible in the drawer, so undo the rail's force-open. */
          .app-sidebar.railed .sb-group-items { grid-template-rows: 1fr; opacity: 1; }
          .app-sidebar.railed .sb-group-items.collapsed { grid-template-rows: 0fr; opacity: 0; }
          .app-sidebar.railed .sb-nav-badge {
            position: static; min-width: 0; height: auto;
            padding: 1px 6px; border-radius: 10px; font-size: 10px; border: none;
          }
          .sb-tip { display: none; }
          .tb-dd-name, .tb-dd-email { display: none; }
        }
        @media (min-width: 769px) {
          .mob-bottom-nav { display: none !important; }
          .sb-overlay     { display: none; }
        }
      `}</style>

      {sidebarOpen && <div className="sb-overlay" onClick={() => setSidebarOpen(false)} />}

      <div className="app-outer" style={theme as React.CSSProperties}>

        {/* ══ TOP BAR ══ */}
        <header className="app-topbar">

          {/* Mobile hamburger */}
          <button
            className={`tb-hamburger${sidebarOpen ? ' open' : ''}`}
            onClick={() => setSidebarOpen(o => !o)}
            aria-label="Menu"
          >
            <span /><span /><span />
          </button>

          {/* Desktop: collapse the sidebar to an icon rail */}
          <button
            className="tb-rail-btn"
            onClick={toggleRail}
            aria-label={railed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={railed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <Icon name="panelLeft" size={17} />
          </button>

          {/* Logo */}
          <Link href="/" className="tb-logo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/hh-logo-white.png" alt="HomeHive" />
          </Link>

          {/* Portal badge */}
          {currentPortal !== 'tenant' && (
            <span className="tb-portal-badge">{portalLabel[currentPortal]}</span>
          )}

          <div className="tb-spacer" />

          {/* One inbox for everything: rent, email, sign-ins, leads. */}
          {user && currentPortal === 'landlord' && <ActivityBell />}

          {/* Profile dropdown */}
          {user && (
            <div className="tb-profile" ref={profileRef}>
              <button
                className="tb-profile-btn"
                onClick={() => setProfileOpen(o => !o)}
              >
                <div className="tb-avatar">{avatarEl}</div>
                <span className="tb-user-name">{user.fullName || user.email.split('@')[0]}</span>
                <span className={`tb-chevron${profileOpen ? ' open' : ''}`}><Icon name="chevronDown" size={14} strokeWidth={2} /></span>
              </button>

              {profileOpen && (
                <div className="tb-dropdown">
                  <div className="tb-dd-header">
                    <div className="tb-dd-name">{user.fullName || user.email.split('@')[0]}</div>
                    <div className="tb-dd-email">{user.email}</div>
                  </div>
                  <Link href="/profile" className="tb-dd-item" onClick={() => setProfileOpen(false)}>
                    <span className="tb-dd-icon"><Icon name="settings" size={15} /></span> Profile settings
                  </Link>
                  <div className="tb-dd-divider" />
                  <button className="tb-dd-item tb-dd-signout" onClick={handleSignOut}>
                    <span className="tb-dd-icon"><Icon name="logOut" size={15} /></span> Sign out
                  </button>
                </div>
              )}
            </div>
          )}
        </header>

        {/* ══ BODY ══ */}
        <div className="app-body">

          {/* Sidebar — nav items only */}
          <aside className={`app-sidebar${sidebarOpen ? ' open' : ''}${railed ? ' railed' : ''}`}>

            <nav className="sb-nav">
              {navGroups.map((group, gi) => {
                const key = `${currentPortal}:${group.label ?? gi}`
                const collapsed = !!group.label && !!collapsedGroups[key]
                return (
                  <div key={key} className="sb-group">
                    {group.label && (
                      <button
                        type="button"
                        className={`sb-group-btn${collapsed ? ' collapsed' : ''}`}
                        onClick={() => toggleGroup(key)}
                        aria-expanded={!collapsed}
                      >
                        {group.label}
                        <Icon name="chevronDown" size={13} strokeWidth={2.25} className="sb-group-chevron" />
                      </button>
                    )}
                    <div className={`sb-group-items${collapsed ? ' collapsed' : ''}`}>
                      <div>
                        {group.items.map(item => {
                          const badge = badgeFor(item.href)
                          const locked = isLocked(item.href)
                          return (
                            <Link
                              key={item.href}
                              href={item.href}
                              className={`sb-nav-item${isActive(item) ? ' active' : ''}${locked ? ' locked' : ''}`}
                              aria-label={locked ? `${item.label} — included with a plan` : item.label}
                              aria-current={isActive(item) ? 'page' : undefined}
                            >
                              <span className="sb-nav-icon">
                                <Icon name={item.icon} size={20} />
                              </span>
                              <span className="sb-nav-label">{item.label}</span>
                              {badge ? (
                                <span className="sb-nav-badge" style={{ background: badge.color }}>
                                  {badge.prefix ?? ''}{badge.count}{badge.suffix ?? ''}
                                </span>
                              ) : locked ? (
                                <span className="sb-nav-lock" aria-hidden="true">🔒</span>
                              ) : (
                                /* Names the row that is loading. The top bar
                                   says a navigation is happening; this says
                                   which one, so nobody clicks a second row
                                   thinking the first did nothing. Fixed size
                                   and only visible past 120ms, so a prefetched
                                   route never shows it and the row never
                                   reflows. */
                                <NavPending />
                              )}
                              <span className="sb-tip" aria-hidden="true">
                                {locked ? `${item.label} — with a plan` : item.label}
                              </span>
                            </Link>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                )
              })}
              {/* Free tier: the standing reason to pay, phrased as the thing
                  they already did. It sits under the nav rather than above it
                  — a landlord who came here to edit a listing should reach the
                  listing first and the ask second. */}
              {onFreeTier && currentPortal === 'landlord' && (
                <Link href="/landlord/subscribe" className="sb-upsell">
                  <div className="sb-upsell-title">
                    {(plan?.propertyCount ?? 0) > 0
                      ? `${plan?.propertyCount === 1 ? 'Your listing is' : 'Your listings are'} ready to publish`
                      : 'Building is free'}
                  </div>
                  <div className="sb-upsell-body">
                    {(plan?.propertyCount ?? 0) > 0
                      ? 'HomeHive shows a listing to students while your plan is active. Nothing is in a review queue.'
                      : 'Add a property and set it up for free. A plan is what puts it in front of students.'}
                  </div>
                  <span className="sb-upsell-cta">See plans →</span>
                </Link>
              )}

              {/* Landlord portal link for tenants who've been upgraded */}
              {currentPortal === 'tenant' && (role === 'landlord' || role === 'admin') && (
                <Link href="/landlord/dashboard" className="sb-nav-item" style={{ borderTop: '1px solid var(--sb-border)', marginTop: '6px', paddingTop: '12px' }}>
                  <Icon name="arrowRight" size={17} />
                  <span className="sb-nav-label">Landlord Portal</span>
                  <span className="sb-tip" aria-hidden="true">Landlord Portal</span>
                </Link>
              )}
            </nav>

            {otherPortals.length > 0 && (
              <div className="sb-portals">
                <div className="sb-portals-label">Switch portal</div>
                {otherPortals.map(p => (
                  <Link key={p} href={PORTAL_HREF[p]} className="sb-psw-item" aria-label={`${PSW_LABEL[p]} portal`}>
                    <span className="sb-psw-dot" style={{ background: PSW_DOT[p] }} />
                    <span className="sb-psw-label">{PSW_LABEL[p]}</span>
                    <span className="sb-psw-arrow">
                      <Icon name={p === 'tenant' ? 'arrowLeft' : 'arrowRight'} size={13} />
                    </span>
                    <span className="sb-tip" aria-hidden="true">{PSW_LABEL[p]} portal</span>
                  </Link>
                ))}
              </div>
            )}
          </aside>

          {/* Main content */}
          <main className="app-main">
            {children}
          </main>
        </div>
      </div>

      {/* Mobile bottom tab bar — the few destinations worth a permanent tab.
          Everything else stays one tap away behind the menu button. */}
      <div className="mob-bottom-nav" style={theme as React.CSSProperties}>
        <div className="mob-bottom-inner">
          {mobileTabs.map(item => {
            const badge = badgeFor(item.href)
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`mob-tab${isActive(item) ? ' active' : ''}`}
                style={{ position: 'relative' }}
              >
                <span className="mob-tab-icon"><Icon name={item.icon} size={19} /></span>
                <span className="mob-tab-label">{item.short ?? item.label}</span>
                {badge ? (
                  <span style={{ position: 'absolute', top: 6, right: '50%', marginRight: -18, background: badge.color, color: '#fff', fontSize: '9px', fontWeight: 700, padding: '1px 5px', borderRadius: '10px', minWidth: 16, textAlign: 'center' }}>
                    {badge.prefix ?? ''}{badge.count}{badge.suffix ?? ''}
                  </span>
                ) : isLocked(item.href) ? (
                  <span aria-hidden="true" style={{ position: 'absolute', top: 5, right: '50%', marginRight: -16, fontSize: 9, opacity: 0.8 }}>🔒</span>
                ) : null}
              </Link>
            )
          })}
          <button
            className={`mob-tab${sidebarOpen ? ' active' : ''}`}
            onClick={() => setSidebarOpen(o => !o)}
            style={{ background: 'none', border: 'none', cursor: 'pointer' }}
          >
            <span className="mob-tab-icon"><Icon name="menu" size={19} /></span>
            <span className="mob-tab-label">More</span>
          </button>
        </div>
      </div>
    </>
  )
}
