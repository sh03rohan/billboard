import '@fontsource/anton/400.css'
import '@fontsource-variable/manrope'
import '@fontsource-variable/jetbrains-mono'
import '@fontsource/hind-siliguri/bengali-600.css'
import '@fontsource/hind-siliguri/bengali-700.css'

let ready: Promise<void> | null = null

/** Resolves once the billboard's canvas fonts are usable (or after a timeout). */
export function fontsReady(): Promise<void> {
  if (!ready) {
    const loads = [
      '400 100px "Anton"',
      '600 30px "Manrope Variable"',
      '800 30px "Manrope Variable"',
      '800 90px "JetBrains Mono Variable"',
      '600 30px "Hind Siliguri"',
    ].map((f) => document.fonts.load(f).catch(() => []))
    ready = Promise.race([
      Promise.all(loads).then(() => undefined),
      new Promise<void>((r) => setTimeout(r, 4000)),
    ])
  }
  return ready
}
