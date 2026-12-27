/**
 * The bits the payments page and its lazy chart chunk both need.
 *
 * They live apart from both so that importing a label does not drag d3 back
 * into the page's own bundle — which is the whole reason the charts were moved
 * out in the first place.
 */

import { PLAN_CHART_COLORS, planShortName } from '@/lib/landlordPlans'

export type MonthlyRevenue = { month: string; revenue: number; newSubs: number }
export type PlanTypeBreakdown = { plan_type: string; active: number; total: number }

/** Every tier we sell, plus the retired types, labelled the same way everywhere. */
export const planLabel = (planType: string) =>
  planType === 'free' ? 'Free' : planShortName(planType)

export const planColor = (planType: string) => PLAN_CHART_COLORS[planType] ?? '#8e8e93'

export function fmtMonth(m: string) {
  const [y, mo] = m.split('-')
  return new Date(+y, +mo - 1).toLocaleDateString('en-US', { month: 'short', year: '2-digit' })
}
