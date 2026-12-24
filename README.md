# KisuMisu

**Your 20 Taka. Your Moment. Your Billboard.**

![KisuMisu — the curved LED billboard at sunset](docs/screenshot.png)

KisuMisu is a public digital billboard inside a cinematic 3D city. Visitors land on a street corner at sunset and see a curved LED screen wrapped around a glass tower. Anyone can pay **৳20 (BDT)** through bKash to replace the advertisement on it. Each new ad is reviewed by a moderator before it goes live, and then every visitor sees it at the same moment.

---

## What's inside

| Area | Implementation |
| --- | --- |
| 3D city | React Three Fiber, all geometry and textures generated in code (no third-party art). Rounded-corner hero tower, 20 surrounding buildings with procedural facades, neon signs, a distant skyline, avenues with lane markings and crosswalks, sidewalks, a plaza, instanced palms that sway, street lights with light pools, working traffic signals, and cars that stop at red lights and brake behind each other. There is a procedural sunset sky with sun and clouds, image-based lighting generated from that sky, fog, soft shadows and bloom. |
| Camera | OrbitControls with damping and inertia. Horizontal orbit is limited to ±31° and vertical tilt is clamped, zoom has a minimum and maximum, and panning is off. A safety clamp keeps the camera above the street and out of the tower. There is a cinematic fly-in, a recenter button, and framing that adapts to portrait screens. Touch drag and pinch zoom work on mobile. |
| Billboard | Custom corner-wrapping geometry (flat run, quarter arc, flat run) with arc-length UVs, so the content follows the curve without distortion. A custom LED shader draws a pixel grid that fades out when the pixels get too small to see (no moiré), a glass sheen and a scanline transition between ads. It sits in a metal frame with amber accent lines and a neon KisuMisu crown sign. |
| Media | Images are loaded as textures. Video plays through an HTML5 `<video>` element fed into a Three.js `VideoTexture` (muted, inline, autoplay, with a retry on the first tap if autoplay is blocked). The poster frame shows first, so the screen is never black while the video loads. If the video fails, the poster is used as an image. Media is cover-cropped to the 3.2:1 screen, biased slightly towards the top. Old videos and GPU resources are released when content changes. |
| Presentation | **Video:** the full video plays. At 87% of its length the picture dims and a gradient fades in. The title is revealed line by line with masked slide-ups, then the description, the custom fields one after another, the CTA (scale and fade) and the website/contact line. When the video ends, the information screen holds for the ad's configured time (3–15 s, default 6), then the video restarts. **Image:** a slow Ken Burns drift, then the same reveal, hold and outro, on a loop. |
| Timer | **Last Updated · `DD : HH : MM : SS`** has its own curved panel with its own canvas, texture and mesh, mounted under the screen and drawn last. No content phase can cover it. It counts up from `billboard_state.updated_at` in the database, corrected for the gap between the visitor's clock and the server clock. It is the same for every visitor, survives refreshes, works in any time zone, and restarts at 00 whenever an ad is published or the board is cleared. |
| Editor | Dark creative-tool panel with a live preview. You can switch between a flat preview and a 3D preview on the real billboard model, and use Replay and Jump-to-reveal. The preview includes the persistent timer. Fields: title, image/video upload, description, up to 4 custom fields (add, remove, reorder), CTA, website, contact, and info-screen duration. Uploads are checked for type (by reading the file's actual bytes, not its extension), size, video duration and resolution, and you get a warning when the aspect ratio will be cropped. There is an upload progress bar and clear errors. |
| Payments | Two modes, switchable in admin settings. **Manual:** the visitor sends ৳20 to the configured bKash number with a reference code, then submits the TrxID. The payment is stored as *pending* and an admin checks it against the bKash statement. **bKash Tokenized Checkout:** grant token → create → redirect → callback → the server executes the payment itself and records it only if bKash reports a *Completed* sale of exactly ৳20 with a matching invoice. In both modes, payment status is decided only on the server. |
| Publication | Atomic `publish_advertisement()`: it locks the billboard row, requires a verified payment, marks the old ad *superseded* and the new one *published* (a unique index allows only one), and sets `updated_at = now()`. That change is broadcast through Supabase Realtime. |
| Realtime | Every visitor subscribes to `billboard_state` with `postgres_changes`. The app re-fetches after reconnecting, when the tab regains focus and when the network comes back, and polls every 60 s as a fallback. |
| Admin (`/admin`) | Supabase Auth plus an `admin_users` allow-list. Pages: review queue with media preview, payments table (verify or reject), approve & publish, reject ad, history, remove content (also deletes the public files), live billboard view, emergency reset (requires typing `RESET`), upload limits and payment settings, and an activity log. |
| Feedback & Message Wall | Ten seconds after an ad goes live, its submitter sees an optional feedback popup, once per ad (the database decides, so refreshes and other devices count). Feedback is stored in `ad_feedback` through token-checked RPCs. The public wall (`/wall`, and the Message Wall button) shows a rating, what the person liked and an optional name, only if they allowed it **and** an admin approved it in the Feedback tab. Suggestions are never public. |
| Billboard mode | Admin → Settings → Billboard mode. **Single** (default): a new ad replaces the live one. **Rotation**: live ads take turns, person by person (a browser until login exists), each for 24 h; a new ad gets one of the next turns. The database stores the order (`rotation_state`) and every browser works out the current ad from the server clock, so all visitors see the same one. Switching to Single pauses the other ads and their time; switching back continues them. Turn lengths, hours in line and ads per person are settings; the limit is enforced in the database. |
| Google login (optional) | Admin → Settings → “Visitors sign in with Google to publish” (off by default). People design first and sign in at Publish, in a popup, so the ad stays. Limits then count per account, earlier ads from the same browser are linked, and My submissions works on every device. **Setup:** a Google Cloud OAuth client of type *Web application* with the site under *Authorized JavaScript origins* (no redirect URI, no secret); its client ID goes in the admin Settings and in Supabase → Auth → Google; turn on the *Before User Created* hook `public.hook_google_signups_only`, then allow sign-ups. The hook keeps email sign-ups closed. |
| Accessibility & performance | A screen-reader mirror of the billboard, support for `prefers-reduced-motion`, quality tiers (low/medium/high) chosen from the device and `?quality=`, automatic resolution scaling when the frame rate drops, a 2D billboard fallback when WebGL is missing, lazy-loaded editor, admin and 3D scene, and the 1 Hz timer runs outside React. |

---

## Project structure

```
viceboard/
├─ index.html                      # app shell + meta
├─ src/
│  ├─ main.tsx                     # router: "/" city, "/admin" dashboard (lazy)
│  ├─ ViceboardApp.tsx             # page composition, live data → billboard
│  ├─ billboard/                   # renderer-agnostic billboard engine
│  │  ├─ geometry.ts               # CornerPath, ribbon/cap geometry with arc-length UVs
│  │  ├─ constants.ts              # billboard dimensions, canvas sizes, fonts
│  │  ├─ presenter.ts              # media loading, video/image cycles, GSAP timelines
│  │  ├─ overlayPainter.ts         # title / description / fields / CTA typography
│  │  ├─ timerPainter.ts           # persistent "Last Updated" panel
│  │  ├─ ledMaterial.ts            # LED screen shader
│  │  └─ content.ts                # ad → content mapping, "This space is yours" screen
│  ├─ scene/                       # the 3D city
│  │  ├─ CityScene.tsx             # <Canvas>, quality, performance monitor
│  │  ├─ Atmosphere.tsx            # sky shader, sun, IBL, fog
│  │  ├─ MainBuilding.tsx          # hero tower
│  │  ├─ Billboard3D.tsx           # screen, frame, timer panel, crown sign
│  │  ├─ City.tsx                  # roads, blocks, buildings, skyline
│  │  ├─ StreetProps.tsx           # palms, street lights, signals, plaza
│  │  ├─ Traffic.tsx               # signal-aware cars
│  │  ├─ CameraRig.tsx             # constrained orbit camera + intro
│  │  ├─ Effects.tsx               # bloom
│  │  ├─ textures.ts / buildingKit.ts / layout.ts / quality.ts
│  ├─ ui/                          # HUD, Edit Banner button, editor, submissions, fallback
│  ├─ admin/                       # admin dashboard + API
│  ├─ hooks/                       # useLiveBillboard (realtime), usePresenter
│  └─ lib/                         # supabase client, API calls, server-clock timer maths
├─ supabase/
│  ├─ config.jsonc                 # local Supabase config (signups off, function JWT settings)
│  ├─ migrations/…_viceboard_schema.sql
│  ├─ functions/
│  │  ├─ _shared/                  # adRules (shared with the frontend), bkash, http, supabase
│  │  ├─ submit-ad/                # create submission + signed upload URLs, finalize
│  │  ├─ bkash-checkout/           # start a Tokenized Checkout payment
│  │  ├─ bkash-callback/           # bKash redirect target: execute + verify server-side
│  │  ├─ admin-actions/            # publish (copies media to public bucket), remove, reset
│  │  └─ tests/rules_test.ts       # Deno unit tests
│  └─ tests/                       # SQL workflow + security tests (plain PostgreSQL)
├─ scripts/create-admin.mjs        # create / promote an administrator
├─ .env.example                    # frontend env
└─ supabase/functions/.env.example # function secrets
```

---

## Requirements

- Node.js 20+ and npm
- [Supabase CLI](https://supabase.com/docs/guides/cli) (local development and deploys)
- Docker (only for running Supabase locally)
- Deno 2 (optional, for `npm run test:functions`)

## Installation

```bash
npm install
```

### Environment variables

**Frontend** (`.env.local`, copied from `.env.example`). These are public values:

| Variable | Description |
| --- | --- |
| `VITE_SUPABASE_URL` | Your project URL, e.g. `https://abcd.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | The project's anon / publishable key |

Without these, the site still runs in **offline preview** mode: the city, the "This space is yours" screen and the editor preview all work, but submissions are disabled.

**Edge Functions** (`supabase/functions/.env`, copied from `supabase/functions/.env.example`). These are server-side only:

| Variable | Required | Description |
| --- | --- | --- |
| `SITE_URL` | yes | Public site URL. bKash sends payers back here. |
| `ALLOWED_ORIGINS` | recommended | Comma-separated CORS allow-list (default `*`) |
| `IP_HASH_SALT` | recommended | Random string used to hash IPs for rate limiting |
| `MAX_SUBMISSIONS_PER_HOUR` | no | Per-IP submission limit (default 6) |
| `MAX_SUBMISSIONS_PER_HOUR_ROTATION` | no | The same limit while rotation is on (default 60) |
| `BKASH_BASE_URL` | bKash API mode | `https://tokenized.sandbox.bka.sh/v1.2.0-beta` (sandbox) or `https://tokenized.pay.bka.sh/v1.2.0-beta` |
| `BKASH_USERNAME`, `BKASH_PASSWORD`, `BKASH_APP_KEY`, `BKASH_APP_SECRET` | bKash API mode | Merchant credentials issued by bKash |

Supabase provides `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` to functions automatically. **Never** put the service role key or bKash secrets in the frontend.

## Database setup

### Hosted Supabase

```bash
supabase login
```

```bash
supabase link --project-ref <your-project-ref>
```

```bash
supabase db push
```

```bash
supabase secrets set --env-file supabase/functions/.env
```

```bash
supabase functions deploy submit-ad --no-verify-jwt
```

```bash
supabase functions deploy bkash-checkout --no-verify-jwt
```

```bash
supabase functions deploy bkash-callback --no-verify-jwt
```

```bash
supabase functions deploy admin-actions --no-verify-jwt
```

The functions check their callers themselves: submission tokens, an admin JWT matched against `admin_users`, and server-side bKash execution. The bKash callback is a plain browser redirect, so it has to work without a JWT.

The migration creates the tables, constraints, indexes, RLS policies, RPC functions, the Realtime publication entry and the two storage buckets:

- `ad-submissions` (private): uploads arrive here through signed upload URLs.
- `ad-live` (public): only `admin-actions` writes here, when an ad is published.

Then, in the Supabase dashboard:

1. **Authentication → Providers → Email:** turn **off** "Allow new users to sign up". Admins are created with the script below.
2. **Storage → Settings:** make sure the global upload limit is at least the video limit you configure (default 40 MB; the Free plan allows 50 MB).

### Create the first administrator

```bash
SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=<service-role-key> npm run create-admin -- you@example.com 'a-strong-password' owner
```

Sign in at `/admin` → **Settings**. Choose the payment mode and enter the bKash number for manual mode. Until a number is set, visitors can submit ads but cannot pay.

### Local Supabase

```bash
supabase start
```

`supabase start` applies the migration. Then copy the printed API URL and anon key into `.env.local`, and serve the functions:

```bash
supabase functions serve --env-file supabase/functions/.env
```

## Run the app

```bash
npm run dev
```

Open http://localhost:5173. The admin dashboard is at http://localhost:5173/admin.

Production build (static files in `dist/`):

```bash
npm run build
```

```bash
npm run preview
```

Deploy `dist/` to any static host. SPA rewrites for `/admin` are included for Netlify (`public/_redirects`) and Vercel (`vercel.json`).

Useful URL flag: `?quality=low|medium|high` forces a rendering tier.

## Tests

```bash
npm run typecheck
```

```bash
npm run lint
```

```bash
npm run test:functions
```

`test:db` needs a reachable PostgreSQL server; it creates and drops a throw-away database:

```bash
npm run test:db
```

The SQL suite checks the security boundaries and the whole workflow:

- Anonymous visitors cannot insert, update, read payments or read token hashes, and cannot call admin or service functions.
- TrxID format and sender-number checks, wrong-token rejection, replay of the same TrxID across submissions, and double payment.
- Publishing is impossible without a verified payment or by a non-admin.
- Exactly one ad is published at a time, `updated_at` resets on publish, the old ad becomes superseded, and re-publishing is blocked.
- Rejected payments can be resubmitted.
- Removing the live ad and the emergency reset clear the board atomically.
- Settings changes respect their constraints, and every action is written to the audit log.

---

## Email notifications (optional)

Submitters can leave an email address in the editor. It is never shown on the billboard and only admins see it, masked (`b***@example.com`).

- **What is sent** (Bangla + English): submission received (with the private tracking link), payment confirmed, payment not verified (with the reason), ad live, ad not approved, ad removed, ad replaced by a newer one.
- **How:** status changes queue rows in `email_outbox` through database triggers, so every path (editor, bKash callback, admin dashboard) is covered. The `notify` Edge Function sends them through [Resend](https://resend.com). It is woken right after an email is queued (pg_net) and every 10 minutes by pg_cron for retries.
- **Reliability:** each email is sent at most once (unique per ad and event, plus a Resend idempotency key). Temporary errors are retried with back-off. A bad address fails and shows in the admin card with a "Send failed emails again" button. When the daily or monthly limit is reached (`EMAIL_DAILY_LIMIT`, `EMAIL_MONTHLY_LIMIT`), emails wait instead of being lost.
- **Privacy:** the tracking link is stored only until its email is sent. Addresses are deleted with abandoned submissions and erased once an ad's history passes the retention period.
- **Setup:** set `RESEND_API_KEY` as an Edge Function secret. Without it nothing is sent and emails wait in the queue. Resend's test sender `onboarding@resend.dev` only delivers to your own Resend account address. To email real visitors, verify a domain in Resend and set `EMAIL_FROM` to an address on it.

## Payment security notes

- The browser never decides that a payment succeeded. Manual TrxIDs are stored as **pending** until an admin verifies them against the bKash account. In API mode, only the server's own `execute` / `status` call to bKash can mark a payment verified, and only for a completed **৳20 BDT** sale with the matching invoice number.
- **Replay and duplicates:** a partial unique index on `transaction_id`, a unique `provider_payment_id`, and a one-active-payment-per-ad index. Callbacks are idempotent, and the price is fixed at 20 by a `CHECK` constraint.
- **Unauthorized replacement:** visitors have no write access at all. All writes go through `SECURITY DEFINER` functions with explicit checks. `publish_advertisement` can only be executed by the service role, and `admin-actions` verifies the admin first.
- Submitter tokens are random 256-bit values. Only their SHA-256 hash is stored. Submitter IPs are stored only as salted hashes, for rate limiting.

## Known limitations

- **bKash merchant credentials are not included.** API mode is fully implemented to bKash's Tokenized Checkout v1.2.0-beta flow and was tested against a local mock of those endpoints, but it has not been run against the real sandbox. Check the endpoint paths and fields against the integration guide bKash gives you with your credentials before going live. Until then, use **manual** mode.
- Manual mode depends on an admin checking each TrxID in the bKash app or merchant panel. bKash offers no public API for verifying a personal-account TrxID.
- Moderation is always manual; there is no automatic content scanning.
- Submissions are tracked on the submitter's device (`localStorage`, under "My submissions"). Clearing browser data loses the tracking link, but not the submission itself, and submitters who left an email address also have the link in their first email.
- Abandoned uploads (`awaiting_media`) are not purged automatically. A scheduled cleanup (e.g. `pg_cron`) can be added.
- The city is generated in code rather than loaded from GLB files. This keeps the download small and avoids any licensing questions, but it means stylized rather than photo-scanned realism.
- Videos must be MP4/H.264 for universal playback. Safari in Low Power Mode may block autoplay until the first tap; the poster shows until then.
