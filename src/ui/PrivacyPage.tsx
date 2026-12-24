import { useEffect, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="space-y-2">
    <h2 className="pt-4 text-lg font-extrabold text-white">{title}</h2>
    {children}
  </section>
)
const List = ({ items }: { items: ReactNode[] }) => (
  <ul className="list-disc space-y-1.5 pl-5">
    {items.map((x, i) => (
      <li key={i}>{x}</li>
    ))}
  </ul>
)

/** /privacy — what the site stores. Keep it in step with what the code does. */
export default function PrivacyPage() {
  useEffect(() => {
    document.title = 'Privacy · KisuMisu'
  }, [])
  return (
    <main className="min-h-full bg-[radial-gradient(ellipse_at_top,#3a1a2a_0%,#0b0610_60%)] px-4 py-8 sm:py-14">
      <div className="mx-auto max-w-2xl space-y-3 text-sm leading-relaxed text-white/75">
        <Link to="/" className="font-display text-3xl tracking-[0.06em] text-white">
          Kisu<span className="text-ember-400">Misu</span>
        </Link>
        <h1 className="pt-3 text-2xl font-extrabold text-white">Privacy policy</h1>
        <p className="text-xs text-white/50">Last updated 24 December 2026</p>
        <p>KisuMisu is a 3D city with one public billboard that anyone can put an ad on. This page says what we store when you use it, and why.</p>

        <Part title="If you only look around">
          <p>You need no account. We count visits with Vercel Web Analytics, which uses no cookies. Our hosting providers see your IP address, as with any website.</p>
        </Part>

        <Part title="If you put up an ad">
          <List
            items={[
              <>Your ad: its text, image or video, link and any contact details you add. <b className="text-white">These are public</b> while the ad is on the billboard.</>,
              'Your email address, only if you give one to get updates about your ad.',
              'A scrambled (hashed) form of your IP address and of a random number kept in your browser. They limit how many ads one person can send.',
              'For paid ads: the bKash transaction ID and the number you paid from, to check the payment.',
              'Feedback you choose to write. It is shown on the Message Wall only if you allow it and we approve it.',
            ]}
          />
        </Part>

        <Part title="If you sign in with Google">
          <p>
            Google gives us your name, email address, profile picture link and Google account number. We use them only to sign you in, to know which ads are yours, and to limit
            ads per person. We never see your Google password, we ask for no other Google data, and we do not show these details on the billboard, sell them, or use them for advertising.
          </p>
        </Part>

        <Part title="In your browser">
          <p>Your browser remembers the ad you are making until you send or close it, your own ads with their private tracking links, the random number mentioned above, whether we already asked you for feedback, and your sign-in. Clearing the site’s data removes all of it.</p>
        </Part>

        <Part title="Who helps us run the site">
          <List
            items={[
              'Supabase: database, files and sign-in.',
              'Vercel: hosting and visit counts.',
              'Cloudflare Turnstile: checks that a person, not a bot, is sending an ad.',
              'Resend: sends the emails, if you asked for them.',
              'Google: only if you sign in with it.',
            ]}
          />
          <p>They receive only what they need for that job.</p>
        </Part>

        <Part title="How long we keep it">
          <p>
            The files of an ad that is no longer on the billboard, and the email address given with it, are normally deleted automatically after about 30 days. The ad’s text and dates stay in our records.
            Your account details stay until your account is deleted. Deleting an account does not take down its ads by itself.
          </p>
        </Part>

        <p className="pt-6">
          <Link to="/" className="btn-primary">See the billboard</Link>
        </p>
      </div>
    </main>
  )
}
