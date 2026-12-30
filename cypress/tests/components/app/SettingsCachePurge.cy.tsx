import SettingsCachePurge from '@/app/(main)/settings/SettingsCachePurge'
import { ToastProvider } from '@/contexts/ToastContext'
import de from '@/locales/de.json'
import en from '@/locales/en-us.json'
import ru from '@/locales/ru.json'
import { NextIntlClientProvider } from 'next-intl'

describe('<SettingsCachePurge />', () => {
  Object.entries({ 'en-us': en, de, ru }).forEach(([locale, localeMessages]) => {
    // Some locales have not translated every key yet
    const messages = { ...en, ...localeMessages }

    it(`right-aligns every line of buttons on a phone (${locale})`, () => {
      cy.viewport(320, 600)
      cy.mount(
        <NextIntlClientProvider locale={locale} messages={messages}>
          <ToastProvider>
            <SettingsCachePurge purgeCache={async () => {}} purgeItemsCache={async () => {}} />
          </ToastProvider>
        </NextIntlClientProvider>
      )
        // Measure with the real text and icon fonts, not their fallbacks
        cy.document().then((doc) => Promise.all(Array.from(doc.fonts, (font) => font.load())))
      cy.get('button').then((buttons) => {
        const rects = Array.from(buttons, (button) => button.getBoundingClientRect())
        rects.forEach((rect) => {
          const lineEnd = Math.max(...rects.filter((other) => other.top === rect.top).map((other) => other.right))
          // 320px less the row padding and the button margin
          expect(lineEnd).to.be.closeTo(304, 1)
          expect(rect.left).to.be.at.least(0)
        })
      })
    })
  })
})
