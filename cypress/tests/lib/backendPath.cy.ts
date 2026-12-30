import { ApiError } from '@/lib/apiErrors'
import { apiPath, backendPath, encodeBackendPathSegment } from '@/lib/backendPath'

describe('encodeBackendPathSegment', () => {
  it('leaves ordinary ids unchanged', () => {
    expect(encodeBackendPathSegment('f53f8873-fc5b-41ba-937a-d04749225cd3')).to.equal('f53f8873-fc5b-41ba-937a-d04749225cd3')
    expect(encodeBackendPathSegment('703791')).to.equal('703791')
  })

  it('encodes characters that would leave the segment', () => {
    expect(encodeBackendPathSegment('../items/abc/file/1?')).to.equal('..%2Fitems%2Fabc%2Ffile%2F1%3F')
    expect(encodeBackendPathSegment('a\\b#c%d')).to.equal('a%5Cb%23c%25d')
  })

  it('rejects empty and dot segments', () => {
    expect(encodeBackendPathSegment('')).to.equal(null)
    expect(encodeBackendPathSegment('.')).to.equal(null)
    expect(encodeBackendPathSegment('..')).to.equal(null)
  })
})

describe('backendPath', () => {
  it('builds a path with encoded segments', () => {
    expect(backendPath`/api/items/${'abc'}/file/${'1'}`).to.equal('/api/items/abc/file/1')
  })

  it('keeps a steered id inside its segment', () => {
    const path = backendPath`/api/libraries/${'../items/abc/file/1?'}/opml`
    expect(path).to.equal('/api/libraries/..%2Fitems%2Fabc%2Ffile%2F1%3F/opml')
    expect(new URL(path!, 'http://backend').pathname).to.equal('/api/libraries/..%2Fitems%2Fabc%2Ffile%2F1%3F/opml')
  })

  it('returns null when any segment is invalid', () => {
    expect(backendPath`/api/libraries/${'..'}/opml`).to.equal(null)
    expect(backendPath`/api/items/${'abc'}/file/${''}`).to.equal(null)
  })
})

describe('apiPath', () => {
  it('encodes each value as one segment, numbers included', () => {
    expect(apiPath`/api/items/${'abc'}/ffprobe/${'1'}`).to.equal('/api/items/abc/ffprobe/1')
    expect(apiPath`/api/me/item/${'abc'}/bookmark/${12.5}`).to.equal('/api/me/item/abc/bookmark/12.5')
    expect(apiPath`/api/libraries/${'../items/abc?x=1#y'}`).to.equal('/api/libraries/..%2Fitems%2Fabc%3Fx%3D1%23y')
  })

  it('throws a 404 ApiError when any segment is invalid', () => {
    for (const id of ['', '.', '..']) {
      try {
        const path = apiPath`/api/libraries/${id}/stats`
        expect.fail(`accepted ${JSON.stringify(id)} as ${path}`)
      } catch (error) {
        expect(error).to.be.instanceOf(ApiError)
        expect((error as ApiError).status).to.equal(404)
      }
    }
  })
})
