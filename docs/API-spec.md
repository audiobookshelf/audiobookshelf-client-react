# Episode artwork

`GET /internal-api/items/{id}/episodes/{episodeId}/cover` streams the episode
image from the Audiobookshelf server using the signed-in browser session.
The optional `ts` query parameter invalidates the browser cache when the
episode changes. The server falls back to the podcast cover. If neither
image is available, the proxy redirects to the local placeholder.
