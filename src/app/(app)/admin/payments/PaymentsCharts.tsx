'use client'

/**
 * The payments page's two d3 charts.
 *
 * They live in their own module for the same reason the overview's four do:
 * `d3` is the single largest dependency the admin portal can pull, and nothing
 * above the fold of /admin/payments needs it. The page loads this with
 * `next/dynamic`, so the KPI tiles paint on the first frame and the charts
 * arrive behind them — and the three tabs that have no chart at all never pay
 * for d3 once.
 *
 * The drawing code is unchanged from when it lived in page.tsx.
 */

import { useEffect, useRef } from 'react'
import * as d3 from 'd3'
import { fmtMonth, planColor, planLabel, type MonthlyRevenue, type PlanTypeBreakdown } from './paymentsShared'

// ─── D3: REVENUE CHART ───────────────────────────────────────────────────────
export function RevenueChart({ data }: { data: MonthlyRevenue[] }) {
  const svgRef = useRef<SVGSVGElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!svgRef.current || !containerRef.current || data.length === 0) return
    const draw = () => {
      const svg = d3.select(svgRef.current!); svg.selectAll('*').remove()
      const W0 = containerRef.current!.clientWidth || 600
      const height = 200, margin = { top: 16, right: 16, bottom: 36, left: 52 }
      const W = W0 - margin.left - margin.right, H = height - margin.top - margin.bottom
      const g = svg.attr('width', W0).attr('height', height).append('g').attr('transform', `translate(${margin.left},${margin.top})`)
      const x = d3.scaleBand().domain(data.map(d => d.month)).range([0, W]).padding(0.28)
      const maxY = Math.max(d3.max(data, d => d.revenue) ?? 1, 1)
      const y = d3.scaleLinear().domain([0, maxY]).nice().range([H, 0])

      // Grid lines
      g.append('g').call(d3.axisLeft(y).ticks(5).tickSize(-W).tickFormat(() => ''))
        .call(gg => { gg.select('.domain').remove(); gg.selectAll('line').attr('stroke', '#e5e5ea').attr('stroke-dasharray', '3,3') })

      // Bars
      g.selectAll('.bar').data(data).join('rect').attr('class', 'bar')
        .attr('x', d => x(d.month) ?? 0).attr('y', d => y(d.revenue))
        .attr('width', x.bandwidth()).attr('height', d => Math.max(0, H - y(d.revenue)))
        .attr('fill', d => d.revenue > 0 ? '#146b7d' : '#eceeef').attr('rx', 3).attr('opacity', 0.85)

      // X axis
      g.append('g').attr('transform', `translate(0,${H})`).call(
        d3.axisBottom(x)
          .tickValues(data.filter((_, i) => i % 2 === 0 || i === data.length - 1).map(d => d.month))
          .tickFormat(d => fmtMonth(d as string))
      ).call(gg => {
        gg.select('.domain').attr('stroke', '#e5e5ea')
        gg.selectAll('line').attr('stroke', '#e5e5ea')
        gg.selectAll('text').attr('fill', '#8e8e93').style('font-size', '10px').style('font-family', 'DM Sans, sans-serif')
      })

      // Y axis
      g.append('g').call(d3.axisLeft(y).ticks(5).tickFormat(v => `$${+v >= 1000 ? `${(+v / 1000).toFixed(1)}k` : v}`))
        .call(gg => {
          gg.select('.domain').remove(); gg.selectAll('line').remove()
          gg.selectAll('text').attr('fill', '#8e8e93').style('font-size', '10px').style('font-family', 'DM Sans, sans-serif')
        })
    }
    draw()
    const ro = new ResizeObserver(draw); ro.observe(containerRef.current!); return () => ro.disconnect()
  }, [data])

  return <div ref={containerRef}><svg ref={svgRef} style={{ display: 'block' }} /></div>
}

// ─── D3: PLAN DONUT ──────────────────────────────────────────────────────────
export function PlanDonut({ data }: { data: PlanTypeBreakdown[] }) {
  const svgRef = useRef<SVGSVGElement>(null)
  const active = data.filter(d => d.active > 0)
  const total = active.reduce((s, d) => s + d.active, 0)

  useEffect(() => {
    if (!svgRef.current) return
    const svg = d3.select(svgRef.current); svg.selectAll('*').remove()
    if (total === 0) return
    const size = 140, r = size / 2 - 6, innerR = r * 0.54
    svg.attr('width', size).attr('height', size)
    const g = svg.append('g').attr('transform', `translate(${size / 2},${size / 2})`)
    const pie = d3.pie<PlanTypeBreakdown>().value(d => d.active).sort(null)
    const arc = d3.arc<d3.PieArcDatum<PlanTypeBreakdown>>().innerRadius(innerR).outerRadius(r)
    g.selectAll('path').data(pie(active)).join('path')
      .attr('d', arc).attr('fill', d => planColor(d.data.plan_type))
      .attr('stroke', '#ffffff').attr('stroke-width', 2)
    g.append('text').attr('text-anchor', 'middle').attr('dy', '-0.15em')
      .style('font-family', 'DM Sans, sans-serif').style('font-size', '22px').style('font-weight', '700').style('fill', '#1d1d1f').text(total)
    g.append('text').attr('text-anchor', 'middle').attr('dy', '1.2em')
      .style('font-family', 'DM Sans, sans-serif').style('font-size', '9px').style('fill', '#8e8e93').style('text-transform', 'uppercase').style('letter-spacing', '0.6px').text('active plans')
  }, [active, total])

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
      <svg ref={svgRef} style={{ display: 'block', flexShrink: 0 }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {data.map(d => (
          <div key={d.plan_type} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 8, height: 8, borderRadius: '50%', background: planColor(d.plan_type), flexShrink: 0 }} />
            <span style={{ fontSize: 12, color: '#6e6e73', fontFamily: 'DM Sans, sans-serif', minWidth: 70 }}>{planLabel(d.plan_type)}</span>
            <span style={{ fontSize: 13, fontWeight: 700, color: '#1d1d1f', fontFamily: 'DM Sans, sans-serif' }}>{d.active}</span>
            {d.total !== d.active && <span style={{ fontSize: 10, color: '#a1a1a6', fontFamily: 'DM Sans, sans-serif' }}>/ {d.total}</span>}
          </div>
        ))}
      </div>
    </div>
  )
}
