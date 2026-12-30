import SleepTimerModal from '@/components/player/SleepTimerModal'
import en from '@/locales/en-us.json'
import fr from '@/locales/fr.json'
import zhCn from '@/locales/zh-cn.json'
import { NextIntlClientProvider } from 'next-intl'

describe('<SleepTimerModal />', () => {
  // Every other locale uses the English "30m" label
  Object.entries({ 'en-us': en, fr, 'zh-cn': zhCn }).forEach(([locale, localeMessages]) => {
    // Some locales have not translated every key yet
    const messages = { ...en, ...localeMessages }

    ;[360, 1000].forEach((width) => {
      it(`shows the time above one row of countdown controls at ${width}px (${locale})`, () => {
        cy.viewport(width, 700)
        cy.mount(
          <NextIntlClientProvider locale={locale} messages={messages}>
            <SleepTimerModal
              isOpen
              timerSet
              timerType="countdown"
              remaining={99 * 3600}
              hasChapters={false}
              onClose={() => {}}
              onSet={() => {}}
              onCancel={() => {}}
              onIncrement={() => {}}
              onDecrement={() => {}}
            />
          </NextIntlClientProvider>
        )
        // Measure with the real text and icon fonts, not their fallbacks
        cy.document().then((doc) => Promise.all(Array.from(doc.fonts, (font) => font.load())))
        cy.get('[cy-id="modal-panel"] section').then(([section]) => {
          const time = section.querySelector('p')!.getBoundingClientRect()
          const row = section.querySelector('div')!
          const bounds = row.getBoundingClientRect()
          const buttons = Array.from(row.querySelectorAll('button'))
          expect(buttons).to.have.length(4)
          expect(new Set(buttons.map((button) => button.getBoundingClientRect().top)).size, 'rows of buttons').to.equal(1)
          buttons.forEach((button) => {
            const rect = button.getBoundingClientRect()
            expect(rect.top, `${button.textContent} is below the time`).to.be.at.least(time.bottom)
            expect(rect.left, `${button.textContent} left edge`).to.be.at.least(bounds.left)
            expect(rect.right, `${button.textContent} right edge`).to.be.at.most(bounds.right)
            expect(button.scrollWidth, `${button.textContent} is not clipped`).to.be.at.most(button.clientWidth)
          })
        })
      })
    })
  })
})
