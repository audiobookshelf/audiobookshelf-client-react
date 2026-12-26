import { getClientHeaders } from '@/lib/clientHeaders'

describe('Playback session headers', () => {
  it('forwards only the client address chain and user agent to the playback API', () => {
    const incoming = new Headers({
      'x-forwarded-for': '2001:db8::1, 192.0.2.2',
      'user-agent': 'Test browser',
      cookie: 'session=private',
      authorization: 'Bearer private',
      'x-return-tokens': 'true'
    })

    expect(getClientHeaders(incoming)).to.deep.equal({
      'User-Agent': 'Test browser',
      'X-Forwarded-For': '2001:db8::1, 192.0.2.2'
    })
  })

  it('does not invent a client IP when the header is missing', () => {
    expect(getClientHeaders(new Headers())).not.to.have.property('X-Forwarded-For')
  })
})
