/*
 * Every article body, keyed by slug.
 *
 * One article = one entry here + one row in ../articles.ts. The slug is the
 * join, and `verify:blog` fails the build if either side is missing its pair,
 * so an article can never ship as a card linking to an empty page.
 */

import type { ArticleBody } from './types'
import { LEGACY_BODIES } from './legacy'
import { SEASONAL_BODIES } from './seasonal'
import { FALL_2027_BODIES } from './fall2027'
import { RENTERS_MONEY_BODIES } from './rentersMoney'
import { RENTERS_PLACES_BODIES } from './rentersPlaces'
import { RENTERS_SITUATIONS_BODIES } from './rentersSituations'
import { RENTERS_PROCESS_BODIES } from './rentersProcess'
import { SUBLEASING_A_BODIES } from './subleasingA'
import { SUBLEASING_B_BODIES } from './subleasingB'
import { AGENTS_A_BODIES } from './agentsA'
import { AGENTS_B_BODIES } from './agentsB'
import { FREE_LISTINGS_BODIES } from './freeListings'
import { NEW_YEAR_2027_BODIES } from './newYear2027'

export type { ArticleBody, Block } from './types'

export const ARTICLE_BODIES: Record<string, ArticleBody> = {
  ...LEGACY_BODIES,
  ...SEASONAL_BODIES,
  ...FALL_2027_BODIES,
  ...RENTERS_MONEY_BODIES,
  ...RENTERS_PLACES_BODIES,
  ...RENTERS_SITUATIONS_BODIES,
  ...RENTERS_PROCESS_BODIES,
  ...SUBLEASING_A_BODIES,
  ...SUBLEASING_B_BODIES,
  ...AGENTS_A_BODIES,
  ...AGENTS_B_BODIES,
  ...FREE_LISTINGS_BODIES,
  ...NEW_YEAR_2027_BODIES,
}

/**
 * `homehive-rated-number-one-asu-platform` is the one article with a bespoke
 * hand-built layout rather than a block body, so it is routed to its own
 * component and is deliberately absent from ARTICLE_BODIES.
 */
export const BESPOKE_SLUGS = new Set(['homehive-rated-number-one-asu-platform'])
