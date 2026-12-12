import { nfc } from '../shared/nfc'

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

const TITLE = /<title[^>]*>([\s\S]*?)<\/title>/i
const TITLE_MAX = 200

export function escapeArtifactText(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char)
}

function artifactSourceTitle(html: string): string {
  const raw = TITLE.exec(html)?.[1]?.replace(/\s+/g, ' ').trim() ?? ''
  return nfc(raw).slice(0, TITLE_MAX)
}

export function artifactSourcePage(html: string): string {
  const lines = html.split('\n')
  const rows = lines
    .map(
      (line, index) =>
        `<div class="line"><span class="no">${index + 1}</span><span class="code">${escapeArtifactText(line)}</span></div>`,
    )
    .join('')
  const title = artifactSourceTitle(html)
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${title ? `<title>${escapeArtifactText(title)}</title>\n` : ''}<style>
  :root { color-scheme: light dark; }
  body { margin: 0; background: Canvas; color: CanvasText; }
  .source { margin: 0; padding: 16px 0; font: 12px/1.6 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; tab-size: 2; }
  .line { display: flex; min-height: 1.6em; }
  .no { flex: none; width: 4.5em; padding-right: 1em; text-align: right; color: GrayText; user-select: none; }
  .code { flex: 1; padding-right: 16px; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
</style>
</head>
<body><pre class="source">${rows}</pre></body>
</html>
`
}
