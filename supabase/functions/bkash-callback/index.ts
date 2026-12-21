// bkash-callback — bKash redirects the payer's browser here after checkout:
//   GET /functions/v1/bkash-callback?paymentID=...&status=success|failure|cancel
//
// The query string is NOT trusted. Success is only recorded after this
// function executes the payment with bKash (server-to-server) and bKash
// reports a completed 20 BDT sale. The payer is then redirected back to the
// site; the advertisement still needs admin approval before it goes live.
import { requireEnv } from '../_shared/http.ts'
import { serviceClient } from '../_shared/supabase.ts'
import { bkashConfig, executePayment, queryPayment, isCompletedSale } from '../_shared/bkash.ts'

function redirect(result: string, adId?: string): Response {
  const site = (Deno.env.get('SITE_URL') ?? '/').replace(/\/+$/, '')
  const url = new URL(`${site}/`)
  url.searchParams.set('payment', result)
  if (adId) url.searchParams.set('ad', adId)
  return new Response(null, { status: 303, headers: { Location: url.toString(), 'Cache-Control': 'no-store' } })
}

Deno.serve(async (req) => {
  try {
    requireEnv('SUPABASE_URL')
    const params = new URL(req.url).searchParams
    const paymentID = params.get('paymentID') ?? ''
    const status = params.get('status') ?? ''
    if (!/^[A-Za-z0-9_-]{6,80}$/.test(paymentID)) return redirect('failed')

    const db = serviceClient()
    const { data: payment } = await db
      .from('payments')
      .select('*')
      .eq('provider_payment_id', paymentID)
      .eq('provider', 'bkash_api')
      .maybeSingle()
    if (!payment) return redirect('failed')
    const adId: string = payment.advertisement_id

    if (payment.payment_status === 'verified') return redirect('success', adId)
    if (payment.payment_status !== 'pending') return redirect('failed', adId)

    if (status !== 'success') {
      await db
        .from('payments')
        .update({ payment_status: 'failed', verification_data: { ...payment.verification_data, callback_status: status } })
        .eq('id', payment.id)
      return redirect(status === 'cancel' ? 'cancelled' : 'failed', adId)
    }

    const cfg = bkashConfig()
    if (!cfg) return redirect('failed', adId)

    const invoice: string = payment.verification_data?.invoice ?? ''
    let result = await executePayment(cfg, paymentID).catch((e) => {
      console.error('execute failed', e)
      return null
    })
    // Execute is not idempotent (e.g. a refreshed callback): fall back to a status query.
    if (!result || !isCompletedSale(result, invoice)) {
      result = await queryPayment(cfg, paymentID).catch(() => result)
    }

    if (result && isCompletedSale(result, invoice)) {
      const { error } = await db.rpc('record_bkash_api_payment', {
        p_ad_id: adId,
        p_payment_id: paymentID,
        p_trx_id: result.trxID,
        p_amount: Number(result.amount),
        p_raw: result,
      })
      if (error) {
        console.error('record payment failed', error)
        return redirect('failed', adId)
      }
      return redirect('success', adId)
    }

    await db
      .from('payments')
      .update({ payment_status: 'failed', verification_data: { ...payment.verification_data, execute: result } })
      .eq('id', payment.id)
    return redirect('failed', adId)
  } catch (err) {
    console.error(err)
    return redirect('failed')
  }
})
