import { replacePostLogoutRedirectUri } from '@/lib/postLogoutRedirect'

const LOGIN_URL = 'https://abs.example.com/audiobookshelf/login'

describe('replacePostLogoutRedirectUri', () => {
  it('replaces the redirect URI and keeps the other parameters', () => {
    const params = new URLSearchParams({
      id_token_hint: 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln-_',
      post_logout_redirect_uri: 'http://localhost:3333/audiobookshelf/login',
      state: 'a b+c&d=é'
    })

    const result = new URL(replacePostLogoutRedirectUri(`https://idp.example.com/realms/abs/logout?${params}`, LOGIN_URL))

    expect(result.origin + result.pathname).to.equal('https://idp.example.com/realms/abs/logout')
    expect([...result.searchParams]).to.deep.equal([
      ['id_token_hint', params.get('id_token_hint')],
      ['post_logout_redirect_uri', LOGIN_URL],
      ['state', 'a b+c&d=é']
    ])
  })

  it('leaves a URL without the parameter unchanged', () => {
    // openid-mobile: the server omits the parameter on purpose
    for (const url of ['https://idp.example.com/logout?id_token_hint=abc&note=a%20b', 'https://idp.example.com']) {
      expect(replacePostLogoutRedirectUri(url, LOGIN_URL)).to.equal(url)
    }
  })

  it('keeps a redirect URI the admin put in the OpenID logout URL', () => {
    for (const custom of ['https://portal.example.com', 'https://portal.example.com/login', 'portal']) {
      const url = `https://idp.example.com/logout?post_logout_redirect_uri=${encodeURIComponent(custom)}&id_token_hint=abc`
      expect(replacePostLogoutRedirectUri(url, LOGIN_URL)).to.equal(url)
    }
  })

  it('leaves a value that is not an absolute URL unchanged', () => {
    for (const url of ['/login?post_logout_redirect_uri=x', 'idp.example.com/logout?post_logout_redirect_uri=x', '']) {
      expect(replacePostLogoutRedirectUri(url, LOGIN_URL)).to.equal(url)
    }
  })
})
