/**
 * Auto-pay, from the tenant's side.
 *
 *   GET    — what the portal shows: is it on, with what, when is the next
 *            payment, when does it end.
 *   POST   — switch it on, from a SetupIntent the tenant just completed or
 *            from a PaymentIntent they ticked "save this" on while paying.
 *   DELETE — switch it off. One call, no body, no confirmation step on the
 *            server: the confirmation is the tenant pressing the button.
 *
 * ── Turning it off has to be the easy path ──────────────────────────────────
 *
 * A standing charge you cannot cancel in one action is a dark pattern, and this
 * one moves rent. So DELETE is unconditional — it never refuses because a
 * payment is in flight, never asks why, and never requires the tenant to
 * re-authenticate. It also detaches the payment method from the Customer, so
 * "off" means Stripe can no longer charge it either, not merely that a flag
 * flipped. A debit already on its way is deliberately NOT cancelled: the money
 * has left, the rent is being paid, and reversing it would leave the tenant
 * owing rent they think they have settled. The email says exactly that.
 */
import Stripe from 'stripe'
import { Resend } from 'resend'
import { createClient } from '@supabase/supabase-js'
import { NextRequest } from 'next/server'
import { stripeSecretKey } from '@/lib/stripeEnv'
import { getSiteUrl } from '@/lib/siteUrl'
import {
  resolveAutopayPayer, loadInstruction, describePaymentMethod, saveInstruction,
  enrolFromPaymentIntent,
} from '@/lib/autopayServer'
import {
  nextAutopayDate, autopaySummary, describeMethod, autopayPromise,
} from '@/lib/autopay'
import {
  buildAutopayEnrolledEmail, buildAutopayCancelledEmail,
} from '@/lib/autopayEmails'

const FROM = 'HomeHive <hello@homehive.live>'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false } },
)

async function authed(req: NextRequest) {
  const token = req.headers.get('authorization')?.replace('Bearer ', '')
  if (!token) return null
  const { data: { user }, error } = await supabaseAdmin.auth.getUser(token)
  return error || !user ? null : user
}

// ── GET: the portal's state ─────────────────────────────────────────────────

export async function GET(req: NextRequest) {
  const user = await authed(req)
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const planTenantId = req.nextUrl.searchParams.get('planTenantId')
  const { payer, block } = await resolveAutopayPayer(supabaseAdmin, user, planTenantId)

  // A tenant with no rent account, or one on two tenancies, is not an error on
  // this surface — the card simply does not offer auto-pay, and says why.
  if (block || !payer) {
    return Response.json({ eligible: false, reason: block?.error ?? 'No rent account found.', autopay: null })
  }
  if (!payer.endsOn) {
    return Response.json({
      eligible: false,
      reason: 'Your lease has no end date on file, so auto-pay can\'t be set up yet. ' +
        'Ask your landlord to add one.',
      autopay: null,
      planTenantId: payer.planTenantId,
    })
  }

  const instruction = await loadInstruction(supabaseAdmin, payer.planTenantId)
  const next = instruction ? nextAutopayDate(instruction, payer.rows) : null

  // Recent activity, so the card can show what auto-pay has actually done
  // rather than only what it promises to do.
  const { data: charges } = instruction
    ? await supabaseAdmin
        .from('autopay_charges')
        .select('due_date, charge_date, method, amount, surcharge, total, status, error, notified_at')
        .eq('autopay_id', instruction.id)
        .order('due_date', { ascending: false })
        .limit(6)
    : { data: [] }

  return Response.json({
    eligible: true,
    planTenantId: payer.planTenantId,
    propertyName: payer.propertyName,
    endsOn: payer.endsOn,
    autopay: instruction && instruction.status === 'active'
      ? {
          method: instruction.method,
          describe: describeMethod(instruction),
          brand: instruction.brand,
          last4: instruction.last4,
          bankName: instruction.bank_name,
          endsOn: instruction.ends_on,
          summary: autopaySummary(instruction, payer.rows),
          nextDueDate: next?.dueDate ?? null,
          nextChargeDate: next?.chargeDate ?? null,
          promise: next ? autopayPromise(instruction.method, next.dueDate) : null,
          consecutiveFailures: instruction.consecutive_failures,
        }
      : null,
    history: charges ?? [],
  })
}

// ── POST: switch it on ──────────────────────────────────────────────────────

/**
 * Body: { setupIntentId } | { paymentIntentId }, plus optional planTenantId.
 *
 * Two doors, one destination. The dedicated flow completes a SetupIntent; the
 * checkout tick-box rides on the PaymentIntent the tenant was already paying
 * with, which carried `setup_future_usage: 'off_session'` so its method is
 * vaulted the moment the payment succeeds. Taking the method off the payment
 * the tenant just made is what makes "use this for future rent" a single tick
 * rather than typing a card in twice.
 *
 * Neither door trusts the id. The intent is fetched from Stripe and must carry
 * this user in its own metadata, so a tenant cannot enrol against somebody
 * else's saved card by passing its id.
 */
export async function POST(req: NextRequest) {
  try {
    stripeSecretKey()
  } catch {
    return Response.json({ error: 'Online payments aren\'t switched on yet.' }, { status: 503 })
  }

  const user = await authed(req)
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const setupIntentId = typeof body.setupIntentId === 'string' ? body.setupIntentId : null
  const paymentIntentId = typeof body.paymentIntentId === 'string' ? body.paymentIntentId : null
  if (!setupIntentId && !paymentIntentId) {
    return Response.json({ error: 'Nothing to save.' }, { status: 400 })
  }

  const { payer, block } = await resolveAutopayPayer(
    supabaseAdmin, user, typeof body.planTenantId === 'string' ? body.planTenantId : null,
  )
  if (block) return Response.json({ error: block.error }, { status: block.status })
  if (!payer) return Response.json({ error: 'No rent account found for you.' }, { status: 404 })
  if (!payer.endsOn) {
    return Response.json(
      { error: 'Your lease has no end date on file, so auto-pay can\'t be set up yet.' },
      { status: 409 },
    )
  }

  const stripe = new Stripe(stripeSecretKey())

  let paymentMethodId: string | null = null
  let customerId: string | null = null

  if (setupIntentId) {
    const si = await stripe.setupIntents.retrieve(setupIntentId)
    if (si.metadata?.userId !== user.id) {
      return Response.json({ error: 'That setup isn\'t yours.' }, { status: 403 })
    }
    if (si.status !== 'succeeded') {
      // `processing` is a real ACH state: the bank account is being verified.
      // Enrolling on it would promise auto-pay against a method that may never
      // validate, so the tenant is told to wait rather than shown a lie.
      return Response.json(
        { error: 'Those details haven\'t been confirmed yet. Try again in a moment.', stripeStatus: si.status },
        { status: 409 },
      )
    }
    paymentMethodId = typeof si.payment_method === 'string' ? si.payment_method : si.payment_method?.id ?? null
    customerId = typeof si.customer === 'string' ? si.customer : si.customer?.id ?? null
  } else {
    const pi = await stripe.paymentIntents.retrieve(paymentIntentId!)
    if (pi.metadata?.type !== 'rent_payment' || pi.metadata?.userId !== user.id) {
      return Response.json({ error: 'That payment isn\'t yours.' }, { status: 403 })
    }
    // `processing` is the normal state for an ACH rent payment, and its method
    // is already vaulted — enrolling from it is correct and is the common case
    // for a tenant paying by bank transfer.
    if (pi.status !== 'succeeded' && pi.status !== 'processing') {
      return Response.json(
        { error: 'That payment hasn\'t gone through, so there\'s nothing to save yet.' },
        { status: 409 },
      )
    }

    // Delegated rather than repeated: `enrolFromPaymentIntent` is the one
    // implementation of this door, shared with /api/tenant/pay/confirm. Two
    // copies would be two chances for the enrolment email, the upsert and the
    // end-date rule to drift apart.
    const result = await enrolFromPaymentIntent(supabaseAdmin, user, pi)
    if (!result.enrolled) {
      return Response.json({ error: result.error ?? 'Couldn\'t switch auto-pay on.' }, { status: 409 })
    }
    const saved = await loadInstruction(supabaseAdmin, payer.planTenantId)
    const nextUp = saved ? nextAutopayDate(saved, payer.rows) : null
    return Response.json({
      ok: true,
      notified: true,
      autopay: saved && {
        method: saved.method,
        describe: describeMethod(saved),
        endsOn: saved.ends_on,
        summary: autopaySummary(saved, payer.rows),
        nextDueDate: nextUp?.dueDate ?? null,
        nextChargeDate: nextUp?.chargeDate ?? null,
        promise: nextUp ? autopayPromise(saved.method, nextUp.dueDate) : null,
      },
    })
  }

  if (!paymentMethodId || !customerId) {
    return Response.json(
      { error: 'Those details weren\'t saved. Try setting up auto-pay again.' },
      { status: 409 },
    )
  }

  const pm = await stripe.paymentMethods.retrieve(paymentMethodId)
  const described = describePaymentMethod(pm)

  // A method saved on a PaymentIntent is attached to the Customer by Stripe,
  // but a method collected any other way may not be. Attaching is idempotent
  // enough to just do: Stripe returns an error only if it is attached
  // elsewhere, which would mean it is not this tenant's to use.
  if (!pm.customer) {
    try {
      await stripe.paymentMethods.attach(paymentMethodId, { customer: customerId })
    } catch (e) {
      console.error('[autopay] attach failed', e)
      return Response.json({ error: 'Those details couldn\'t be saved for future payments.' }, { status: 409 })
    }
  } else if ((typeof pm.customer === 'string' ? pm.customer : pm.customer.id) !== customerId) {
    return Response.json({ error: 'Those details belong to another account.' }, { status: 403 })
  }

  const instruction = await saveInstruction(supabaseAdmin, {
    payer,
    userId: user.id,
    customerId,
    paymentMethodId,
    endsOn: payer.endsOn,
    ...described,
  })
  if (!instruction) {
    return Response.json({ error: 'Couldn\'t switch auto-pay on. Try again.' }, { status: 500 })
  }

  const next = nextAutopayDate(instruction, payer.rows)

  // Tell them it is on, with the first date. Best-effort: an instruction that
  // exists but was not announced is a real state and is reported back, never
  // rolled back — the tenant can see it on the page either way.
  let notified = false
  if (payer.email && process.env.RESEND_API_KEY) {
    const built = buildAutopayEnrolledEmail({
      tenantName: payer.name,
      propertyName: payer.propertyName,
      method: instruction,
      firstDueDate: next?.dueDate ?? null,
      endsOn: instruction.ends_on,
      siteUrl: getSiteUrl(),
    })
    try {
      const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
        from: FROM, to: payer.email, subject: built.subject, html: built.html, text: built.text,
      })
      if (error) throw new Error(error.message)
      notified = true
    } catch (e) {
      console.error('[autopay] enrolled email failed', e)
    }
  }

  return Response.json({
    ok: true,
    notified,
    autopay: {
      method: instruction.method,
      describe: describeMethod(instruction),
      endsOn: instruction.ends_on,
      summary: autopaySummary(instruction, payer.rows),
      nextDueDate: next?.dueDate ?? null,
      nextChargeDate: next?.chargeDate ?? null,
      promise: next ? autopayPromise(instruction.method, next.dueDate) : null,
    },
  })
}

// ── DELETE: switch it off ───────────────────────────────────────────────────

export async function DELETE(req: NextRequest) {
  const user = await authed(req)
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const planTenantId = req.nextUrl.searchParams.get('planTenantId')
  const { payer, block } = await resolveAutopayPayer(supabaseAdmin, user, planTenantId)
  if (block) return Response.json({ error: block.error }, { status: block.status })
  if (!payer) return Response.json({ error: 'No rent account found for you.' }, { status: 404 })

  const instruction = await loadInstruction(supabaseAdmin, payer.planTenantId)
  if (!instruction || instruction.status !== 'active') {
    // Already off. Reported as success, because the tenant asked for it to be
    // off and it is — a 404 here reads as "your cancellation failed".
    return Response.json({ ok: true, alreadyOff: true })
  }

  // Flip the flag first. If the Stripe detach below fails, auto-pay is still
  // off and the cron — which reads `status` — will not charge. The opposite
  // order would leave a window where the card is gone but the instruction still
  // looks live, and every run in that window raises a failed charge and emails
  // the tenant about it.
  const { error: updErr } = await supabaseAdmin
    .from('tenant_autopay')
    .update({
      status: 'cancelled',
      cancelled_at: new Date().toISOString(),
      cancelled_by: 'tenant',
    })
    .eq('id', instruction.id)

  if (updErr) {
    console.error('[autopay] cancel failed', updErr.message)
    return Response.json({ error: 'Couldn\'t switch auto-pay off. Try again.' }, { status: 500 })
  }

  // "Off" should mean Stripe cannot charge it either, not just that a flag
  // flipped. Best-effort — the instruction is already cancelled above, so a
  // failure here cannot result in a charge.
  try {
    await new Stripe(stripeSecretKey()).paymentMethods.detach(instruction.stripe_payment_method_id)
  } catch (e) {
    console.error('[autopay] detach failed (instruction already cancelled)', e)
  }

  // The next rent they now owe by hand. Computed before the email so the email
  // can name it — "your rent is yours again" is only actionable with a date.
  const today = new Date().toISOString().slice(0, 10)
  const nextDue = payer.rows
    .filter(r => r.status !== 'voided' && r.status !== 'paid' && r.due_date >= today)
    .map(r => r.due_date)
    .sort()[0] ?? null

  let notified = false
  if (payer.email && process.env.RESEND_API_KEY) {
    const built = buildAutopayCancelledEmail({
      tenantName: payer.name,
      propertyName: payer.propertyName,
      method: instruction,
      by: 'tenant',
      nextDueDate: nextDue,
      siteUrl: getSiteUrl(),
    })
    try {
      const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
        from: FROM, to: payer.email, subject: built.subject, html: built.html, text: built.text,
      })
      if (error) throw new Error(error.message)
      notified = true
    } catch (e) {
      console.error('[autopay] cancelled email failed', e)
    }
  }

  return Response.json({
    ok: true,
    notified,
    nextDueDate: nextDue,
    // Said out loud so the UI can repeat it: cancelling does not claw back a
    // debit that is already clearing.
    inFlightUntouched: true,
  })
}
