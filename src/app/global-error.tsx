'use client'

import '@/assets/globals.css'
import { BASE_PATH_ATTRIBUTE, getBasePath, withBasePath } from '@/lib/basePath'
import { COOKIE_NAMES } from '@/lib/cookies'
import { useEffect } from 'react'

// This file replaces the root layout when that layout itself fails, so there is no
// NextIntlClientProvider here and the text cannot be translated.
const TEXT = {
  title: 'audiobookshelf', // i18n-ignore
  heading: 'Something went wrong', // i18n-ignore
  description: "This page couldn't be loaded. Try again in a moment.", // i18n-ignore
  retry: 'Retry', // i18n-ignore
  library: 'Library' // i18n-ignore
}

// Same as DEFAULT_THEME in lib/theme.ts, which cannot be imported here because it uses next/headers.
const DEFAULT_THEME = 'dark'

const buttonClass =
  'border-border bg-primary text-button-foreground hover:bg-bg-hover inline-flex h-10 cursor-pointer items-center justify-center rounded-md border px-8 shadow-md'

function getThemeFromCookie(): string {
  const match = document.cookie.split('; ').find((entry) => entry.startsWith(`${COOKIE_NAMES.theme}=`))
  return (match && decodeURIComponent(match.slice(COOKIE_NAMES.theme.length + 1))) || DEFAULT_THEME
}

/**
 * Last resort for errors the route error.tsx files cannot catch, chiefly a failure in the root layout.
 * It renders its own document, so it brings its own styles and cannot use the app's providers.
 * Retry reloads the whole page because nothing above this component is still working.
 */
export default function GlobalError({ error }: { error: unknown }) {
  useEffect(() => {
    console.error(error)
    // The theme cookie is only readable in the browser. Rendering it would not match the server HTML.
    document.documentElement.className = `theme-${getThemeFromCookie()}`
  }, [error])

  return (
    <html lang="en" className={`theme-${DEFAULT_THEME}`} {...{ [BASE_PATH_ATTRIBUTE]: getBasePath() }}>
      <body className="overflow-hidden">
        <title>{TEXT.title}</title>
        <div className="page-bg-gradient bleed-mx safe-px flex h-dvh w-full flex-col items-center justify-center overflow-y-auto py-10" role="alert">
          <p className="max-w-lg text-center text-xl">{TEXT.heading}</p>
          <p className="text-foreground-muted mt-2 max-w-lg text-center">{TEXT.description}</p>
          <div className="mt-4 flex items-center justify-center gap-2">
            <button type="button" className={buttonClass} onClick={() => window.location.reload()}>
              {TEXT.retry}
            </button>
            <a href={withBasePath('/library')} className={buttonClass}>
              {TEXT.library}
            </a>
          </div>
        </div>
      </body>
    </html>
  )
}
