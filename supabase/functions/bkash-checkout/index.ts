// bkash-checkout — starts an official bKash Tokenized Checkout payment for a
// submission (only when app_settings.payment_mode = 'bkash_api').
//
// POST { advertisement_id, submission_token } -> { bkash_url }
//
// The browser is redirected to bKash; bKash redirects back to bkash-callback,
// which executes and verifies the payment server-side.
import { handle, json, readJson, HttpError, assertUuid, requireEnv } from '../_shared/http.ts'
import { serviceClient, loadSettings, loadOwnedSubmission } from '../_shared/supabase.ts'
import { bkashConfig, createPayment, queryPayment, isCompletedSale } from '../_shared/bkash.ts'

Deno.serve(
  handle(async (req) => {
    const body = await readJson<{ advertisement_id: string; submission_token: string }>(req)
    const adId = assertUuid(body.advertisement_id, 'advertisement id')
    const ad = await loadOwnedSubmission(adId, body.submission_token)
    const settings = await loadSettings()
    if (settings.payment_mode !== 'bkash_api') throw new HttpError(409, 'Online bKash checkout is not enabled.')
    const cfg = bkashConfig()
    if (!cfg) throw new HttpError(503, 'bKash merchant credentials are not configured on the server.')
    if (ad.status !== 'pending_payment') throw new HttpError(409, `Submission is ${ad.status}, not awaiting payment.`)

    const db = serviceClient()

    // An abandoned earlier checkout may still hold the "one active payment"
    // slot. Ask bKash what happened to it before releasing it.
    const { data: open } = await db
      .from('payments')
      .select('*')
      .eq('advertisement_id', adId)
      .eq('payment_status', 'pending')
      .eq('provider', 'bkash_api')
    for (const p of open ?? []) {
      if (!p.provider_payment_id) continue
      const status = await queryPayment(cfg, p.provider_payment_id).catch(() => null)
      if (status && isCompletedSale(status, p.verification_data?.invoice ?? '')) {
        await db.rpc('record_bkash_api_payment', {
          p_ad_id: adId,
          p_payment_id: p.provider_payment_id,
          p_trx_id: status.trxID,
          p_amount: Number(status.amount),
          p_raw: status,
        })
        throw new HttpError(409, 'This submission has already been paid.')
      }
      await db
        .from('payments')
        .update({ payment_status: 'failed', verification_data: { ...p.verification_data, abandoned: status } })
        .eq('id', p.id)
    }

    const invoice = `${ad.reference_code}-${Date.now().toString(36).toUpperCase()}`
    const callbackURL = `${requireEnv('SUPABASE_URL')}/functions/v1/bkash-callback`
    const created = await createPayment(cfg, {
      amount: '20',
      invoice,
      callbackURL,
      payerReference: ad.reference_code,
    })
    if (!created.paymentID || !created.bkashURL) {
      throw new HttpError(502, `bKash could not create the payment: ${created.statusMessage ?? 'unknown error'}`)
    }

    const { error } = await db.from('payments').insert({
      advertisement_id: adId,
      amount: 20,
      currency: 'BDT',
      provider: 'bkash_api',
      provider_payment_id: created.paymentID,
      payment_status: 'pending',
      verification_data: { invoice, create: created },
    })
    if (error) {
      console.error(error)
      throw new HttpError(409, 'A payment is already in progress for this submission.')
    }

    return json(req, { bkash_url: created.bkashURL })
  }),
)
