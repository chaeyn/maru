import type { ArtifactBytesResult, ArtifactDocTextResult } from '../../../shared/artifacts'
import type { FilePreviewTarget } from '../../../shared/file-preview'
import { VIDEO_WEBM_BASE64 } from './fixtureVideo'

export type FixtureKind =
  'pdf' | 'text' | 'csv' | 'json' | 'office' | 'image' | 'audio' | 'video' | 'unknown'

const encoder = new TextEncoder()

function pdfText(lines: readonly string[]): string {
  const escaped = lines.map((line) => line.replace(/[\\()]/g, (char) => `\\${char}`))
  return [
    'BT /F1 22 Tf 72 720 Td',
    `(${escaped[0] ?? ''}) Tj`,
    '/F1 12 Tf',
    ...escaped.slice(1).map((line) => `0 -22 Td (${line}) Tj`),
    'ET',
  ].join('\n')
}

type PdfLink = { readonly rect: readonly number[]; readonly uri: string }

function samplePdf(
  pages: readonly (readonly string[])[],
  links: readonly (readonly PdfLink[])[] = [],
): Uint8Array {
  const objects: string[] = []
  const pageIds = pages.map((_, index) => 4 + index * 2)
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>'
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${String(id)} 0 R`).join(' ')}] /Count ${String(pages.length)} >>`
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  pages.forEach((lines, index) => {
    const pageId = pageIds[index] ?? 0
    const stream = pdfText(lines)
    const annots = (links[index] ?? []).map(
      (link) =>
        `<< /Type /Annot /Subtype /Link /Rect [${link.rect.join(' ')}] /Border [0 0 0] /A << /S /URI /URI (${link.uri}) >> >>`,
    )
    const annotEntry = annots.length > 0 ? ` /Annots [${annots.join(' ')}]` : ''
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${String(pageId + 1)} 0 R${annotEntry} >>`
    objects[pageId + 1] = `<< /Length ${String(stream.length)} >>\nstream\n${stream}\nendstream`
  })
  let body = '%PDF-1.4\n'
  const offsets: number[] = []
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = body.length
    body += `${String(id)} 0 obj\n${objects[id] ?? ''}\nendobj\n`
  }
  const xref = body.length
  body += `xref\n0 ${String(objects.length)}\n0000000000 65535 f \n`
  for (let id = 1; id < objects.length; id += 1) {
    body += `${String(offsets[id] ?? 0).padStart(10, '0')} 00000 n \n`
  }
  body += `trailer\n<< /Size ${String(objects.length)} /Root 1 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`
  return encoder.encode(body)
}

const TEXT = `import { readFile } from 'node:fs/promises'

export async function wordCount(path: string): Promise<number> {
  const text = await readFile(path, 'utf8')
  return text.split(/\\s+/).filter(Boolean).length
}

console.log(await wordCount('notes/launch-brief.md'))
`

const CSV = `region,quarter,orders,revenue
North,Q1,1204,"48,160"
North,Q2,1388,"55,520"
South,Q1,982,"39,280"
South,Q2,1101,"44,040"
"East, coast",Q1,640,"25,600"
`

const JSON_TEXT =
  '{"report":"launch","owners":["Test Person"],"steps":[{"name":"draft","done":true},{"name":"review","done":false}]}'

const OFFICE_TEXT = [
  'Quarterly plan',
  'Owner:\tTest Person',
  '',
  'Goals',
  'Ship the file pane follow-up before the end of the quarter.',
  'Keep the renderer sandbox and its content policy as they are.',
  '',
  'Budget',
  'Design\t12,000',
  'Research\t8,500',
].join('\n')

function sampleWav(seconds: number): Uint8Array {
  const rate = 8000
  const count = Math.floor(rate * seconds)
  const out = new Uint8Array(44 + count * 2)
  const view = new DataView(out.buffer)
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) out[offset + i] = text.charCodeAt(i)
  }
  ascii(0, 'RIFF')
  view.setUint32(4, 36 + count * 2, true)
  ascii(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  ascii(36, 'data')
  view.setUint32(40, count * 2, true)
  for (let i = 0; i < count; i += 1) {
    view.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 6000), true)
  }
  return out
}

function sampleBmp(width: number, height: number): Uint8Array {
  const row = width * 3 + ((4 - ((width * 3) % 4)) % 4)
  const size = 54 + row * height
  const out = new Uint8Array(size)
  const view = new DataView(out.buffer)
  out[0] = 0x42
  out[1] = 0x4d
  view.setUint32(2, size, true)
  view.setUint32(10, 54, true)
  view.setUint32(14, 40, true)
  view.setInt32(18, width, true)
  view.setInt32(22, height, true)
  view.setUint16(26, 1, true)
  view.setUint16(28, 24, true)
  view.setUint32(34, row * height, true)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = 54 + y * row + x * 3
      out[at] = 160 + Math.round((y / height) * 80)
      out[at + 1] = 110 + Math.round((x / width) * 80)
      out[at + 2] = 60 + Math.round(((x + y) / (width + height)) * 60)
    }
  }
  return out
}

function base64Bytes(text: string): Uint8Array {
  const binary = atob(text)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i)
  return out
}

const FIXTURES: Record<FixtureKind, { target: FilePreviewTarget; bytes: () => Uint8Array }> = {
  pdf: {
    target: {
      mediaId: 'a1'.repeat(32),
      name: 'launch-brief.pdf',
      mimeType: 'application/pdf',
      size: 0,
    },
    bytes: () =>
      samplePdf(
        [
          [
            'Launch brief',
            'The launch moves to the second week of the quarter.',
            'Owners: Test Person, Research bot.',
            'Search for the word budget to see matches on both pages.',
            'The budget stays inside the plan agreed last month.',
          ],
          [
            'Appendix',
            'Budget lines are listed in the shared table.',
            'Contact: test@example.com',
            'Project page: https://example.com/launch',
          ],
        ],
        [[], [{ rect: [72, 650, 320, 668], uri: 'https://example.com/launch' }]],
      ),
  },
  text: {
    target: {
      mediaId: 'b2'.repeat(32),
      name: 'word-count.ts',
      mimeType: 'text/plain',
      size: TEXT.length,
    },
    bytes: () => encoder.encode(TEXT),
  },
  csv: {
    target: {
      mediaId: 'd4'.repeat(32),
      name: 'orders.csv',
      mimeType: 'text/csv',
      size: CSV.length,
    },
    bytes: () => encoder.encode(CSV),
  },
  json: {
    target: {
      mediaId: 'e5'.repeat(32),
      name: 'launch.json',
      mimeType: 'application/json',
      size: JSON_TEXT.length,
    },
    bytes: () => encoder.encode(JSON_TEXT),
  },
  office: {
    target: {
      mediaId: 'f6'.repeat(32),
      name: 'quarterly-plan.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      size: 48_213,
    },
    bytes: () => new Uint8Array(0),
  },
  image: {
    target: {
      mediaId: '17'.repeat(32),
      name: 'chart.bmp',
      mimeType: 'image/bmp',
      size: 0,
    },
    bytes: () => sampleBmp(320, 200),
  },
  audio: {
    target: {
      mediaId: '28'.repeat(32),
      name: 'standup-note.wav',
      mimeType: 'audio/wav',
      size: 0,
    },
    bytes: () => sampleWav(2),
  },
  video: {
    target: {
      mediaId: '39'.repeat(32),
      name: 'screen-capture.webm',
      mimeType: 'video/webm',
      size: 0,
    },
    bytes: () => base64Bytes(VIDEO_WEBM_BASE64),
  },
  unknown: {
    target: {
      mediaId: 'c3'.repeat(32),
      name: 'site-backup.zip',
      mimeType: 'application/zip',
      size: 18_874_368,
    },
    bytes: () => new Uint8Array(0),
  },
}

export function fixtureTarget(kind: FixtureKind): FilePreviewTarget {
  const fixture = FIXTURES[kind]
  return fixture.target.size === 0
    ? { ...fixture.target, size: fixture.bytes().byteLength }
    : fixture.target
}

export function fixtureDocText(mediaId: string): ArtifactDocTextResult {
  return mediaId === FIXTURES.office.target.mediaId
    ? { ok: true, text: OFFICE_TEXT }
    : { ok: false, error: 'This file is not in the media store.' }
}

export function fixtureBytes(mediaId: string): ArtifactBytesResult {
  const fixture = Object.values(FIXTURES).find((entry) => entry.target.mediaId === mediaId)
  if (!fixture) return { ok: false, error: 'This file is not in the media store.' }
  return { ok: true, bytes: fixture.bytes() }
}
