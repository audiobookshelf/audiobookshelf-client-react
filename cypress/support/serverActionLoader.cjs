/**
 * Webpack loader for component tests, set up in cypress.config.ts.
 *
 * Server actions run in the Next server and can't be loaded in a browser. Next replaces them with calls to the server
 * in its own client build. This replaces them with functions that fail until a test calls stubServerAction.
 */
module.exports = function serverActionLoader(source) {
  if (!/^\s*['"]use server['"]/.test(source)) return source

  const names = [...source.matchAll(/^export\s+(?:async\s+function|const)\s+(\w+)/gm)].map((match) => match[1])
  // An action looks up its stub on every call, because modules may keep a reference to the action itself
  const replacements = names.map(
    (name) => `
exports.${name} = (...args) => exports.${name}.run(...args)
exports.${name}.run = async () => {
  throw new Error('Server action ${name} was called without a stub. Use stubServerAction from cypress/support/stubServerAction')
}`
  )
  return ['exports.__esModule = true', ...replacements].join('\n')
}
