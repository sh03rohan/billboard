import { lazy, type ComponentType } from 'react'

/**
 * Retries a dynamic import a few times before giving up. A file can fail to
 * download on a patchy mobile connection or when the CDN briefly refuses a
 * request; without this, one failed chunk breaks the whole page.
 */
export function retryImport<T>(load: () => Promise<T>, attempts = 3, delayMs = 1200): Promise<T> {
  return load().catch((err) =>
    attempts <= 1
      ? Promise.reject(err)
      : new Promise<T>((resolve, reject) => setTimeout(() => retryImport(load, attempts - 1, delayMs * 2).then(resolve, reject), delayMs)),
  )
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyRetry<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(() => retryImport(load))
}
