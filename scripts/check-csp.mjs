// The security policy in vercel.json only allows the inline script it knows.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
const html = readFileSync('dist/index.html', 'utf8')
const policy = readFileSync('vercel.json', 'utf8')
for (const [, code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
  const hash = `sha256-${createHash('sha256').update(code).digest('base64')}`
  if (!policy.includes(hash)) {
    console.error(`vercel.json: the inline script in index.html changed, put '${hash}' in script-src`)
    process.exit(1)
  }
}
