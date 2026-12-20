import { inflateRawSync } from 'node:zlib'

/**
 * XLSX 읽기 — .xlsx 는 ZIP 안의 XML 이다.
 *
 * 라이브러리를 넣지 않고 필요한 부분(`xl/sharedStrings.xml`, 첫 워크시트의
 * `<row>/<c>`)만 읽는다. 서버리스 함수 크기를 늘리지 않고, 업로드는 인증된
 * 사용자만 하므로 XML 폭탄·경로 조작 같은 위험은 크기·개수 상한으로 막는다.
 * (압축 해제 결과는 32MB, 셀 20,000행까지만 받는다.)
 */

/**
 * 압축 해제 상한 — 32MB → 64MB(2026-12-16). 상품 마스터 일괄 등록이 20MB xlsx 를 받는다.
 * 한 행 10칸 · 20,000행짜리 시트는 풀어도 10MB 안팎이라, 64MB 는 zip 폭탄을 막는 안전판이다.
 */
export const MAX_UNZIPPED_BYTES = 64 * 1024 * 1024
export const MAX_SHEET_ROWS = 20_000

interface ZipEntry {
  name: string
  method: number
  compressedSize: number
  localOffset: number
}

function u16(view: DataView, offset: number): number {
  return view.getUint16(offset, true)
}

function u32(view: DataView, offset: number): number {
  return view.getUint32(offset, true)
}

/** ZIP 중앙 디렉터리를 읽어 항목 목록을 만든다. */
function readCentralDirectory(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const minEocd = Math.max(0, bytes.length - 66_000)
  let eocd = -1
  for (let i = bytes.length - 22; i >= minEocd; i--) {
    if (u32(view, i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('INVALID_XLSX: ZIP 구조가 아닙니다')

  const entries = u16(view, eocd + 10)
  let offset = u32(view, eocd + 16)

  const out: ZipEntry[] = []
  for (let i = 0; i < entries; i++) {
    if (offset + 46 > bytes.length || u32(view, offset) !== 0x02014b50) break
    const method = u16(view, offset + 10)
    const compressedSize = u32(view, offset + 20)
    const nameLength = u16(view, offset + 28)
    const extraLength = u16(view, offset + 30)
    const commentLength = u16(view, offset + 32)
    const localOffset = u32(view, offset + 42)
    const name = new TextDecoder('utf-8').decode(bytes.subarray(offset + 46, offset + 46 + nameLength))
    out.push({ name, method, compressedSize, localOffset })
    offset += 46 + nameLength + extraLength + commentLength
  }
  return out
}

function readEntry(bytes: Uint8Array, entry: ZipEntry): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const local = entry.localOffset
  if (u32(view, local) !== 0x04034b50) throw new Error(`INVALID_XLSX: ${entry.name} 헤더 손상`)
  const nameLength = u16(view, local + 26)
  const extraLength = u16(view, local + 28)
  const start = local + 30 + nameLength + extraLength
  const data = bytes.subarray(start, start + entry.compressedSize)

  if (entry.method === 0) return data
  if (entry.method !== 8) throw new Error(`INVALID_XLSX: 지원하지 않는 압축 방식(${entry.method})`)

  let inflated: Buffer
  try {
    inflated = inflateRawSync(data, { maxOutputLength: MAX_UNZIPPED_BYTES })
  } catch (err) {
    if ((err as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') {
      throw new Error(
        `FILE_TOO_LARGE: 엑셀 압축을 풀면 너무 큽니다(최대 ${Math.round(MAX_UNZIPPED_BYTES / 1024 / 1024)}MB) — 시트를 나눠 올려 주세요`,
      )
    }
    throw err
  }
  return new Uint8Array(inflated.buffer, inflated.byteOffset, inflated.byteLength)
}

const ENTITY: Record<string, string> = {
  '&lt;': '<',
  '&gt;': '>',
  '&amp;': '&',
  '&quot;': '"',
  '&apos;': "'",
  '&#10;': '\n',
}

function decodeXmlText(value: string): string {
  return value
    .replace(/&lt;|&gt;|&amp;|&quot;|&apos;|&#10;/g, (m) => ENTITY[m] ?? m)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number.parseInt(dec, 10)))
}

/** `<si>`/`<is>` 안의 `<t>` 조각을 모두 이어 붙인다(서식이 섞인 셀 대응). */
function textPieces(xml: string): string {
  let out = ''
  const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g
  let match: RegExpExecArray | null
  while ((match = re.exec(xml)) !== null) out += decodeXmlText(match[1])
  return out
}

function parseSharedStrings(xml: string): string[] {
  const out: string[] = []
  const re = /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g
  let match: RegExpExecArray | null
  while ((match = re.exec(xml)) !== null) out.push(textPieces(match[1]))
  return out
}

/** `B12` → 1 (0부터). */
export function columnIndex(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref.toUpperCase())?.[0] ?? ''
  let index = 0
  for (const ch of letters) index = index * 26 + (ch.charCodeAt(0) - 64)
  return index - 1
}

interface Cell {
  ref: string
  type: string
  value: string
  inline: string
}

function parseCell(xml: string): Cell {
  const ref = /\br="([^"]+)"/.exec(xml)?.[1] ?? ''
  const type = /\bt="([^"]+)"/.exec(xml)?.[1] ?? 'n'
  const value = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(xml)?.[1] ?? ''
  const inlineBlock = /<is(?:\s[^>]*)?>([\s\S]*?)<\/is>/.exec(xml)?.[1]
  return {
    ref,
    type,
    value: decodeXmlText(value),
    inline: inlineBlock ? textPieces(inlineBlock) : '',
  }
}

function cellText(cell: Cell, shared: string[]): string {
  if (cell.type === 's') {
    const index = Number.parseInt(cell.value, 10)
    return Number.isFinite(index) ? (shared[index] ?? '') : ''
  }
  if (cell.type === 'inlineStr') return cell.inline
  if (cell.type === 'b') return cell.value === '1' ? 'TRUE' : 'FALSE'
  return cell.value
}

function firstSheetPath(entries: ZipEntry[]): string | null {
  const sheets = entries
    .map((entry) => entry.name)
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
    .sort((a, b) => {
      const na = Number.parseInt(/sheet(\d+)/.exec(a)?.[1] ?? '0', 10)
      const nb = Number.parseInt(/sheet(\d+)/.exec(b)?.[1] ?? '0', 10)
      return na - nb
    })
  return sheets[0] ?? null
}

/** XLSX 바이트 → 행/열 표. */
export function readXlsx(bytes: Uint8Array): string[][] {
  const entries = readCentralDirectory(bytes)
  const byName = new Map(entries.map((entry) => [entry.name, entry]))

  const sharedEntry = byName.get('xl/sharedStrings.xml')
  const shared = sharedEntry ? parseSharedStrings(safeText(readEntry(bytes, sharedEntry))) : []

  const sheetPath = firstSheetPath(entries)
  if (!sheetPath) throw new Error('INVALID_XLSX: 워크시트를 찾지 못했습니다')
  const sheet = safeText(readEntry(bytes, byName.get(sheetPath)!))

  const rows: string[][] = []
  const rowRe = /<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/g
  let rowMatch: RegExpExecArray | null
  while ((rowMatch = rowRe.exec(sheet)) !== null) {
    if (rows.length >= MAX_SHEET_ROWS) break
    const cells: string[] = []
    const cellRe = /<c(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/c>)/g
    let cellMatch: RegExpExecArray | null
    const rowXml = rowMatch[0]
    while ((cellMatch = cellRe.exec(rowXml)) !== null) {
      const cell = parseCell(cellMatch[0])
      const index = cell.ref ? columnIndex(cell.ref) : cells.length
      while (cells.length < index) cells.push('')
      cells[index] = cellText(cell, shared)
    }
    if (cells.some((value) => value.trim() !== '')) rows.push(cells)
  }

  return rows
}

function safeText(bytes: Uint8Array): string {
  return new TextDecoder('utf-8').decode(bytes)
}
