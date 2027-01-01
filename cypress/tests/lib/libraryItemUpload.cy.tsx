import { getItemsFromFilelist } from '@/app/(main)/library/[library]/upload/UploadHelper'
import UploadProgress from '@/app/(main)/library/[library]/upload/UploadProgress'
import { uploadLibraryItem, type LibraryItemUploadProgress } from '@/lib/libraryItemUpload'
import { io } from 'socket.io-client'

describe('Audiobook ZIP selection', () => {
  it('keeps archives separate from loose tracks and each other in the file picker', () => {
    const selection = new DataTransfer()
    for (const name of ['First.zip', 'Second.ZIP', 'Third.mp3']) selection.items.add(new File([], name))
    const { items, ignoredFiles } = getItemsFromFilelist(selection.files, 'book')

    expect(ignoredFiles).to.have.length(0)
    expect(items.map((item) => item.title)).to.have.members(['First', 'Second', 'Third'])
    expect(items.map((item) => item.index)).to.deep.equal([1, 2, 3])
    items.forEach((item) => expect(item.itemFiles).to.have.length(1))
  })

  it('uses the archive name as the title even inside a dropped folder', () => {
    const zip = new File([], 'One Book.zip')
    Object.defineProperty(zip, 'webkitRelativePath', { value: 'Folder/One Book.zip' })
    const { items } = getItemsFromFilelist([zip], 'book')
    expect(items[0].title).to.equal('One Book')
    expect(items[0].itemFiles).to.deep.equal([zip])
    expect(items[0].itemFiles[0].filetype).to.equal('zip')
  })

  it('ignores ZIPs in podcast libraries', () => {
    const zip = new File([], 'Podcast.zip')
    const { items, ignoredFiles } = getItemsFromFilelist([zip], 'podcast')
    expect(items).to.have.length(0)
    expect(ignoredFiles).to.deep.equal([zip])
  })
})

describe('Library item upload progress', () => {
  function startUpload(name: string, connected = true) {
    const socket = io({ autoConnect: false, forceNew: true })
    socket.connected = connected
    const send = cy.stub(XMLHttpRequest.prototype, 'send')
    const item = { title: 'Book', itemFiles: [new File(['test'], name)] }
    const progress: LibraryItemUploadProgress[] = []
    const result = uploadLibraryItem(item, 'library', 'folder', 'book', (value) => progress.push(value), socket)
    const xhr = send.firstCall.thisValue as XMLHttpRequest
    const form = send.firstCall.args[0] as FormData
    send.restore()

    function transfer() {
      xhr.upload.dispatchEvent(new ProgressEvent('progress', { lengthComputable: true, loaded: 100, total: 100 }))
      xhr.upload.dispatchEvent(new ProgressEvent('load'))
    }

    async function finish() {
      Object.defineProperty(xhr, 'status', { value: 200 })
      xhr.dispatchEvent(new ProgressEvent('load'))
      await result
      expect(socket.listeners('zip_extract_progress')).to.have.length(0)
      expect(socket.listeners('disconnect')).to.have.length(0)
    }

    return { socket, form, xhr, transfer, finish, result, latest: () => progress[progress.length - 1] }
  }

  it('switches to unpacked bytes for the matching upload and ignores late transfer events', () => {
    const { socket, form, transfer, finish, latest } = startUpload('Book.ZIP')
    const uploadId = form.get('uploadId')
    expect(uploadId).to.be.a('string').and.have.length(36)
    const [extract] = socket.listeners('zip_extract_progress')
    transfer()
    extract({ uploadId: 'other', loaded: 1, total: 2 })
    cy.mount(<UploadProgress progress={latest()} />)
    cy.get('[role="status"]').should('contain', 'Uploading...').and('contain', '100%')
    cy.then(() => {
      extract({ uploadId, loaded: 50, total: 200 })
      transfer()
      cy.mount(<UploadProgress progress={latest()} />)
    })
    cy.get('[role="status"]').should('contain', 'Extracting...').and('contain', '25%').and('contain', '50 Bytes / 200 Bytes')
    cy.then(finish)
  })

  it('shows only the extraction spinner when live progress is unavailable', () => {
    const { transfer, finish, latest } = startUpload('Book.zip', false)
    transfer()
    cy.mount(<UploadProgress progress={latest()} />)
    cy.get('[role="status"]').should('contain', 'Extracting...').and('not.contain', '%')
    cy.then(finish)
  })

  it('drops stale byte counts on disconnect and cleans up after an error', async () => {
    const { socket, form, xhr, transfer, result, latest } = startUpload('Book.zip')
    transfer()
    socket.listeners('zip_extract_progress')[0]({ uploadId: form.get('uploadId'), loaded: 10, total: 20 })
    socket.listeners('disconnect')[0]('transport close')
    expect(latest()).to.include({ extracting: true, total: 0 })
    xhr.dispatchEvent(new ProgressEvent('error'))
    expect(await result.catch((error) => error)).to.be.an('error')
    expect(socket.listeners('zip_extract_progress')).to.have.length(0)
    expect(socket.listeners('disconnect')).to.have.length(0)
  })

  it('leaves normal uploads alone', () => {
    const { socket, form, transfer, finish, latest } = startUpload('Book.mp3')
    expect(form.has('uploadId')).to.equal(false)
    expect(socket.listeners('zip_extract_progress')).to.have.length(0)
    transfer()
    cy.mount(<UploadProgress progress={latest()} />)
    cy.get('[role="status"]').should('contain', 'Uploading...').and('contain', '100%')
    cy.then(finish)
  })
})
