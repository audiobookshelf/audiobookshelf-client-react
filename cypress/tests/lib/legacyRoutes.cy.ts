import { getLegacyRedirectPath } from '@/lib/legacyRoutes'

describe('getLegacyRedirectPath', () => {
  it('maps the Vue settings pages to /settings', () => {
    expect(getLegacyRedirectPath('/config')).to.equal('/settings/general')
    expect(getLegacyRedirectPath('/config/users')).to.equal('/settings/users')
    expect(getLegacyRedirectPath('/config/users/abc')).to.equal('/settings/users/abc')
    expect(getLegacyRedirectPath('/config/users/abc/sessions')).to.equal('/settings/listening-sessions/abc')
    expect(getLegacyRedirectPath('/config/sessions')).to.equal('/settings/listening-sessions')
    expect(getLegacyRedirectPath('/config/log')).to.equal('/settings/logs')
    expect(getLegacyRedirectPath('/config/item-metadata-utils/genres')).to.equal('/settings/item-metadata-utils/genres')
    expect(getLegacyRedirectPath('/config/rss-feeds')).to.equal('/settings/rss-feeds')
  })

  it('maps the Vue stats page to the account stats', () => {
    expect(getLegacyRedirectPath('/config/stats')).to.equal('/account/stats')
  })

  it('maps the Vue bookshelf pages to the entity pages', () => {
    expect(getLegacyRedirectPath('/library/lib1/bookshelf')).to.equal('/library/lib1/items')
    expect(getLegacyRedirectPath('/library/lib1/bookshelf/series')).to.equal('/library/lib1/series')
    expect(getLegacyRedirectPath('/library/lib1/bookshelf/collections')).to.equal('/library/lib1/collections')
    expect(getLegacyRedirectPath('/library/lib1/bookshelf/playlists')).to.equal('/library/lib1/playlists')
    expect(getLegacyRedirectPath('/library/lib1/bookshelf/authors')).to.equal('/library/lib1/authors')
  })

  it('maps the Vue podcast pages', () => {
    expect(getLegacyRedirectPath('/library/lib1/podcast/latest')).to.equal('/library/lib1/latest')
    expect(getLegacyRedirectPath('/library/lib1/podcast/download-queue')).to.equal('/library/lib1/download-queue')
    expect(getLegacyRedirectPath('/library/lib1/podcast/search')).to.equal('/library/lib1/add-podcast')
  })

  it('sends pages without a library to /library', () => {
    expect(getLegacyRedirectPath('/batch')).to.equal('/library')
    expect(getLegacyRedirectPath('/upload')).to.equal('/library')
    expect(getLegacyRedirectPath('/oops')).to.equal('/library')
  })

  it('ignores a trailing slash', () => {
    expect(getLegacyRedirectPath('/config/')).to.equal('/settings/general')
    expect(getLegacyRedirectPath('/library/lib1/bookshelf/')).to.equal('/library/lib1/items')
  })

  it('leaves React paths and unknown paths alone', () => {
    expect(getLegacyRedirectPath('/')).to.equal(null)
    expect(getLegacyRedirectPath('/library')).to.equal(null)
    expect(getLegacyRedirectPath('/library/lib1')).to.equal(null)
    expect(getLegacyRedirectPath('/library/lib1/series/s1')).to.equal(null)
    expect(getLegacyRedirectPath('/library/lib1/items')).to.equal(null)
    expect(getLegacyRedirectPath('/settings/users')).to.equal(null)
    expect(getLegacyRedirectPath('/config/unknown')).to.equal(null)
    expect(getLegacyRedirectPath('/library/lib1/bookshelf/unknown')).to.equal(null)
    // Looked up by pages in src/app/(legacy), not here
    expect(getLegacyRedirectPath('/item/i1')).to.equal(null)
    expect(getLegacyRedirectPath('/collection/c1')).to.equal(null)
  })
})
