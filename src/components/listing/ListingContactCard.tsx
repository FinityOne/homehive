'use client'

// The one card that names who owns a listing.
//
// Both reads of `/homes/<slug>` render this, from the same resolved contact,
// so the immersive scroll and the conventional page can never name different
// people — and neither can name a person the listing does not belong to.
//
// Styled inline rather than through a class, because it renders inside two
// different stylesheets (the conventional page and the immersive outro) and a
// `<style jsx>` block in either file would not reach the other.

import type { ListingContact } from '@/lib/listingContact'

export default function ListingContactCard({
  contact,
}: {
  contact: ListingContact | null
}) {
  // Nothing renders until the owner is known. An empty slot is better than a
  // placeholder a renter would read as the answer.
  if (!contact) return null

  return (
    <div
      style={{
        background: '#fff',
        border: '1px solid #E6DCD7',
        borderRadius: '12px',
        padding: '12px 16px',
        marginBottom: '10px',
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
      }}
    >
      {contact.avatarUrl ? (
        <img
          src={contact.avatarUrl}
          alt={contact.firstName ?? ''}
          style={{
            width: '40px', height: '40px', borderRadius: '50%', objectFit: 'cover',
            flexShrink: 0, border: '2px solid #E6DCD7',
          }}
        />
      ) : (
        <div
          style={{
            width: '40px', height: '40px', borderRadius: '50%',
            background: contact.source === 'owner' ? 'var(--hh-primary)' : 'var(--hh-accent)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: contact.source === 'owner' ? '16px' : '18px',
            fontWeight: 700,
            color: contact.source === 'owner' ? '#fff' : 'var(--hh-ink-900)',
            flexShrink: 0,
          }}
        >
          {contact.firstName ? contact.firstName[0].toUpperCase() : '🏠'}
        </div>
      )}
      <div>
        <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--hh-text)' }}>
          {contact.label}
        </div>
        <div
          style={{
            fontSize: '11px',
            color: 'var(--hh-text-muted)',
            marginTop: '1px',
          }}
        >
          {contact.note}
        </div>
      </div>
    </div>
  )
}
