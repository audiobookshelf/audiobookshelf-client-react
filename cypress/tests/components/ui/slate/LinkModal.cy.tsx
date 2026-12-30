import { LinkModal } from '@/components/ui/slate/LinkModal'
import de from '@/locales/de.json'
import en from '@/locales/en-us.json'
import ja from '@/locales/ja.json'
import ru from '@/locales/ru.json'
import zhCn from '@/locales/zh-cn.json'
import { NextIntlClientProvider } from 'next-intl'

describe('<LinkModal />', () => {
  Object.entries({ 'en-us': en, de, ru, ja, 'zh-cn': zhCn }).forEach(([locale, localeMessages]) => {
    // Some locales have not translated every key yet
    const messages = { ...en, ...localeMessages }

    it(`keeps all three buttons inside the dialog on a phone (${locale})`, () => {
      cy.viewport(320, 600)
      cy.mount(
        <NextIntlClientProvider locale={locale} messages={messages}>
          <LinkModal
            isOpen
            isLinkActive
            isValidUrl
            text=""
            url="https://example.com"
            urlError=""
            textInputRef={{ current: null }}
            urlInputRef={{ current: null }}
            closeModal={() => {}}
            handleLink={() => {}}
            handleUnlink={() => {}}
            setText={() => {}}
            setUrl={() => {}}
            handleTextKeyDown={() => {}}
            handleUrlKeyDown={() => {}}
          />
        </NextIntlClientProvider>
      )
        // Measure with the real text and icon fonts, not their fallbacks
        cy.document().then((doc) => Promise.all(Array.from(doc.fonts, (font) => font.load())))
      cy.contains('button', messages.ButtonCancel)
        .parent()
        .then(([row]) => {
          const bounds = row.getBoundingClientRect()
          expect(row.querySelectorAll('button')).to.have.length(3)
          row.querySelectorAll('button').forEach((button) => {
            const rect = button.getBoundingClientRect()
            expect(rect.left, `${button.textContent} left edge`).to.be.at.least(bounds.left)
            expect(rect.right, `${button.textContent} right edge`).to.be.at.most(bounds.right)
          })
        })
    })
  })
})
