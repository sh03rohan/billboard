// bKash Tokenized Checkout (v1.2.0-beta) client.
//
// Required secrets (set with `supabase secrets set`):
//   BKASH_BASE_URL    sandbox:    https://tokenized.sandbox.bka.sh/v1.2.0-beta
//                     production: https://tokenized.pay.bka.sh/v1.2.0-beta
//   BKASH_USERNAME, BKASH_PASSWORD, BKASH_APP_KEY, BKASH_APP_SECRET
//
// Endpoints used: /tokenized/checkout/token/grant, /create, /execute,
// /payment/status. Verify against the merchant integration guide bKash gives
// you with your credentials before going live.
import { HttpError } from './http.ts'

export interface BkashConfig {
  baseUrl: string
  username: string
  password: string
  appKey: string
  appSecret: string
}

export function bkashConfig(): BkashConfig | null {
  const baseUrl = Deno.env.get('BKASH_BASE_URL')
  const username = Deno.env.get('BKASH_USERNAME')
  const password = Deno.env.get('BKASH_PASSWORD')
  const appKey = Deno.env.get('BKASH_APP_KEY')
  const appSecret = Deno.env.get('BKASH_APP_SECRET')
  if (!baseUrl || !username || !password || !appKey || !appSecret) return null
  return { baseUrl: baseUrl.replace(/\/+$/, ''), username, password, appKey, appSecret }
}

let cachedToken: { token: string; expires: number } | null = null

async function post<T>(url: string, headers: Record<string, string>, body: unknown): Promise<T> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 20_000)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    })
    const text = await res.text()
    let data: unknown
    try {
      data = JSON.parse(text)
    } catch {
      throw new HttpError(502, 'bKash returned an invalid response.')
    }
    if (!res.ok) throw new HttpError(502, 'bKash request failed.', data)
    return data as T
  } finally {
    clearTimeout(timer)
  }
}

export async function grantToken(cfg: BkashConfig): Promise<string> {
  if (cachedToken && cachedToken.expires > Date.now() + 60_000) return cachedToken.token
  const data = await post<{ id_token?: string; expires_in?: number; statusMessage?: string }>(
    `${cfg.baseUrl}/tokenized/checkout/token/grant`,
    { username: cfg.username, password: cfg.password },
    { app_key: cfg.appKey, app_secret: cfg.appSecret },
  )
  if (!data.id_token) throw new HttpError(502, `bKash token grant failed: ${data.statusMessage ?? 'unknown error'}`)
  cachedToken = { token: data.id_token, expires: Date.now() + (data.expires_in ?? 3600) * 1000 }
  return data.id_token
}

function authHeaders(cfg: BkashConfig, token: string) {
  return { Authorization: token, 'X-APP-Key': cfg.appKey }
}

export interface CreatePaymentResult {
  paymentID?: string
  bkashURL?: string
  statusCode?: string
  statusMessage?: string
}

export async function createPayment(
  cfg: BkashConfig,
  opts: { amount: string; invoice: string; callbackURL: string; payerReference: string },
): Promise<CreatePaymentResult> {
  const token = await grantToken(cfg)
  return post<CreatePaymentResult>(`${cfg.baseUrl}/tokenized/checkout/create`, authHeaders(cfg, token), {
    mode: '0011',
    payerReference: opts.payerReference,
    callbackURL: opts.callbackURL,
    amount: opts.amount,
    currency: 'BDT',
    intent: 'sale',
    merchantInvoiceNumber: opts.invoice,
  })
}

export interface PaymentResult {
  paymentID?: string
  trxID?: string
  transactionStatus?: string
  amount?: string
  currency?: string
  intent?: string
  merchantInvoiceNumber?: string
  statusCode?: string
  statusMessage?: string
}

export async function executePayment(cfg: BkashConfig, paymentID: string): Promise<PaymentResult> {
  const token = await grantToken(cfg)
  return post<PaymentResult>(`${cfg.baseUrl}/tokenized/checkout/execute`, authHeaders(cfg, token), { paymentID })
}

export async function queryPayment(cfg: BkashConfig, paymentID: string): Promise<PaymentResult> {
  const token = await grantToken(cfg)
  return post<PaymentResult>(`${cfg.baseUrl}/tokenized/checkout/payment/status`, authHeaders(cfg, token), {
    paymentID,
  })
}

/** A payment counts as paid only if bKash itself reports a completed 20 BDT sale. */
export function isCompletedSale(r: PaymentResult, expectedInvoice: string): boolean {
  return (
    r.transactionStatus === 'Completed' &&
    !!r.trxID &&
    Number(r.amount) === 20 &&
    (r.currency ?? 'BDT') === 'BDT' &&
    (!r.merchantInvoiceNumber || r.merchantInvoiceNumber === expectedInvoice)
  )
}
