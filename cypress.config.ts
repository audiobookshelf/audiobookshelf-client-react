import { defineConfig } from 'cypress'
import path from 'path'

export default defineConfig({
  component: {
    specPattern: 'cypress/tests/**/*.cy.{js,jsx,ts,tsx}',
    supportFile: 'cypress/support/component.tsx',
    devServer: {
      framework: 'next',
      bundler: 'webpack',
      webpackConfig: {
        module: {
          rules: [
            {
              test: /actions\.ts$/i,
              include: path.resolve(__dirname, 'src/app'),
              enforce: 'pre',
              use: path.resolve(__dirname, 'cypress/support/serverActionLoader.cjs')
            }
          ]
        },
        resolve: {
          alias: {
            '@': path.resolve(__dirname, 'src')
          }
        },
        module: {
          rules: [
            {
              test: path.resolve(__dirname, 'src/app/(main)/settings/users/UsersTable.tsx'),
              // Keep this component's server action out of the browser test bundle.
              resolve: {
                alias: {
                  './actions$': path.resolve(__dirname, 'cypress/support/stubs/userActions.ts')
                }
              }
            }
          ]
        }
      }
    },
    setupNodeEvents(on) {
      on('before:browser:launch', (browser, launchOptions) => {
        // Headless Chrome on CI has no pointing device, so (hover: hover) would not match and hover-only UI would never open.
        // Pretend a mouse is the primary input (hover 2 = hover, pointer 4 = fine).
        if (browser.family === 'chromium') {
          launchOptions.args.push('--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4')
        }
        if (browser.path?.includes('BraveSoftware')) {
          launchOptions.args.push('--no-first-run')
          launchOptions.args.push('--no-default-browser-check')
          launchOptions.args.push('--profile-directory=Default')
        }
        return launchOptions
      })
    }
  }
})
