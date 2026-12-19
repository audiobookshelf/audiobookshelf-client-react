# Audiobookshelf web client

The web client for [Audiobookshelf](https://github.com/advplyr/audiobookshelf), built with Next.js.

The client ships with the server. The Docker image, Debian package and Windows installer include the client release pinned by `clientReactRelease` in the server's `package.json`, so it doesn't need to be installed separately.

Server issues and pull requests go to the [server repository](https://github.com/advplyr/audiobookshelf); web client issues and pull requests go here.

## Contributing

Please carefully read our [contribution guidelines](https://audiobookshelf.org/docs/contributing/general/) before starting to work on code.

Note especially the AI tools section: **_We do not accept or review PRs or issues that are fully AI-generated_**. You can use AI tools, but:

- You must run and review the changes you made on a dev server.
- You must read and review your code carefully. Commits should be authored by **_you_**, not your tools.
- PR/Issue description and comments should be **_yours_**. We want to communicate with you, not your tools.

### How to run locally

This assumes that you have [audiobookshelf](https://github.com/advplyr/audiobookshelf) locally.

1. git clone https://github.com/audiobookshelf/audiobookshelf-client-react.git
2. install dependencies: `cd audiobookshelf-client-react && pnpm i`
3. Start the audiobookshelf server with the `REACT_CLIENT_PATH` env variable set to this project path. Or in the `dev.js` file add `ReactClientPath` to config.
4. In the audiobookshelf server repo run with `npm run dev` as usual. This will serve the NextJS app using HMR.

If you access the dev app through a reverse proxy (not `localhost`), add `AllowedDevOrigins` to your audiobookshelf `dev.js` (mapped to `ALLOWED_DEV_ORIGINS` in `index.js`). Restart the dev server after changing it.

```js
// example dev.js file in audiobookshelf
const Path = require('path')

module.exports.config = {
  ConfigPath: Path.resolve('config'),
  MetadataPath: Path.resolve('metadata'),
  ReactClientPath: Path.resolve('../audiobookshelf-client-react'),
  AllowedDevOrigins: ['your-reverse-proxy-host.example.com']
}
```

### Testing a production build

1. Build this app with `pnpm build`.
2. In the audiobookshelf server repo, run `npm run start-dev`. It runs the server in production mode with your `dev.js` settings, and serves the build from `ReactClientPath`.

### Translations

Translations are managed in [Weblate](https://hosted.weblate.org/projects/audiobookshelf/abs-web-client/). The locale files are in `src/locales/`.

- Add or change English strings in `src/locales/en-us.json` only. Weblate picks them up, and translations arrive as Weblate pull requests. Don't edit the other locale files by hand.
- Strings use [ICU MessageFormat](https://unicode-org.github.io/icu/userguide/format_parse/messages/) through next-intl: placeholders like `{0}` or `{count}`, and plurals like `{count, plural, one {# book} other {# books}}`.
- Keys must stay sorted. `pnpm check-locales` checks this (it also runs in CI), and `pnpm format` fixes it.

### Releases

`pnpm release <version>` bumps the version, tags the release and pushes it. The release workflow then builds the runtime archive and publishes it as a GitHub release. To ship a release with the server, bump `clientReactRelease` in the server's `package.json`.
