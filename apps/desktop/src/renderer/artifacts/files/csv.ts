const TABLE_ROW_LIMIT = 1000

type ParsedTable = {
  readonly rows: readonly (readonly string[])[]
  readonly total: number
}

export function delimiterOf(name: string, mimeType: string, text: string): ',' | '\t' {
  if (/\.tsv$/i.test(name) || /tab-separated/i.test(mimeType)) return '\t'
  const first = text.slice(0, text.indexOf('\n') === -1 ? text.length : text.indexOf('\n'))
  return first.split('\t').length > first.split(',').length ? '\t' : ','
}

export function parseTable(
  text: string,
  delimiter: ',' | '\t',
  limit = TABLE_ROW_LIMIT,
): ParsedTable {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  let total = 0
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const endRow = () => {
    row.push(field)
    field = ''
    if (!(row.length === 1 && row[0] === '')) {
      total += 1
      if (rows.length < limit) rows.push(row)
    }
    row = []
  }
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i]
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          quoted = false
        }
      } else {
        field += char
      }
      continue
    }
    if (char === '"' && field === '') quoted = true
    else if (char === delimiter) {
      row.push(field)
      field = ''
    } else if (char === '\n') endRow()
    else if (char === '\r') {
      if (source[i + 1] !== '\n') endRow()
    } else field += char
  }
  if (field !== '' || row.length > 0) endRow()
  return { rows, total }
}
