import LibrarySettingsTab from '@/app/(main)/settings/libraries/LibrarySettingsTab'
import { UserContext, type UserContextType } from '@/contexts/UserContext'
import type { LibrarySettings } from '@/types/api'
import { useState } from 'react'

function LibrarySettingsHarness() {
  const [settings, setSettings] = useState<LibrarySettings>({
    coverAspectRatio: 1,
    disableWatcher: false,
    audiobooksOnly: true
  })

  return (
    <UserContext.Provider value={{ serverSettings: {} } as UserContextType}>
      <LibrarySettingsTab mediaType="book" settings={settings} onSettingsChange={setSettings} />
    </UserContext.Provider>
  )
}

function mediaToggle(label: string) {
  return cy.contains('label', label).parent().find('[role="switch"]')
}

describe('<LibrarySettingsTab />', () => {
  it('clears the other library mode when either media-only toggle is enabled', () => {
    cy.mount(<LibrarySettingsHarness />)

    mediaToggle('Ebooks only').should('have.attr', 'aria-checked', 'false').click()
    mediaToggle('Ebooks only').should('have.attr', 'aria-checked', 'true')
    mediaToggle('Audiobooks only').should('have.attr', 'aria-checked', 'false').click()
    mediaToggle('Audiobooks only').should('have.attr', 'aria-checked', 'true')
    mediaToggle('Ebooks only').should('have.attr', 'aria-checked', 'false')
  })
})
