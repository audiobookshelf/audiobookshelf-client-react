/**
 * Replaces a server action until the end of the current test, wherever the app calls it.
 * Returns the stub, for example to check its calls.
 */
export function stubServerAction<Action extends (...args: never[]) => Promise<unknown>>(action: Action, fake: NoInfer<Action>) {
  // serverActionLoader.cjs gives every action a `run` function
  return cy.stub(action as unknown as { run: Action }, 'run').callsFake(fake)
}
