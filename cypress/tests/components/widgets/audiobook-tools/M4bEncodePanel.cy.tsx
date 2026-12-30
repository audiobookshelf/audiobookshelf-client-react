import M4bEncodePanel from '@/components/widgets/audiobook-tools/M4bEncodePanel'
import de from '@/locales/de.json'
import en from '@/locales/en-us.json'
import ja from '@/locales/ja.json'
import ru from '@/locales/ru.json'
import zhCn from '@/locales/zh-cn.json'
import { NextIntlClientProvider } from 'next-intl'

describe('<M4bEncodePanel />', () => {
  Object.entries({ 'en-us': en, de, ru, ja, 'zh-cn': zhCn }).forEach(([locale, localeMessages]) => {
    // Some locales have not translated every key yet
    const messages = { ...en, ...localeMessages }

    it(`keeps the buttons on screen while encoding on a phone (${locale})`, () => {
      cy.viewport(320, 600)
      cy.mount(
        <NextIntlClientProvider locale={locale} messages={messages}>
          <M4bEncodePanel
            tracks={[]}
            processing
            progress="50%"
            isTaskFinished={false}
            taskFailed={false}
            taskError={null}
            isCancelingEncode={false}
            encodeTaskHasEncodingOptions
            encodingOptions={{ bitrate: '128k', channels: 2, codec: 'aac' }}
            onEncodingOptionsChange={() => {}}
            onStartEncode={() => {}}
            onCancelEncode={() => {}}
          />
        </NextIntlClientProvider>
      )
        // Measure with the real text and icon fonts, not their fallbacks
        cy.document().then((doc) => Promise.all(Array.from(doc.fonts, (font) => font.load())))
      cy.contains('button', messages.ButtonStartM4BEncode)
        .parent()
        .then(([row]) => {
          const bounds = row.getBoundingClientRect()
          expect(row.querySelectorAll('button')).to.have.length(2)
          row.querySelectorAll('button').forEach((button) => {
            const rect = button.getBoundingClientRect()
            expect(rect.left, `${button.textContent} left edge`).to.be.at.least(bounds.left)
            expect(rect.right, `${button.textContent} right edge`).to.be.at.most(bounds.right)
          })
        })
    })
  })
})
