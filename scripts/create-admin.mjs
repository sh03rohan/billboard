#!/usr/bin/env node
// Creates (or promotes) a VICEBOARD administrator.
//
//   SUPABASE_URL=https://<project>.supabase.co \
//   SUPABASE_SERVICE_ROLE_KEY=<service role key> \
//   node scripts/create-admin.mjs admin@example.com 'a-strong-password' [owner|moderator]
//
// Run it from a trusted machine only: it uses the service role key, which
// must never be shipped to browsers.
import { createClient } from '@supabase/supabase-js'

const [email, password, role = 'owner'] = process.argv.slice(2)
const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key || !email || !password) {
  console.error('Usage: SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/create-admin.mjs <email> <password> [owner|moderator]')
  process.exit(1)
}
if (!['owner', 'moderator'].includes(role)) {
  console.error('role must be owner or moderator')
  process.exit(1)
}

const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

let userId
const created = await sb.auth.admin.createUser({ email, password, email_confirm: true })
if (created.error) {
  // already exists? look it up
  const { data, error } = await sb.auth.admin.listUsers({ page: 1, perPage: 1000 })
  if (error) throw error
  const existing = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase())
  if (!existing) throw created.error
  userId = existing.id
  console.log(`User ${email} already exists; promoting to ${role}.`)
} else {
  userId = created.data.user.id
  console.log(`Created user ${email}.`)
}

const { error } = await sb.from('admin_users').upsert({ user_id: userId, role }, { onConflict: 'user_id' })
if (error) throw error
console.log(`✔ ${email} is now a VICEBOARD ${role}. Sign in at /admin.`)
