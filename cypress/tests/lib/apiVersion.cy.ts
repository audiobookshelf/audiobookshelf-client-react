import { toV3ApiUrl } from '@/lib/apiVersion'

describe('toV3ApiUrl', () => {
  it('rewrites /api paths to /v3/api', () => {
    expect(toV3ApiUrl('http://127.0.0.1:3333/api/libraries')).to.equal('http://127.0.0.1:3333/v3/api/libraries')
    expect(toV3ApiUrl('http://localhost:3333/api/items/li1/file/123')).to.equal('http://localhost:3333/v3/api/items/li1/file/123')
    expect(toV3ApiUrl('http://[::1]:3333/api/me')).to.equal('http://[::1]:3333/v3/api/me')
  })

  it('keeps the query and path encoding unchanged', () => {
    expect(toV3ApiUrl('http://127.0.0.1:3333/api/genres/Sci%20Fi%2FFantasy')).to.equal('http://127.0.0.1:3333/v3/api/genres/Sci%20Fi%2FFantasy')
    expect(toV3ApiUrl('http://127.0.0.1:3333/api/libraries/l1/download?ids=a%2Cb')).to.equal('http://127.0.0.1:3333/v3/api/libraries/l1/download?ids=a%2Cb')
  })

  it('rewrites the bare /api path', () => {
    expect(toV3ApiUrl('http://127.0.0.1:3333/api')).to.equal('http://127.0.0.1:3333/v3/api')
    expect(toV3ApiUrl('http://127.0.0.1:3333/api?x=1')).to.equal('http://127.0.0.1:3333/v3/api?x=1')
  })

  it('leaves non-API server paths unchanged', () => {
    for (const url of ['http://127.0.0.1:3333/auth/refresh', 'http://127.0.0.1:3333/login', 'http://127.0.0.1:3333/logout', 'http://127.0.0.1:3333/status']) {
      expect(toV3ApiUrl(url)).to.equal(url)
    }
  })

  it('does not rewrite paths that only start with "api" or contain /api later', () => {
    expect(toV3ApiUrl('http://127.0.0.1:3333/apiary')).to.equal('http://127.0.0.1:3333/apiary')
    expect(toV3ApiUrl('http://127.0.0.1:3333/public/api/x')).to.equal('http://127.0.0.1:3333/public/api/x')
  })

  it('does not rewrite URLs that already use /v3/api', () => {
    expect(toV3ApiUrl('http://127.0.0.1:3333/v3/api/libraries')).to.equal('http://127.0.0.1:3333/v3/api/libraries')
  })
})
