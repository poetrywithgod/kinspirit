// @vitest-environment jsdom
import JSZip from 'jszip'
import * as XLSX from '@e965/xlsx'
import { describe, expect, it } from 'vitest'
import { KIND_LABEL, MAX_BYTES, ZOOMS, docKind, tooBig, unsupportedReason } from '../src/docs'
import { MAX_COLS, MAX_ROWS, cleanHtml, colName, docxPage, readDocx, readSheets, readSlides, resolvePath } from '../src/docRender'
import { MAX_PAGE_PIXELS, pageScale } from '../src/pdfScale'

/** jsdom's Blob has no arrayBuffer(), so the readers are given this small stand-in. */
const blobOf = (bytes: Uint8Array | ArrayBuffer): Blob => {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const ab = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer
  return { arrayBuffer: async () => ab, size: u8.byteLength, text: async () => new TextDecoder().decode(u8) } as unknown as Blob
}

describe('which files open in the app', () => {
  it('knows the Office, PDF and text formats by name or by type', () => {
    expect(docKind('Report.PDF')).toBe('pdf')
    expect(docKind('a.docx')).toBe('docx')
    expect(docKind('a.xlsx')).toBe('sheet')
    expect(docKind('a.xls')).toBe('sheet')
    expect(docKind('a.csv')).toBe('sheet')
    expect(docKind('a.ods')).toBe('sheet')
    expect(docKind('a.pptx')).toBe('slides')
    expect(docKind('notes.txt')).toBe('text')
    expect(docKind('noext', 'application/pdf')).toBe('pdf')
    expect(docKind('noext', 'text/plain; charset=utf-8')).toBe('text')
  })
  it('leaves old and unknown formats to be saved instead', () => {
    for (const n of ['a.doc', 'a.ppt', 'a.rtf', 'a.odt', 'a.zip', 'a.rar', 'a.exe']) expect(docKind(n)).toBeNull()
    expect(unsupportedReason('a.doc')).toMatch(/Word/)
    expect(unsupportedReason('a.ppt')).toMatch(/slide/)
    expect(unsupportedReason('a.zip')).toMatch(/cannot be shown/)
  })
  it('refuses files that are too big for a phone', () => {
    expect(tooBig('docx', MAX_BYTES.docx + 1)).toBe(true)
    expect(tooBig('docx', 1000)).toBe(false)
    expect(MAX_BYTES.pdf).toBeGreaterThan(MAX_BYTES.docx)
    expect(Object.keys(KIND_LABEL).sort()).toEqual(Object.keys(MAX_BYTES).sort())
  })
  it('zooms from smaller to larger, with 1 as the normal size', () => {
    expect(ZOOMS[1]).toBe(1)
    expect([...ZOOMS].sort((a, b) => a - b)).toEqual(ZOOMS)
  })
})

describe('PDF page size', () => {
  it('draws a page sharply but never beyond the pixel limit', () => {
    expect(pageScale(360, 600, 2, 800)).toBeCloseTo(1.2)
    expect(pageScale(360, 600, 5, 800)).toBeCloseTo(1.2) // phones with 3x screens are capped at 2x
    const k = pageScale(2000, 600, 2, 800)
    expect(600 * k * 800 * k).toBeLessThanOrEqual(MAX_PAGE_PIXELS * 1.001)
  })
})

describe('Word documents', () => {
  it('removes scripts, links, forms, handlers and outside pictures', () => {
    const dirty =
      '<p onclick="x()">Hi <a href="javascript:alert(1)">link</a></p><script>alert(1)</script><iframe src="https://evil"></iframe>' +
      '<img src="https://evil/track.png"><img src="data:image/png;base64,AAAA" onerror="x()"><form action="/x"><input></form><style>body{}</style><svg onload="x()"></svg>'
    const clean = cleanHtml(dirty)
    expect(clean).not.toMatch(/script|iframe|onclick|onerror|onload|javascript|evil|<form|<input|<style|href/i)
    expect(clean).toContain('Hi')
    expect(clean).toContain('data:image/png;base64,AAAA')
  })
  it('puts the text in a page with a strict content policy and larger text when zoomed', () => {
    const page = docxPage('<p>Hello</p>', 1.5)
    expect(page).toContain("default-src 'none'")
    expect(page).toContain('24px')
    expect(docxPage('')).toContain('no text')
  })
  it('reads a .docx into headings, lists and tables', async () => {
    const zip = new JSZip()
    zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
    zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
    zip.file('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Hello Kinspirit</w:t></w:r></w:p><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Bold part</w:t></w:r></w:p></w:body></w:document>')
    const r = await readDocx(blobOf(await zip.generateAsync({ type: 'uint8array' })))
    expect(r.html).toContain('Hello Kinspirit')
    expect(r.html).toMatch(/<strong>Bold part<\/strong>/)
  })
  it('rejects a file that is not a Word document', async () => {
    await expect(readDocx(blobOf(new TextEncoder().encode('not a zip')))).rejects.toBeTruthy()
  })
})

describe('spreadsheets', () => {
  const book = (sheets: Record<string, unknown[][]>, hidden: string[] = []) => {
    const wb = XLSX.utils.book_new()
    for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name)
    wb.Workbook = { Sheets: Object.keys(sheets).map((n) => ({ Hidden: hidden.includes(n) ? 1 : 0 })) }
    return blobOf(new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer))
  }

  it('names columns like a spreadsheet does', () => {
    expect([0, 1, 25, 26, 27, 51, 52, 701, 702].map(colName)).toEqual(['A', 'B', 'Z', 'AA', 'AB', 'AZ', 'BA', 'ZZ', 'AAA'])
  })
  it('reads every visible sheet as text and skips hidden ones', async () => {
    const out = await readSheets(book({ Members: [['Name', 'Amount'], ['Ada', 12.5], ['Ben', true]], Summary: [['x']], Secret: [['hidden']] }, ['Secret']), 'a.xlsx')
    expect(out.map((s) => s.name)).toEqual(['Members', 'Summary'])
    expect(out[0].rows).toEqual([['Name', 'Amount'], ['Ada', '12.5'], ['Ben', 'TRUE']])
    expect(out[0].cols).toBe(2)
    expect(out[0].cutRows).toBe(false)
  })
  it('trims empty rows and columns at the end', async () => {
    const out = await readSheets(book({ S: [['a', '', ''], ['', '', ''], ['', '', '']] }), 'a.xlsx')
    expect(out[0].rows).toEqual([['a']])
    expect(out[0].cols).toBe(1)
  })
  it('keeps only the first rows and columns of a huge sheet and says so', async () => {
    const rows = Array.from({ length: MAX_ROWS + 500 }, (_, i) => Array.from({ length: MAX_COLS + 20 }, (_, c) => (c === 0 ? `r${i}` : c)))
    const out = await readSheets(book({ Big: rows }), 'big.xlsx')
    expect(out[0].rows.length).toBe(MAX_ROWS)
    expect(out[0].cols).toBe(MAX_COLS)
    expect(out[0].cutRows).toBe(true)
    expect(out[0].cutCols).toBe(true)
    expect(out[0].rows[MAX_ROWS - 1][0]).toBe(`r${MAX_ROWS - 1}`)
  })
  it('reads a CSV without turning phone numbers into numbers', async () => {
    const csv = 'name,phone,note\n"Okon, Ben",007012345678,"two\nlines"\nAda,08031234567,héllo ✓\n'
    const out = await readSheets(blobOf(new TextEncoder().encode(csv)), 'members.csv')
    expect(out[0].rows[1]).toEqual(['Okon, Ben', '007012345678', 'two\nlines'])
    expect(out[0].rows[2][2]).toBe('héllo ✓')
  })
  it('reads an old .xls file', async () => {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Old', 'format'], [1, 2]]), 'S')
    const out = await readSheets(blobOf(new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'biff8' }) as ArrayBuffer)), 'old.xls')
    expect(out[0].rows).toEqual([['Old', 'format'], ['1', '2']])
  })
  it('refuses a file that is not a spreadsheet at all', async () => {
    await expect(readSheets(blobOf(new Uint8Array([9, 0, 3, 0, 5, 6, 0, 8])), 'x.xlsx')).rejects.toBeTruthy()
  })
})

describe('presentations', () => {
  const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
  const sp = (ph: string, paras: string) => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="x"/><p:cNvSpPr/><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/>${paras}</p:txBody></p:sp>`
  const para = (t: string, ppr = '') => `<a:p>${ppr}<a:r><a:t>${t}</a:t></a:r></a:p>`
  const slideXml = (inner: string) => `<?xml version="1.0"?><p:sld ${NS}><p:cSld><p:spTree><p:nvGrpSpPr/><p:grpSpPr/>${inner}</p:spTree></p:cSld></p:sld>`
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

  async function deck(slides: string[], order?: number[]) {
    const zip = new JSZip()
    const ids = (order ?? slides.map((_, i) => i + 1)).map((n, i) => `<p:sldId id="${256 + i}" r:id="rId${n}"/>`).join('')
    zip.file('ppt/presentation.xml', `<?xml version="1.0"?><p:presentation ${NS}><p:sldIdLst>${ids}</p:sldIdLst></p:presentation>`)
    zip.file('ppt/_rels/presentation.xml.rels', `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${slides.map((_, i) => `<Relationship Id="rId${i + 1}" Type="x" Target="slides/slide${i + 1}.xml"/>`).join('')}</Relationships>`)
    slides.forEach((s, i) => zip.file(`ppt/slides/slide${i + 1}.xml`, s))
    zip.file('ppt/slides/_rels/slide1.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="image" Target="../media/image1.png"/><Relationship Id="rId8" Type="image" Target="../media/image2.emf"/><Relationship Id="rId7" Type="image" Target="https://evil.example/x.png" TargetMode="External"/></Relationships>')
    zip.file('ppt/media/image1.png', PNG, { base64: true })
    zip.file('ppt/media/image2.emf', 'emf')
    return blobOf(await zip.generateAsync({ type: 'uint8array' }))
  }

  it('reads titles, bullets, tables and pictures, and skips footers and slide numbers', async () => {
    const s1 = slideXml(
      sp('<p:ph type="ctrTitle"/>', para('Launch day')) +
        sp('<p:ph type="subTitle" idx="1"/>', para('Gather anywhere')) +
        sp('<p:ph type="body" idx="2"/>', para('First') + para('Nested', '<a:pPr lvl="1"/>') + para('No bullet', '<a:pPr><a:buNone/></a:pPr>')) +
        sp('<p:ph type="ftr" idx="3"/>', para('Footer text')) +
        sp('<p:ph type="sldNum" idx="4"/>', para('7')) +
        sp('', para('Loose text box')) +
        `<p:pic><p:nvPicPr><p:cNvPr id="5" name="Pic" descr="A logo"/></p:nvPicPr><p:blipFill><a:blip r:embed="rId9"/></p:blipFill></p:pic>` +
        `<p:pic><p:nvPicPr><p:cNvPr id="6" name="Emf"/></p:nvPicPr><p:blipFill><a:blip r:embed="rId8"/></p:blipFill></p:pic>` +
        `<p:pic><p:nvPicPr><p:cNvPr id="7" name="Out"/></p:nvPicPr><p:blipFill><a:blip r:embed="rId7"/></p:blipFill></p:pic>`,
    )
    const s2 = slideXml(
      `<p:graphicFrame><a:graphic><a:graphicData><a:tbl><a:tr><a:tc><a:txBody>${para('Team')}</a:txBody></a:tc><a:tc><a:txBody>${para('Count')}</a:txBody></a:tc></a:tr><a:tr><a:tc><a:txBody>${para('Choir')}</a:txBody></a:tc><a:tc><a:txBody>${para('24')}</a:txBody></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>` +
        `<p:grpSp><p:nvGrpSpPr/><p:grpSpPr/>${sp('', para('Inside a group'))}</p:grpSp>`,
    )
    const out = await readSlides(await deck([s1, s2]))
    expect(out).toHaveLength(2)
    expect(out[0].title).toBe('Launch day')
    const kinds = out[0].blocks.map((b) => b.kind)
    expect(kinds).toEqual(['title', 'sub', 'p', 'p', 'p', 'p', 'img'])
    const texts = out[0].blocks.map((b) => ('text' in b ? b.text : ''))
    expect(texts).not.toContain('Footer text')
    expect(texts).not.toContain('7')
    const p = out[0].blocks.filter((b) => b.kind === 'p') as { text: string; level: number; bullet: boolean }[]
    expect(p[0]).toMatchObject({ text: 'First', bullet: true, level: 0 })
    expect(p[1]).toMatchObject({ text: 'Nested', bullet: true, level: 1 })
    expect(p[2]).toMatchObject({ text: 'No bullet', bullet: false })
    expect(p[3]).toMatchObject({ text: 'Loose text box', bullet: false })
    const img = out[0].blocks.find((b) => b.kind === 'img') as { src: string; alt: string }
    expect(img.src).toMatch(/^data:image\/png;base64,/)
    expect(img.alt).toBe('A logo')
    expect(out[1].blocks[0]).toEqual({ kind: 'table', rows: [['Team', 'Count'], ['Choir', '24']] })
    expect(out[1].blocks[1]).toMatchObject({ kind: 'p', text: 'Inside a group' })
  })

  it('follows the slide order in the presentation, not the file names', async () => {
    const mk = (t: string) => slideXml(sp('<p:ph type="title"/>', para(t)))
    const out = await readSlides(await deck([mk('One'), mk('Two'), mk('Three')], [3, 1, 2]))
    expect(out.map((s) => s.title)).toEqual(['Three', 'One', 'Two'])
    expect(out.map((s) => s.n)).toEqual([1, 2, 3])
  })

  it('refuses a zip that is not a presentation, and a deck with no slides', async () => {
    const zip = new JSZip()
    zip.file('hello.txt', 'hi')
    await expect(readSlides(blobOf(await zip.generateAsync({ type: 'uint8array' })))).rejects.toBeTruthy()
    await expect(readSlides(await deck([]))).rejects.toBeTruthy()
  })

  it('works out file paths inside the zip', () => {
    expect(resolvePath('ppt/slides/slide1.xml', '../media/image1.png')).toBe('ppt/media/image1.png')
    expect(resolvePath('ppt/presentation.xml', 'slides/slide2.xml')).toBe('ppt/slides/slide2.xml')
    expect(resolvePath('ppt/slides/slide1.xml', '/ppt/media/a.png')).toBe('ppt/media/a.png')
  })
})
