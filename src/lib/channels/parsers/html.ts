/**
 * HTML·SpreadsheetML 표 읽기.
 *
 * 마켓의 "엑셀 다운로드"가 확장자만 .xls 이고 실제로는 HTML 표이거나
 * Excel 2003 XML(SpreadsheetML)인 경우가 흔하다. 그런 파일을 '엑셀 파일이
 * 아니다'로 거절하면 사용자는 이유를 알 수 없으니, 표만 뽑아 넘긴다.
 */

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&([a-zA-Z]+);/g, (match, name: string) => ENTITIES[name] ?? match)
}

function textOf(fragment: string): string {
  return decodeEntities(fragment.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

export function isHtmlTable(bytes: Uint8Array): boolean {
  const head = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, Math.min(bytes.length, 4096)))
    .toLowerCase()
  if (head.includes('<table')) return true
  if (head.includes('urn:schemas-microsoft-com:office:spreadsheet')) return true
  if (head.includes('<html')) return true
  return false
}

function parseSpreadsheetMl(xml: string): string[][] {
  const rows: string[][] = []
  const rowRe = /<(?:\w+:)?Row(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?Row>/gi
  let rowMatch: RegExpExecArray | null
  while ((rowMatch = rowRe.exec(xml)) !== null) {
    const cells: string[] = []
    const cellRe = /<(?:\w+:)?Cell(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?Cell>/gi
    let cellMatch: RegExpExecArray | null
    while ((cellMatch = cellRe.exec(rowMatch[1])) !== null) {
      const span = /(?:ss:)?Index="(\d+)"/i.exec(cellMatch[0])
      const data = /<(?:\w+:)?Data(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?Data>/i.exec(cellMatch[1])
      const value = data ? textOf(data[1]) : ''
      if (span) {
        const index = Number.parseInt(span[1], 10) - 1
        while (cells.length < index) cells.push('')
        cells[index] = value
      } else {
        cells.push(value)
      }
    }
    if (cells.some((value) => value !== '')) rows.push(cells)
  }
  return rows
}

function parseHtmlTables(html: string): string[][] {
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')

  const tables: string[][][] = []
  const tableRe = /<table[\s\S]*?<\/table>/gi
  let tableMatch: RegExpExecArray | null
  while ((tableMatch = tableRe.exec(cleaned)) !== null) {
    const rows: string[][] = []
    const rowRe = /<tr(?:\s[^>]*)?>([\s\S]*?)<\/tr>/gi
    let rowMatch: RegExpExecArray | null
    while ((rowMatch = rowRe.exec(tableMatch[0])) !== null) {
      const cells: string[] = []
      const cellRe = /<t[dh](?:\s[^>]*)?>([\s\S]*?)<\/t[dh]>/gi
      let cellMatch: RegExpExecArray | null
      while ((cellMatch = cellRe.exec(rowMatch[1])) !== null) cells.push(textOf(cellMatch[1]))
      if (cells.some((value) => value !== '')) rows.push(cells)
    }
    if (rows.length > 0) tables.push(rows)
  }

  if (tables.length === 0) return []
  // 주문 내역은 보통 가장 큰 표 하나에 담긴다.
  return tables.sort((a, b) => b.length - a.length)[0]
}

/** HTML/SpreadsheetML 바이트 → 행/열 표. */
export function readHtmlTable(bytes: Uint8Array): string[][] {
  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 4096))
  const xml = new TextDecoder('utf-8').decode(bytes)
  if (/urn:schemas-microsoft-com:office:spreadsheet/i.test(head)) {
    const rows = parseSpreadsheetMl(xml)
    if (rows.length > 0) return rows
  }
  return parseHtmlTables(xml)
}
