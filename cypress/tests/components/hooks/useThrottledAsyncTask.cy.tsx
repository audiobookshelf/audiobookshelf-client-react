import { useThrottledAsyncTask } from '@/hooks/useThrottledAsyncTask'
import { useState } from 'react'

interface DeferredRun {
  resolve: () => void
  isCurrent: () => boolean
}

function ThrottledTaskProbe({
  quietMs = 300,
  cooldownMs = 3000,
  initialResetKey = 'lib-1',
  shouldSkip = false,
  onRunStarted,
  onReset
}: {
  quietMs?: number
  cooldownMs?: number
  initialResetKey?: string
  shouldSkip?: boolean
  onRunStarted: (run: DeferredRun) => void
  onReset?: () => void
}) {
  const [resetKey, setResetKey] = useState(initialResetKey)

  const trigger = useThrottledAsyncTask({
    quietMs,
    cooldownMs,
    resetKey,
    onReset,
    task: (isCurrent) => {
      if (shouldSkip) return null
      return new Promise<void>((resolve) => {
        onRunStarted({ resolve, isCurrent })
      })
    }
  })

  return (
    <div>
      <span data-cy="reset-key">{resetKey}</span>
      <button type="button" data-cy="trigger" onClick={() => trigger()}>
        Trigger
      </button>
      <button type="button" data-cy="switch-key" onClick={() => setResetKey('lib-2')}>
        Switch key
      </button>
    </div>
  )
}

describe('useThrottledAsyncTask', () => {
  it('coalesces rapid triggers into one run and enforces cooldown without overlapping', () => {
    cy.clock()
    const runs: DeferredRun[] = []

    cy.mount(<ThrottledTaskProbe onRunStarted={(run) => runs.push(run)} />)

    // Burst of triggers coalesces into 1 run after quietMs (300ms)
    cy.get('[data-cy="trigger"]').click().click().click()
    cy.tick(299)
    cy.then(() => {
      expect(runs).to.have.length(0)
    })

    cy.tick(1)
    cy.then(() => {
      expect(runs).to.have.length(1)
      expect(runs[0].isCurrent()).to.equal(true)
    })

    // Triggers arriving while run #1 is in flight do not start an overlapping run
    cy.get('[data-cy="trigger"]').click().click()
    cy.tick(5000)
    cy.then(() => {
      expect(runs).to.have.length(1)
    })

    // Finish run #1 and flush `.catch().finally()` microtasks before advancing the fake clock
    cy.then(async () => {
      runs[0].resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    cy.tick(2999)
    cy.then(() => {
      expect(runs).to.have.length(1)
    })

    // Continuous triggers during cooldown do not reset/starve the scheduled timer
    cy.get('[data-cy="trigger"]').click()
    cy.tick(1)
    cy.then(() => {
      expect(runs).to.have.length(2)
      runs[1].resolve()
    })

    // No further run once nothing new arrives
    cy.tick(5000)
    cy.then(() => {
      expect(runs).to.have.length(2)
    })
  })

  it('cancels pending timers, calls onReset, and invalidates in-flight runs when resetKey changes', () => {
    cy.clock()
    const runs: DeferredRun[] = []
    let resetCount = 0

    cy.mount(
      <ThrottledTaskProbe
        onRunStarted={(run) => runs.push(run)}
        onReset={() => {
          resetCount += 1
        }}
      />
    )

    // Start run #1 and queue another trigger while it is in flight
    cy.get('[data-cy="trigger"]').click()
    cy.tick(300)
    cy.get('[data-cy="trigger"]').click()
    cy.then(() => {
      expect(runs).to.have.length(1)
      expect(runs[0].isCurrent()).to.equal(true)
    })

    // Switch resetKey while run #1 is still in flight
    cy.get('[data-cy="switch-key"]').click()
    cy.get('[data-cy="reset-key"]').should('have.text', 'lib-2')

    cy.then(() => {
      expect(resetCount).to.be.greaterThan(0)
      expect(runs[0].isCurrent()).to.equal(false)
      // Resolving the stale run must not schedule the queued run from the old key
      runs[0].resolve()
    })

    cy.tick(5000)
    cy.then(() => {
      expect(runs).to.have.length(1)
    })

    // A fresh trigger under the new resetKey runs immediately after quietMs (cooldown was reset)
    cy.get('[data-cy="trigger"]').click()
    cy.tick(300)
    cy.then(() => {
      expect(runs).to.have.length(2)
      expect(runs[1].isCurrent()).to.equal(true)
      runs[1].resolve()
    })
  })

  it('does not enter cooldown when task returns null', () => {
    cy.clock()
    const runs: DeferredRun[] = []

    cy.mount(<ThrottledTaskProbe shouldSkip={true} onRunStarted={(run) => runs.push(run)} />)

    cy.get('[data-cy="trigger"]').click()
    cy.tick(300)
    cy.then(() => {
      expect(runs).to.have.length(0)
    })
  })
})
