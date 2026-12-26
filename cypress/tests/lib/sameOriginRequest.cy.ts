import { getClientOriginFromHeaders, isJsonRequest, isSameOriginRequest, rejectCrossOriginRequest } from '@/lib/sameOriginRequest'

// A standalone Headers object has no guard, so Origin, Host and Sec-Fetch-* can be set here; a
// browser Request would drop them as forbidden headers.
function headersOf(init: Record<string, string>) {
  return new Headers(init)
}

function requestWith(init: Record<string, string>) {
  return { headers: headersOf(init) } as unknown as Request
}

describe('getClientOriginFromHeaders', () => {
  it('prefers the forwarded host and scheme', () => {
    expect(getClientOriginFromHeaders(headersOf({ host: 'internal:3333', 'x-forwarded-host': 'abs.example.com', 'x-forwarded-proto': 'https' }))).to.equal(
      'https://abs.example.com'
    )
  })

  it('builds a valid refresh redirect when a proxy appends the HTTPS header twice', () => {
    const headers = headersOf({ 'x-forwarded-host': 'abs.example.com:8443', 'x-forwarded-proto': 'https' })
    headers.append('x-forwarded-proto', 'https')

    const url = new URL('/audiobookshelf/internal-api/refresh', getClientOriginFromHeaders(headers))
    expect(url.href).to.equal('https://abs.example.com:8443/audiobookshelf/internal-api/refresh')
  })

  it('preserves HTTP for repeated HTTP values and recognizes HTTPS in a proxy chain', () => {
    const origin = (proto: string) => getClientOriginFromHeaders(headersOf({ host: 'abs.example.com', 'x-forwarded-proto': proto }))

    expect(origin('http, http')).to.equal('http://abs.example.com')
    expect(origin('http, HTTPS')).to.equal('https://abs.example.com')
    expect(origin('https,http')).to.equal('https://abs.example.com')
  })

  it('falls back to the host default for unsupported protocols', () => {
    expect(getClientOriginFromHeaders(headersOf({ host: 'localhost:3000', 'x-forwarded-proto': 'ftp' }))).to.equal('http://localhost:3000')
  })

  it('uses http for localhost and https otherwise when no scheme is forwarded', () => {
    expect(getClientOriginFromHeaders(headersOf({ host: 'localhost:3000' }))).to.equal('http://localhost:3000')
    expect(getClientOriginFromHeaders(headersOf({ host: 'abs.example.com' }))).to.equal('https://abs.example.com')
  })
})

describe('isSameOriginRequest', () => {
  describe('with Sec-Fetch-Site', () => {
    it('accepts same-origin', () => {
      expect(isSameOriginRequest(headersOf({ 'sec-fetch-site': 'same-origin' }))).to.equal(true)
    })

    it('refuses cross-site, same-site and none', () => {
      for (const site of ['cross-site', 'same-site', 'none']) {
        expect(isSameOriginRequest(headersOf({ 'sec-fetch-site': site })), site).to.equal(false)
      }
    })

    it('decides on Sec-Fetch-Site even when Origin disagrees', () => {
      // A reverse proxy that does not forward the scheme makes the computed origin http while the browser used https
      expect(
        isSameOriginRequest(
          headersOf({ 'sec-fetch-site': 'same-origin', origin: 'https://abs.example.com', host: 'abs.example.com', 'x-forwarded-proto': 'http' })
        )
      ).to.equal(true)
      expect(isSameOriginRequest(headersOf({ 'sec-fetch-site': 'cross-site', origin: 'https://abs.example.com', host: 'abs.example.com' }))).to.equal(false)
    })
  })

  describe('without Sec-Fetch-Site', () => {
    it('accepts an Origin equal to the client origin', () => {
      expect(isSameOriginRequest(headersOf({ origin: 'http://127.0.0.1:3333', host: '127.0.0.1:3333' }))).to.equal(true)
      expect(
        isSameOriginRequest(
          headersOf({ origin: 'https://abs.example.com', host: 'internal:3000', 'x-forwarded-host': 'abs.example.com', 'x-forwarded-proto': 'https' })
        )
      ).to.equal(true)
    })

    it('ignores case and a default port', () => {
      expect(isSameOriginRequest(headersOf({ origin: 'https://abs.example.com', host: 'ABS.example.com:443' }))).to.equal(true)
    })

    it('refuses another host, port or scheme', () => {
      expect(isSameOriginRequest(headersOf({ origin: 'http://attacker.example', host: '127.0.0.1:3333' }))).to.equal(false)
      expect(isSameOriginRequest(headersOf({ origin: 'http://127.0.0.1:8080', host: '127.0.0.1:3333' }))).to.equal(false)
      expect(isSameOriginRequest(headersOf({ origin: 'https://other.example.com', host: 'abs.example.com' }))).to.equal(false)
      expect(isSameOriginRequest(headersOf({ origin: 'http://abs.example.com', host: 'abs.example.com' }))).to.equal(false)
    })

    it('refuses an opaque or malformed Origin', () => {
      expect(isSameOriginRequest(headersOf({ origin: 'null', host: '127.0.0.1:3333' }))).to.equal(false)
      expect(isSameOriginRequest(headersOf({ origin: 'not a url', host: '127.0.0.1:3333' }))).to.equal(false)
    })

    it('accepts a request with neither header (not sent by a browser)', () => {
      expect(isSameOriginRequest(headersOf({ host: '127.0.0.1:3333' }))).to.equal(true)
    })
  })
})

describe('isJsonRequest', () => {
  it('accepts application/json with or without parameters', () => {
    expect(isJsonRequest(headersOf({ 'content-type': 'application/json' }))).to.equal(true)
    expect(isJsonRequest(headersOf({ 'content-type': 'Application/JSON; charset=utf-8' }))).to.equal(true)
  })

  it('refuses the content types a cross-site form can send, and a missing one', () => {
    for (const contentType of ['text/plain', 'text/plain;charset=UTF-8', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x']) {
      expect(isJsonRequest(headersOf({ 'content-type': contentType })), contentType).to.equal(false)
    }
    expect(isJsonRequest(headersOf({}))).to.equal(false)
  })
})

describe('rejectCrossOriginRequest', () => {
  it('returns null for a same-origin request', () => {
    expect(rejectCrossOriginRequest(requestWith({ 'sec-fetch-site': 'same-origin', 'content-type': 'multipart/form-data; boundary=x' }))).to.equal(null)
    expect(rejectCrossOriginRequest(requestWith({ 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }), { requireJson: true })).to.equal(null)
  })

  it('returns 403 for a cross-origin request', () => {
    expect(
      rejectCrossOriginRequest(requestWith({ 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' }), { requireJson: true })?.status
    ).to.equal(403)
    expect(rejectCrossOriginRequest(requestWith({ origin: 'null', host: '127.0.0.1:3333' }))?.status).to.equal(403)
  })

  it('returns 415 for a same-origin text/plain body when JSON is required', () => {
    expect(rejectCrossOriginRequest(requestWith({ 'sec-fetch-site': 'same-origin', 'content-type': 'text/plain' }), { requireJson: true })?.status).to.equal(
      415
    )
  })
})
