# Audiobookshelf web client

The web client for [Audiobookshelf](https://github.com/audiobookshelf/audiobookshelf), built with Next.js.

The client ships with the server: the Docker image, Debian package and Windows installer include the latest tested client release.

Server issues and pull requests go to the [server repository](https://github.com/audiobookshelf/audiobookshelf); web client issues and pull requests go here.

## Contributing

Please carefully read our [contribution guidelines](https://audiobookshelf.org/docs/contributing/general/) before starting to work on code.

Note especially the AI tools section: **_We do not accept or review PRs or issues that are fully AI-generated_**. You can use AI tools, but:

- You must run and review the changes you made on a dev server.
- You must read and review your code carefully. Commits should be authored by **_you_**, not your tools.
- PR/Issue description and comments should be **_yours_**. We want to communicate with you, not your tools.

### How to run locally

This assumes that you have [audiobookshelf](https://github.com/audiobookshelf/audiobookshelf) and [pnpm](https://pnpm.io) locally.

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
- A string with tags, like `<strong>do not</strong>`, can't contain `&` (write "and"), or Weblate stops checking that its translations keep the tags. `pnpm check-locales` checks this too.
- Don't change the placeholders or tags of an existing English string, or its translations can break. Use a new key instead. `pnpm check-locales` compares every translation with the English string.

