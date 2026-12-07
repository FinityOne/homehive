'use client'

import '@/styles/brand-tokens.css'
import { useState, useEffect } from 'react'
import { usePathname } from 'next/navigation'
import Link from 'next/link'
import { supabase, getCurrentUser } from '@/lib/supabase'
import { getShortlist, onShortlistChange } from '@/lib/shortlist'

function getInitials(email: string, fullName?: string): string {
  if (fullName) {
    const parts = fullName.trim().split(' ')
    if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
    return parts[0][0].toUpperCase()
  }
  return email[0].toUpperCase()
}

// The bar holds JOBS, the overflow menu holds READING. Zillow, Redfin and
// Airbnb all converge on this: three or four real destinations in the bar,
// everything read-once behind one menu. Eight peer links taught nobody what
// mattered, so nothing did.
//
// `/looking` stays adjacent to Browse because it is the other half of the same
// job: Browse answers "show me what you have", Looking answers "I've looked
// and it isn't there". A student who browsed and found nothing is exactly who
// needs the second link, and burying it under a menu is how they leave instead.
const NAV_LINKS = [
  { href: '/homes',         label: 'Browse',      live: true  },
  { href: '/looking',       label: 'Looking for a place', live: false },
  { href: '/roommates',     label: 'Roommates',   live: false },
]

// ─── MOBILE TAB BAR ──────────────────────────────────────────────────────────
// Five tabs with a raised centre button: the shape a phone user already knows
// from every listings and social app, and the reason this is not just the
// drawer again. Browse/Saved/Roommates are the student's standing jobs.
//
// The centre button is the ONE place the two audiences diverge — a student
// looking for a place and an owner renting one out are different people with
// different next steps, and one of them may be both. So it does not guess from
// `profiles.role`: it asks. Guessing strands the student-landlord, and role is
// not even a reliable signal here (the paying owner is often role=admin — see
// the maintenance-digest note).
//
// The tabs are written out in the markup rather than mapped from a list: each
// one carries its own icon path, and two of the five open a sheet instead of
// navigating, so a table would be a table of exceptions.

// Routes that already own the bottom of the phone screen with their own fixed
// action bar: the listing page's price + tour CTA, and the two wizards'
// Back/Next bars. A tab bar on top of those would either cover the primary
// action or be covered by it. Native apps hide the tabs inside a task flow for
// the same reason, so the tab bar stands down here.
function ownsBottomBar(pathname: string): boolean {
  return (
    pathname === '/looking' ||
    pathname === '/list-your-place' ||
    // a single listing, /homes/<slug> — but NOT the /homes list itself
    (pathname.startsWith('/homes/') && pathname !== '/homes/')
  )
}

const MORE_LINKS = [
  { href: '/how-it-works',  label: 'How it works',  icon: '◎' },
  { href: '/student-guide', label: 'Student guides', icon: '◆' },
  { href: '/blog',          label: 'Blog',          icon: '✎' },
  { href: '/for-landlords', label: 'For hosts',     icon: '⊞' },
]

export default function Nav() {
  const [scrolled,     setScrolled]     = useState(false)
  const [mobileOpen,   setMobileOpen]   = useState(false)
  const [profileOpen,  setProfileOpen]  = useState(false)
  const [moreOpen,     setMoreOpen]     = useState(false)
  const [search,       setSearch]       = useState('')
  const [savedCount,   setSavedCount]   = useState(0)
  const [postOpen,     setPostOpen]     = useState(false)

  const pathname = usePathname() ?? '/'
  const showTabBar = !ownsBottomBar(pathname)

  // Which tab reads as current. Exact match for the two list roots so a nested
  // page does not light up a tab that would navigate away from it.
  const activeTab =
    pathname === '/homes'     ? 'browse' :
    pathname === '/saved'     ? 'saved'  :
    pathname === '/roommates' ? 'room'   : null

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
    document.body.style.overflow = (mobileOpen || postOpen) ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [mobileOpen, postOpen])

  // Back/forward with a sheet open would otherwise land on the new page with
  // the sheet still up. Every in-app link already closes its own overlay, so
  // this only has to cover history navigation — and as an event handler rather
  // than a pathname effect, it does not fire four setStates on every render
  // path a navigation touches.
  useEffect(() => {
    const closeAll = () => {
      setMobileOpen(false)
      setPostOpen(false)
      setProfileOpen(false)
      setMoreOpen(false)
    }
    window.addEventListener('popstate', closeAll)
    return () => window.removeEventListener('popstate', closeAll)
  }, [])

  // Escape closes the phone sheets too, not just the desktop menus.
  useEffect(() => {
    if (!postOpen && !mobileOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setPostOpen(false); setMobileOpen(false) }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [postOpen, mobileOpen])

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

  // One handler for both menus: a click anywhere else, or Escape, closes
  // whichever is open. Two independent handlers let both sit open at once.
  useEffect(() => {
    if (!profileOpen && !moreOpen) return
    const close = () => { setProfileOpen(false); setMoreOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    document.addEventListener('click', close)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('click', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [profileOpen, moreOpen])

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    setUser(null)
    setProfileOpen(false)
    setMoreOpen(false)
    setMobileOpen(false)
    window.location.href = '/'
  }

  const roleMeta = (role: string) =>
    role === 'admin'    ? { bg: '#f3f0ff', color: '#6d28d9', label: '◈ Admin'    } :
    role === 'landlord' ? { bg: 'rgba(140,29,64,0.08)', color: 'var(--hh-hive-800)', label: '⊞ Host' } :
                          { bg: 'rgba(255,198,39,0.1)', color: 'var(--hh-honey-600)', label: '🎓 Student' }

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Geist:wght@300;400;500;600;700&display=swap');

        /* ─── SHELL ─────────────────────────────────────────────── */
        .nav {
          background: var(--hh-bg);
          border-bottom: 1px solid transparent;
          padding: 0 32px;
          height: 62px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          position: sticky;
          top: 0;
          z-index: 200;
          font-family: var(--hh-font-ui, 'Geist', sans-serif);
          transition: border-color 0.25s, box-shadow 0.25s;
          gap: 16px;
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
        .nav-logo img { height: 26px; width: auto; display: block; }

        /* ─── CENTER LINKS ───────────────────────────────────────── */
        .nav-center {
          display: flex;
          align-items: center;
          gap: 1px;
          flex: 1;
          padding: 0 4px;
        }
        .nav-link {
          font-size: 14px;
          font-weight: 400;
          color: var(--hh-ink-500);
          text-decoration: none;
          padding: 6px 11px;
          border-radius: 7px;
          transition: color 0.15s, background 0.15s;
          white-space: nowrap;
          letter-spacing: -0.01em;
          display: flex;
          align-items: center;
          gap: 6px;
          line-height: 1;
        }
        .nav-link:hover { color: var(--hh-text); background: var(--hh-bg-alt); }
        .nav-saved-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 100px; background: var(--hh-primary); color: #fff; font-size: 11px; font-weight: 700; line-height: 1; }

        /* ─── OVERFLOW ("More") MENU ─────────────────────────────── */
        .nav-more-wrap { position: relative; display: flex; }
        .nav-more {
          font-size: 14px; font-weight: 400;
          color: var(--hh-ink-500);
          background: none; border: none; cursor: pointer;
          padding: 6px 11px; border-radius: 7px;
          font-family: var(--hh-font-ui, 'Geist', sans-serif);
          letter-spacing: -0.01em; white-space: nowrap;
          display: flex; align-items: center; gap: 5px; line-height: 1;
          transition: color 0.15s, background 0.15s;
        }
        .nav-more:hover,
        .nav-more.open { color: var(--hh-text); background: var(--hh-bg-alt); }
        .nav-more-caret { font-size: 9px; opacity: 0.55; transition: transform 0.18s; }
        .nav-more.open .nav-more-caret { transform: rotate(180deg); }
        .nav-more-menu {
          position: absolute;
          top: calc(100% + 9px);
          left: 0;
          background: #fff;
          border: 1px solid var(--hh-border);
          border-radius: 13px;
          box-shadow: 0 16px 48px rgba(31,21,23,0.12), 0 2px 8px rgba(31,21,23,0.06);
          min-width: 208px;
          padding: 5px;
          overflow: hidden;
          animation: dropIn 0.15s ease;
          z-index: 300;
        }

        /* ─── SAVED (right rail, beside the avatar) ──────────────── */
        /* Saved sits with the account, not with the destinations: it is
           personal state, and it is where every listings app files it. */
        .nav-saved-btn {
          position: relative;
          display: inline-flex; align-items: center; gap: 7px;
          height: 34px; padding: 0 13px;
          border-radius: 100px;
          border: 1px solid var(--hh-border);
          background: #fff;
          color: var(--hh-text-2);
          font-size: 13px; font-weight: 500;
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
          padding: 6px 14px;
          height: 36px;
          width: 230px;
          max-width: 30vw;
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
          font-size: 13px;
          color: var(--hh-text);
          font-family: var(--hh-font-ui, 'Geist', sans-serif);
          width: 100%;
          letter-spacing: -0.01em;
        }
        .nav-search input::placeholder { color: var(--hh-text-placeholder, #8E7B79); }

        .nav-sep {
          width: 1px;
          height: 18px;
          background: var(--hh-border);
          margin: 0 8px;
          flex-shrink: 0;
        }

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
          gap: 4px;
          flex-shrink: 0;
        }


        /* Sign in */
        .nav-signin {
          font-size: 13px;
          font-weight: 400;
          color: var(--hh-ink-500);
          text-decoration: none;
          padding: 7px 12px;
          border-radius: 7px;
          transition: color 0.15s, background 0.15s;
          white-space: nowrap;
          letter-spacing: -0.01em;
        }
        .nav-signin:hover { color: var(--hh-text); background: var(--hh-bg-alt); }

        /* Primary CTA — fully rounded pill */
        .nav-cta {
          background: var(--hh-ink-900);
          color: #fff;
          font-size: 13px;
          font-weight: 600;
          padding: 9px 20px;
          border-radius: 100px;
          border: none;
          cursor: pointer;
          font-family: var(--hh-font-ui, 'Geist', sans-serif);
          text-decoration: none;
          white-space: nowrap;
          letter-spacing: -0.01em;
          transition: background 0.2s, transform 0.15s;
          display: inline-flex;
          align-items: center;
          gap: 5px;
          line-height: 1;
        }
        .nav-cta:hover  { background: var(--hh-hive-800); transform: translateY(-1px); }
        .nav-cta:active { transform: translateY(0); }

        /* ─── PROFILE AVATAR ─────────────────────────────────────── */
        .profile-wrap { position: relative; margin-right: 2px; }
        .profile-avatar {
          width: 34px;
          height: 34px;
          border-radius: 50%;
          background: var(--hh-hive-800);
          color: var(--hh-accent);
          font-size: 12px;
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
        .dropdown-item .di-icon {
          width: 26px;
          height: 26px;
          border-radius: 7px;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 13px;
          flex-shrink: 0;
        }
        .dropdown-item.danger { color: #c0392b; }
        .dropdown-item.danger:hover { background: rgba(192,57,43,0.05); }
        .dropdown-divider { height: 1px; background: var(--hh-bg-alt); margin: 4px 0; }

        /* ─── MOBILE TAB BAR ─────────────────────────────────────── */
        /* Hidden by default and switched on under 860px, so it can never
           appear on desktop even if a page forgets the media query. */
        .tabbar { display: none; }
        .tabbar-spacer { display: none; }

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

        /* ─── DRAWER CLOSE ───────────────────────────────────────── */
        /* The hamburger used to be the drawer's X. The Account tab opens it
           now, so the panel carries its own close control. */
        .mob-drawer-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 10px 10px 2px 20px;
        }
        .mob-drawer-title {
          font-size: 12px; font-weight: 600;
          text-transform: uppercase; letter-spacing: 0.07em;
          color: var(--hh-text-muted);
        }
        .mob-close {
          width: 44px; height: 44px;
          display: flex; align-items: center; justify-content: center;
          background: none; border: none; cursor: pointer;
          color: var(--hh-text-2);
          border-radius: 50%;
          -webkit-tap-highlight-color: transparent;
        }
        .mob-close:active { background: var(--hh-bg-alt); }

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

        /* Status banner inside drawer */
        .mob-status-bar {
          display: flex;
          align-items: center;
          gap: 7px;
          padding: 10px 20px;
          font-size: 12px;
          font-weight: 500;
          color: #1a6b3a;
          background: rgba(34,197,94,0.05);
          border-bottom: 1px solid rgba(34,197,94,0.1);
          letter-spacing: 0.01em;
        }
        .mob-status-bar-dot {
          width: 6px; height: 6px; border-radius: 50%; background: #22c55e; flex-shrink: 0;
        }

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
        .mob-link-inner { display: flex; align-items: center; gap: 10px; }
        .mob-link-chevron { color: var(--hh-ink-300); font-size: 16px; font-weight: 300; }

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
        }
        .mob-browse-cta {
          border: 1.5px solid var(--hh-border);
          color: var(--hh-text);
          padding: 14px;
          border-radius: 100px;
          text-align: center;
          font-size: 15px;
          font-weight: 500;
          text-decoration: none;
          font-family: var(--hh-font-ui, 'Geist', sans-serif);
          letter-spacing: -0.01em;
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
          text-align: center;
          width: 100%;
          transition: background 0.15s;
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
        .mob-signin-link {
          text-align: center;
          font-size: 14px;
          color: var(--hh-text-muted);
          text-decoration: none;
          padding: 10px;
          letter-spacing: -0.01em;
        }

        /* ─── RESPONSIVE ─────────────────────────────────────────── */
        @media (max-width: 860px) {
          .nav { padding: 0 16px; height: 58px; }
          .nav-center, .nav-right { display: none; }
          .mob-searchpill { display: flex; }

          /* ── BOTTOM TAB BAR ── */
          .tabbar {
            position: fixed;
            left: 0; right: 0; bottom: 0;
            /* Under the drawer and the post sheet (190/200), over page content.
               The three routes with their own action bar don't render it. */
            z-index: 150;
            display: flex;
            align-items: stretch;
            background: rgba(255,247,242,0.96);
            backdrop-filter: blur(12px);
            border-top: 1px solid var(--hh-border-faint);
            /* The iPhone home bar sits inside the viewport, so the row has to
               be lifted out of it or the labels are unreachable. */
            padding-bottom: env(safe-area-inset-bottom, 0px);
            box-shadow: 0 -2px 16px rgba(31,21,23,0.06);
          }
          /* Reserves the bar's height at the end of the page so a footer or a
             last row is never trapped underneath it. */
          .tabbar-spacer {
            display: block;
            height: calc(58px + env(safe-area-inset-bottom, 0px));
          }
          .tab {
            flex: 1;
            min-width: 0;
            height: 58px;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 3px;
            background: none;
            border: none;
            cursor: pointer;
            text-decoration: none;
            font-family: var(--hh-font-ui, 'Geist', sans-serif);
            color: var(--hh-text-muted);
            -webkit-tap-highlight-color: transparent;
            transition: color 0.15s;
            position: relative;
          }
          .tab-label {
            font-size: 10.5px;
            font-weight: 500;
            letter-spacing: -0.01em;
            line-height: 1;
            white-space: nowrap;
          }
          .tab[aria-current='page'] { color: var(--hh-primary); }
          .tab[aria-current='page'] .tab-label { font-weight: 700; }
          .tab:active { color: var(--hh-primary); }

          /* Count badge on the Saved tab */
          .tab-badge {
            position: absolute;
            top: 7px;
            left: 50%;
            margin-left: 4px;
            min-width: 15px; height: 15px; padding: 0 4px;
            border-radius: 100px;
            background: var(--hh-primary); color: #fff;
            font-size: 9.5px; font-weight: 700; line-height: 15px;
            text-align: center;
            border: 1.5px solid var(--hh-bg);
            box-sizing: content-box;
          }

          /* ── CENTRE CREATE BUTTON ── */
          /* Raised and gold because it is the only action in the bar, not a
             destination — and gold FILLS here, it is never gold text on the
             cream band (1.6:1). */
          .tab-post { justify-content: flex-start; padding-top: 4px; }
          .tab-post-fab {
            width: 46px; height: 46px;
            border-radius: 50%;
            background: var(--hh-accent);
            color: var(--hh-ink-900);
            display: flex; align-items: center; justify-content: center;
            box-shadow: 0 4px 14px rgba(255,198,39,0.45);
            margin-top: -14px;
            margin-bottom: 2px;
            transition: transform 0.15s;
          }
          .tab-post:active .tab-post-fab { transform: scale(0.93); }
          .tab-post .tab-label { color: var(--hh-text-2); }

          /* Avatar in the Account tab */
          .tab-avatar {
            width: 22px; height: 22px;
            border-radius: 50%;
            background: var(--hh-hive-800);
            color: var(--hh-accent);
            font-size: 9px; font-weight: 700;
            display: flex; align-items: center; justify-content: center;
            overflow: hidden;
            letter-spacing: 0.3px;
          }
          .tab-avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }

          /* ── POST SHEET ── */
          .sheet-backdrop {
            /* Above the sticky nav (200): a modal backdrop that leaves the
               top bar tappable is not a modal. */
            position: fixed; inset: 0; z-index: 240;
            background: rgba(31,21,23,0.5);
            backdrop-filter: blur(3px);
            animation: fadeIn 0.18s ease;
          }
          @keyframes fadeIn { from { opacity: 0 } to { opacity: 1 } }
          .sheet {
            position: fixed;
            left: 0; right: 0; bottom: 0;
            z-index: 241;
            background: var(--hh-bg);
            border-radius: 22px 22px 0 0;
            padding: 10px 16px calc(22px + env(safe-area-inset-bottom, 0px));
            box-shadow: 0 -10px 40px rgba(31,21,23,0.18);
            animation: sheetUp 0.26s cubic-bezier(0.32,0.72,0,1);
            font-family: var(--hh-font-ui, 'Geist', sans-serif);
          }
          @keyframes sheetUp { from { transform: translateY(100%) } to { transform: translateY(0) } }
          .sheet-handle {
            width: 38px; height: 4px;
            background: var(--hh-border);
            border-radius: 10px;
            margin: 0 auto 16px;
          }
          .sheet-title {
            font-size: 12px; font-weight: 600;
            text-transform: uppercase; letter-spacing: 0.07em;
            color: var(--hh-text-muted);
            text-align: center;
            margin-bottom: 14px;
          }
          .sheet-opt {
            display: flex; align-items: center; gap: 13px;
            width: 100%;
            min-height: 64px;
            padding: 13px 15px;
            margin-bottom: 9px;
            background: #fff;
            border: 1.5px solid var(--hh-border-faint);
            border-radius: 15px;
            text-decoration: none;
            text-align: left;
            font-family: var(--hh-font-ui, 'Geist', sans-serif);
            cursor: pointer;
            transition: border-color 0.15s, transform 0.12s;
          }
          .sheet-opt:active { transform: scale(0.985); border-color: var(--hh-primary); }
          .sheet-opt-icon {
            width: 40px; height: 40px;
            border-radius: 11px;
            display: flex; align-items: center; justify-content: center;
            font-size: 18px;
            flex-shrink: 0;
          }
          .sheet-opt-title { font-size: 14.5px; font-weight: 600; color: var(--hh-text); letter-spacing: -0.01em; }
          .sheet-opt-sub   { font-size: 12px; color: var(--hh-text-muted); margin-top: 2px; line-height: 1.4; }
          .sheet-opt-arrow { margin-left: auto; color: var(--hh-ink-300); font-size: 19px; font-weight: 300; flex-shrink: 0; }
          .sheet-cancel {
            width: 100%;
            min-height: 48px;
            margin-top: 4px;
            background: none;
            border: none;
            font-size: 14.5px; font-weight: 500;
            color: var(--hh-text-muted);
            font-family: var(--hh-font-ui, 'Geist', sans-serif);
            cursor: pointer;
          }
        }
        @media (min-width: 861px) {
          .mob-drawer, .mob-searchpill, .tabbar, .tabbar-spacer { display: none !important; }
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
          <form className="nav-search" onSubmit={submitSearch} role="search">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
            </svg>
            <input
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search homes near ASU…"
              aria-label="Search homes"
            />
          </form>
          {NAV_LINKS.map(({ href, label, live }) => (
            <a key={href} href={href} className="nav-link">
              {label}
              {live && <span className="nav-live-dot" title="New listings" />}
            </a>
          ))}

          {/* Overflow: guides, blog, host pitch — read once, not acted on daily */}
          <div className="nav-more-wrap" onClick={e => e.stopPropagation()}>
            <button
              className={`nav-more${moreOpen ? ' open' : ''}`}
              onClick={() => { setMoreOpen(o => !o); setProfileOpen(false) }}
              aria-expanded={moreOpen}
              aria-haspopup="true"
            >
              More
              <span className="nav-more-caret" aria-hidden="true">▼</span>
            </button>

            {moreOpen && (
              <div className="nav-more-menu" role="menu">
                {MORE_LINKS.map(({ href, label, icon }) => (
                  <a
                    key={href}
                    href={href}
                    className="dropdown-item"
                    role="menuitem"
                    style={{ borderRadius: 9 }}
                    onClick={() => setMoreOpen(false)}
                  >
                    <span className="di-icon" style={{ background: 'var(--hh-bg-alt)' }}>{icon}</span>
                    {label}
                  </a>
                ))}
              </div>
            )}
          </div>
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
            <svg width="15" height="15" viewBox="0 0 24 24" fill={savedCount > 0 ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l8.84 8.84 8.84-8.84a5.5 5.5 0 0 0 0-7.78z" />
            </svg>
            Saved
            {savedCount > 0 && <span className="nav-saved-badge">{savedCount}</span>}
          </a>

          <div className="nav-sep" />

          {/* Auth */}
          {user ? (
            <div className="profile-wrap" onClick={e => { e.stopPropagation(); setProfileOpen(o => !o); setMoreOpen(false) }}>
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
                          {m.label}
                        </span>
                      )
                    })()}
                  </div>

                  <a href="/dashboard" className="dropdown-item" target="_blank" rel="noopener noreferrer">
                    <span className="di-icon" style={{ background: 'var(--hh-bg-alt)' }}>🏠</span>
                    My Dashboard
                  </a>
                  {(user.role === 'landlord' || user.role === 'admin') && (
                    <a href="/landlord/dashboard" className="dropdown-item" target="_blank" rel="noopener noreferrer">
                      <span className="di-icon" style={{ background: 'rgba(140,29,64,0.08)' }}>⊞</span>
                      Landlord portal
                    </a>
                  )}
                  {user.role === 'admin' && (
                    <a href="/admin" className="dropdown-item" target="_blank" rel="noopener noreferrer">
                      <span className="di-icon" style={{ background: '#f3f0ff' }}>◈</span>
                      Admin Portal
                    </a>
                  )}

                  <div className="dropdown-divider" />

                  <a href="/saved" className="dropdown-item">
                    <span className="di-icon" style={{ background: 'rgba(140,29,64,0.08)' }}>♥</span>
                    Saved homes
                    {savedCount > 0 && (
                      <span className="nav-saved-badge" style={{ marginLeft: 'auto' }}>{savedCount}</span>
                    )}
                  </a>
                  <a href="/profile" className="dropdown-item">
                    <span className="di-icon" style={{ background: 'var(--hh-bg-alt)' }}>👤</span>
                    My Profile
                  </a>
                  <button className="dropdown-item danger" onClick={handleSignOut}>
                    <span className="di-icon" style={{ background: 'rgba(192,57,43,0.06)' }}>→</span>
                    Sign out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <a href="/login" className="nav-signin">Sign in</a>
          )}

          {/* Primary CTA */}
          {/* The label is the action, so it opens the form that performs it
              rather than the pitch page about it. /for-landlords is still
              linked from the form's first screen for anyone who wants the
              pitch first. */}
          <a href="/list-your-place" className="nav-cta">List your place</a>
        </div>

        {/* Mobile bar: the logo and one search pill.
            Browse, Saved and Account are tabs at the bottom now, so the icon
            rail and the hamburger were two doors to the same rooms. What a
            phone bar is still worth keeping is search — a labelled pill, not a
            bare glyph, because the placeholder is what tells a student the
            search is for homes near ASU. */}
        <Link href="/homes" className="mob-searchpill" aria-label="Search homes near ASU">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
          </svg>
          <span>Search homes near ASU</span>
        </Link>
      </nav>

      {/* ── MOBILE DRAWER ───────────────────────────────────────── */}
      <div id="mob-drawer" className={`mob-drawer${mobileOpen ? ' open' : ''}`}>

        {/* The panel's own close control: the hamburger that used to double as
            an X is gone, the Account tab opens this now. */}
        <div className="mob-drawer-head">
          <span className="mob-drawer-title">{user ? 'Account' : 'Menu'}</span>
          <button className="mob-close" onClick={() => setMobileOpen(false)} aria-label="Close menu">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Status bar */}
        <div className="mob-status-bar">
          <span className="mob-status-bar-dot" />
          Fall 2026 — accepting new listings
        </div>

        {/* Search first. It is the job; everything below is navigation. */}
        <form className="mob-search" onSubmit={submitSearch} role="search">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
          </svg>
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search homes near ASU…"
            aria-label="Search homes"
          />
        </form>

        {/* Student links */}
        <div className="mob-links">
          <div className="mob-link-label">Explore</div>
          {NAV_LINKS.map(({ href, label, live }) => (
            <a key={href} href={href} className="mob-link" onClick={() => setMobileOpen(false)}>
              <span className="mob-link-inner">
                {label}
                {live && <span className="nav-live-dot" />}
              </span>
              <span className="mob-link-chevron">›</span>
            </a>
          ))}
          <div className="mob-link-label" style={{ marginTop: 8 }}>More</div>
          {MORE_LINKS.map(({ href, label, icon }) => (
            <a key={href} href={href} className="mob-link" onClick={() => setMobileOpen(false)}>
              <span className="mob-link-inner">{icon} {label}</span>
              <span className="mob-link-chevron">›</span>
            </a>
          ))}
        </div>

        {/* Bottom actions */}
        <div className="mob-bottom">
          <a href="/list-your-place" className="mob-main-cta" onClick={() => setMobileOpen(false)}>
            List your place →
          </a>
          <a href="/homes" className="mob-browse-cta" onClick={() => setMobileOpen(false)}>
            Browse homes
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
                    <span style={{ fontSize: 10, fontWeight: 600, letterSpacing: '.4px', textTransform: 'uppercase', padding: '2px 8px', borderRadius: '100px', flexShrink: 0, background: m.bg, color: m.color }}>
                      {user.role === 'admin' ? 'Admin' : user.role === 'landlord' ? 'Host' : 'Student'}
                    </span>
                  )
                })()}
              </div>

              <a href="/saved" className="mob-portal-link" onClick={() => setMobileOpen(false)}>
                ♥ Saved homes
                {savedCount > 0 && <span className="nav-saved-badge" style={{ marginLeft: 4 }}>{savedCount}</span>}
              </a>
              <a href="/dashboard" className="mob-portal-link" target="_blank" rel="noopener noreferrer" onClick={() => setMobileOpen(false)}>🏠 My Dashboard →</a>
              {(user.role === 'landlord' || user.role === 'admin') && (
                <a href="/landlord/dashboard" className="mob-portal-link" target="_blank" rel="noopener noreferrer" onClick={() => setMobileOpen(false)}>⊞ Landlord portal →</a>
              )}
              {user.role === 'admin' && (
                <a href="/admin" className="mob-portal-link" target="_blank" rel="noopener noreferrer" onClick={() => setMobileOpen(false)}>◈ Admin Portal →</a>
              )}
              <a href="/profile" className="mob-portal-link" onClick={() => setMobileOpen(false)}>👤 My Profile →</a>
              <button className="mob-signout" onClick={handleSignOut}>Sign out</button>
            </>
          ) : (
            <>
              <a href="/saved" className="mob-portal-link" onClick={() => setMobileOpen(false)}>
                ♥ Saved homes
                {savedCount > 0 && <span className="nav-saved-badge" style={{ marginLeft: 4 }}>{savedCount}</span>}
              </a>
              <a href="/login" className="mob-signin-link" onClick={() => setMobileOpen(false)}>
                Already have an account? Sign in →
              </a>
            </>
          )}
        </div>
      </div>

      {/* ── MOBILE BOTTOM TAB BAR ───────────────────────────────── */}
      {/* Suppressed on the three routes that run their own fixed action bar
          (listing page, and the two wizards), the way a native app hides the
          tabs inside a task flow. */}
      {showTabBar && (
        <>
          <div className="tabbar-spacer" aria-hidden="true" />
          <nav className="tabbar" aria-label="Main">

            <Link
              href="/homes"
              className="tab"
              onClick={() => { setPostOpen(false); setMobileOpen(false) }}
              aria-current={activeTab === 'browse' ? 'page' : undefined}
            >
              <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7.5" /><path d="m21 21-4.3-4.3" />
              </svg>
              <span className="tab-label">Browse</span>
            </Link>

            <Link
              href="/saved"
              className="tab"
              onClick={() => { setPostOpen(false); setMobileOpen(false) }}
              aria-current={activeTab === 'saved' ? 'page' : undefined}
            >
              <svg width="21" height="21" viewBox="0 0 24 24" fill={activeTab === 'saved' || savedCount > 0 ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l8.84 8.84 8.84-8.84a5.5 5.5 0 0 0 0-7.78z" />
              </svg>
              <span className="tab-label">Saved</span>
              {savedCount > 0 && <span className="tab-badge">{savedCount}</span>}
            </Link>

            {/* The one action in the bar. It asks which of the two jobs you
                are here for rather than inferring it from a role. */}
            <button
              className="tab tab-post"
              onClick={() => setPostOpen(true)}
              aria-label="Post a request or a listing"
              aria-haspopup="dialog"
              aria-expanded={postOpen}
            >
              <span className="tab-post-fab" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </span>
              <span className="tab-label">Post</span>
            </button>

            <Link
              href="/roommates"
              className="tab"
              onClick={() => { setPostOpen(false); setMobileOpen(false) }}
              aria-current={activeTab === 'room' ? 'page' : undefined}
            >
              <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              <span className="tab-label">Roommates</span>
            </Link>

            {/* Account opens the drawer, which carries the role-aware portal
                links, the reading menu and sign-in/out. There is no separate
                hamburger on a phone any more — one door, not two. */}
            <button
              className="tab"
              onClick={() => setMobileOpen(o => !o)}
              aria-label={user ? 'Account menu' : 'Sign in'}
              aria-expanded={mobileOpen}
              aria-controls="mob-drawer"
            >
              {user ? (
                <span className="tab-avatar" aria-hidden="true">
                  {user.avatarUrl
                    ? <img src={user.avatarUrl} alt="" />
                    : getInitials(user.email, user.fullName)}
                </span>
              ) : (
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
              )}
              <span className="tab-label">{user ? 'Account' : 'Sign in'}</span>
            </button>
          </nav>
        </>
      )}

      {/* ── POST SHEET ──────────────────────────────────────────── */}
      {/* The two audiences, named. A student-landlord is both, so neither is
          hidden behind the other and neither is guessed from `profiles.role`. */}
      {postOpen && (
        <>
          <div className="sheet-backdrop" onClick={() => setPostOpen(false)} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label="What would you like to post?">
            <div className="sheet-handle" />
            <div className="sheet-title">What brings you here?</div>

            <Link href="/looking" className="sheet-opt" onClick={() => setPostOpen(false)}>
              <span className="sheet-opt-icon" style={{ background: 'rgba(140,29,64,0.08)' }}>🔎</span>
              <span>
                <span className="sheet-opt-title" style={{ display: 'block' }}>I need a place</span>
                <span className="sheet-opt-sub" style={{ display: 'block' }}>
                  Tell us what you want and get matched
                </span>
              </span>
              <span className="sheet-opt-arrow" aria-hidden="true">›</span>
            </Link>

            <Link href="/list-your-place" className="sheet-opt" onClick={() => setPostOpen(false)}>
              <span className="sheet-opt-icon" style={{ background: 'rgba(255,198,39,0.22)' }}>🔑</span>
              <span>
                <span className="sheet-opt-title" style={{ display: 'block' }}>I have a place to rent</span>
                <span className="sheet-opt-sub" style={{ display: 'block' }}>
                  List a room, a whole home, or a sublease
                </span>
              </span>
              <span className="sheet-opt-arrow" aria-hidden="true">›</span>
            </Link>

            {/* Already a host: the sheet is also the quickest way back in. */}
            {(user?.role === 'landlord' || user?.role === 'admin') && (
              <a href="/landlord/dashboard" className="sheet-opt" onClick={() => setPostOpen(false)}>
                <span className="sheet-opt-icon" style={{ background: 'var(--hh-bg-alt)' }}>⊞</span>
                <span>
                  <span className="sheet-opt-title" style={{ display: 'block' }}>My listings</span>
                  <span className="sheet-opt-sub" style={{ display: 'block' }}>
                    Leads, tenants and rent in the host portal
                  </span>
                </span>
                <span className="sheet-opt-arrow" aria-hidden="true">›</span>
              </a>
            )}

            <button className="sheet-cancel" onClick={() => setPostOpen(false)}>Cancel</button>
          </div>
        </>
      )}
    </>
  )
}
