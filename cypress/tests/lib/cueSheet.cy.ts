import { computeChapterEnds, initChapters, insertChapterBelow, validateChapters } from '@/lib/chapters/chapterEditorUtils'
import { parseCueSheet } from '@/lib/chapters/cueSheet'

const parse = (text: string) => parseCueSheet(text, 7200, (n) => `Track ${n}`)

describe('CUE chapter import', () => {
  it('uses INDEX 01, orders tracks by time and ends the last chapter at the book duration', () => {
    const sheet = [
      '\uFEFFTITLE "Album"',
      'FILE "book.mp3" MP3',
      '  TRACK 02 AUDIO',
      '    TITLE The crossing',
      '    INDEX 00 64:12:00',
      '    INDEX 01 64:12:01',
      '    INDEX 02 65:00:00',
      '  track 01 audio',
      '    title "An introduction"',
      '    REM TITLE "Ignore me"',
      '    index 01 00:00:00',
      '  TRACK 03 AUDIO',
      '    INDEX 01 100:00:74'
    ].join('\r\n')
    expect(parse(sheet)).to.deep.equal({
      chapters: [
        { id: 0, title: 'An introduction', start: 0, end: 3852.013 },
        { id: 1, title: 'The crossing', start: 3852.013, end: 6000.987 },
        { id: 2, title: 'Track 3', start: 6000.987, end: 7200 }
      ],
      skipped: 0
    })
  })

  it('reports skipped tracks and previews the fixed first start used by the editor', () => {
    const sheet = "TRACK 01 AUDIO\nINDEX 00 00:00:00\nTRACK 02 AUDIO\nTITLE 'Opening'\nINDEX 01 00:02:00"
    expect(parse(sheet)).to.deep.equal({ chapters: [{ id: 0, title: 'Opening', start: 0, end: 7200 }], skipped: 1 })
  })

  it('rejects invalid seconds, frames and incomplete or trailing data', () => {
    for (const time of ['00:60:00', '00:01:75', '00:01:0', '00:10:001', '00:01:05bad']) {
      expect(parse(`TRACK 01 AUDIO\nINDEX 01 ${time}`)).to.deep.equal({ error: 'empty' })
    }
  })

  it('does not combine file-relative timestamps, duplicate starts or starts beyond the book', () => {
    const first = 'FILE "one.mp3" MP3\nTRACK 01 AUDIO\nINDEX 01 00:00:00\n'
    expect(parse(first + 'FILE "two.mp3" MP3\nTRACK 02 AUDIO\nINDEX 01 00:01:00')).to.deep.equal({ error: 'multipleFiles' })
    for (const time of ['00:00:00', '120:00:00']) {
      expect(parse(first + `TRACK 02 AUDIO\nINDEX 01 ${time}`)).to.deep.equal({ error: 'invalidTimes' })
    }
  })

  it('detects a frame-only change and keeps it through Save and later edits', () => {
    const saved = [
      { id: 0, title: 'Intro', start: 0, end: 10 },
      { id: 1, title: 'Part 1', start: 10, end: 60 }
    ]
    const messages = { startLtPrev: 'order', startGteDuration: 'duration' }
    const imported = saved.map((chapter) => ({ ...chapter, start: chapter.id === 1 ? 10.2 : 0, preserveStartPrecision: true }))
    const result = validateChapters(imported, saved, 60, messages)
    expect(result.hasChanges).to.equal(true)
    const payload = computeChapterEnds(result.chapters, 60)
    expect(payload[0].end).to.equal(10.2)
    expect(payload[1]).to.deep.equal({ id: 1, title: 'Part 1', start: 10.2, end: 60 })
    const reopened = initChapters(payload, 60)
    reopened[0].title = 'Prologue'
    expect(validateChapters(reopened, payload, 60, messages).chapters[1].start).to.equal(10.2)
    const inserted = insertChapterBelow(reopened, reopened[0])
    expect(validateChapters(inserted, payload, 60, messages).chapters[2].start).to.equal(10.2)
  })
})
