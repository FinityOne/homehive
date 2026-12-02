import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { billingToday } from '@/lib/rentPayments'

export async function GET() {
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (cs) => cs.forEach(({ name, value, options }) => cookieStore.set(name, value, options)),
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ count: 0 })

  const { data: plans } = await supabase
    .from('payment_plans')
    .select('id')
    .eq('owner_id', user.id)

  if (!plans || plans.length === 0) return NextResponse.json({ count: 0 })

  const today = billingToday()
  const { count } = await supabase
    .from('scheduled_payments')
    .select('id', { count: 'exact', head: true })
    .in('plan_id', plans.map((p: { id: string }) => p.id))
    // 'partial' belongs here as much as 'pending' does: a month the tenant
    // part paid is still a month with rent outstanding, and the whole point of
    // the flexible payment flow is that a tenant may send $300 toward $795. A
    // `pending`-only count made that month vanish from the landlord's overdue
    // badge the moment any money arrived, which is the opposite of what
    // happened.
    .in('status', ['pending', 'partial'])
    .lt('due_date', today)

  return NextResponse.json({ count: count ?? 0 })
}
