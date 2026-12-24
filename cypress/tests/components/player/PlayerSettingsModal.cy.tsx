import PlayerSettingsModal from '@/components/player/PlayerSettingsModal'
import type { PlayerSettings } from '@/hooks/usePlayerSettings'

const settings: PlayerSettings = {
  useChapterTrack: false,
  jumpForwardAmount: 10,
  jumpBackwardAmount: 10,
  playbackRate: 1,
  playbackRateIncrementDecrement: 0.1,
  volume: 1,
  autoLevel: false
}

describe('PlayerSettingsModal', () => {
  it('turns auto level on', () => {
    const onUpdateSettings = cy.stub().as('onUpdateSettings')
    cy.mount(<PlayerSettingsModal isOpen settings={settings} hasChapters={false} onClose={() => {}} onUpdateSettings={onUpdateSettings} />)

    cy.contains('Auto Level').should('be.visible').click()
    cy.get('@onUpdateSettings').should('have.been.calledOnceWith', { autoLevel: true })
  })

  it('shows auto level even when the item has no chapters', () => {
    cy.mount(<PlayerSettingsModal isOpen settings={{ ...settings, autoLevel: true }} hasChapters={false} onClose={() => {}} onUpdateSettings={() => {}} />)

    cy.contains('Auto Level').should('be.visible')
    cy.get('[role="switch"][aria-checked="true"]').should('exist')
  })
})
