import { getLoginHeaders } from '@/lib/loginHeaders'

describe('Local login headers', () => {
  for (const address of ['192.0.2.1', '2001:db8::1, 192.0.2.2']) {
    it(`forwards the client address from ${address}`, () => {
      const incoming = new Headers({ 'x-forwarded-for': address, 'user-agent': 'Test browser', cookie: 'session=private' })
      const outgoing = new Headers(getLoginHeaders(incoming))

      expect(outgoing.get('x-forwarded-for')).to.equal(address)
      expect(outgoing.get('user-agent')).to.equal('Test browser')
      expect(outgoing.has('cookie')).to.equal(false)
    })
  }

  it('omits missing client headers and keeps the login request settings', () => {
    const outgoing = new Headers(getLoginHeaders(new Headers()))

    expect(outgoing.has('x-forwarded-for')).to.equal(false)
    expect(outgoing.has('user-agent')).to.equal(false)
    expect(outgoing.get('content-type')).to.equal('application/json')
    expect(outgoing.get('x-return-tokens')).to.equal('true')
  })
})
