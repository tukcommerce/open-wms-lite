/**
 * XLS(구형 엑셀, BIFF8) 읽기 — 외부 라이브러리 없이.
 *
 * .xls 는 `OLE2 복합 파일(CFB)` 이고, 그 안 `Workbook` 스트림이 BIFF 레코드의
 * 연속이다. 셀 값으로 쓰이는 레코드만 읽는다.
 *   LABELSST(공유문자열) · LABEL · NUMBER · RK · MULRK · FORMULA(숫자/불리언)
 * 서식·수식 계산·여러 시트 분리는 하지 않는다 — 마켓 주문 내려받기 파일은
 * 값이 채워진 단순 표이기 때문이다.
 *
 * 실무에서는 확장자만 .xls 이고 내용은 HTML 표인 파일도 흔하다. 그 판별은
 * `parseOrderFile` 이 먼저 한다(`parsers/html.ts`).
 */

const CFB_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

export function isCfb(bytes: Uint8Array): boolean {
  if (bytes.length < 512) return false
  return CFB_SIGNATURE.every((value, index) => bytes[index] === value)
}

interface DirectoryEntry {
  name: string
  type: number
  startSector: number
  size: number
}

function readU16(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8)
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0
}

/** CFB 를 풀어 스트림 이름 → 바이트 로. */
export function readCfbStreams(bytes: Uint8Array): Map<string, Uint8Array> {
  if (!isCfb(bytes)) throw new Error('INVALID_XLS: OLE2 구조가 아닙니다')

  const sectorSize = 1 << readU16(bytes, 0x1e)
  const miniSectorSize = 1 << readU16(bytes, 0x20)
  const miniCutoff = readU32(bytes, 0x38)
  const fatSectorCount = readU32(bytes, 0x2c)
  const firstDirSector = readU32(bytes, 0x30)
  const firstMiniFatSector = readU32(bytes, 0x3c)
  const difatSectorCount = readU32(bytes, 0x48)
  const firstDifatSector = readU32(bytes, 0x44)

  const sectorOffset = (sector: number) => (sector + 1) * sectorSize
  const sectorBytes = (sector: number) =>
    bytes.subarray(sectorOffset(sector), sectorOffset(sector) + sectorSize)

  // DIFAT: 헤더 109개 + 추가 DIFAT 섹터 체인
  const fatSectors: number[] = []
  for (let i = 0; i < 109; i++) {
    const sector = readU32(bytes, 0x4c + i * 4)
    if (sector !== 0xffffffff && sector !== 0) fatSectors.push(sector)
  }
  let difatSector = firstDifatSector
  for (let guard = 0; guard < difatSectorCount && difatSector !== 0xffffffff; guard++) {
    const data = sectorBytes(difatSector)
    const perSector = sectorSize / 4 - 1
    for (let i = 0; i < perSector; i++) {
      const sector = readU32(data, i * 4)
      if (sector !== 0xffffffff && sector !== 0) fatSectors.push(sector)
    }
    difatSector = readU32(data, sectorSize - 4)
  }
  if (fatSectors.length === 0) throw new Error('INVALID_XLS: FAT 가 없습니다')

  const fat: number[] = []
  for (const sector of fatSectors.slice(0, fatSectorCount || fatSectors.length)) {
    const data = sectorBytes(sector)
    for (let i = 0; i < sectorSize / 4; i++) fat.push(readU32(data, i * 4))
  }

  const chain = (start: number, table: number[], maxEntries = 1_000_000): number[] => {
    const out: number[] = []
    let current = start
    while (current !== 0xfffffffe && current !== 0xffffffff && out.length < maxEntries) {
      out.push(current)
      const next = table[current]
      if (next === undefined || next === current) break
      current = next
    }
    return out
  }

  const readChain = (start: number, table: number[]) => {
    const sectors = chain(start, table)
    const out = new Uint8Array(sectors.length * sectorSize)
    sectors.forEach((sector, index) => out.set(sectorBytes(sector), index * sectorSize))
    return out
  }

  const directory = readChain(firstDirSector, fat)
  const entries: DirectoryEntry[] = []
  for (let offset = 0; offset + 128 <= directory.length; offset += 128) {
    const nameLength = readU16(directory, offset + 64)
    const type = directory[offset + 66]
    if (type === 0) continue
    const name = new TextDecoder('utf-16le').decode(directory.subarray(offset, offset + Math.max(0, nameLength - 2)))
    entries.push({
      name,
      type,
      startSector: readU32(directory, offset + 116),
      size: readU32(directory, offset + 120),
    })
  }

  const miniFatSectors = firstMiniFatSector === 0xfffffffe ? [] : chain(firstMiniFatSector, fat)
  const miniFat: number[] = []
  for (const sector of miniFatSectors) {
    const data = sectorBytes(sector)
    for (let i = 0; i < sectorSize / 4; i++) miniFat.push(readU32(data, i * 4))
  }

  const root = entries.find((entry) => entry.type === 5)
  const miniStream = root ? readChain(root.startSector, fat) : new Uint8Array(0)

  const streams = new Map<string, Uint8Array>()
  for (const entry of entries) {
    if (entry.type !== 2) continue
    if (entry.size === 0) {
      streams.set(entry.name, new Uint8Array(0))
      continue
    }
    if (entry.size < miniCutoff) {
      const sectors = chain(entry.startSector, miniFat)
      const out = new Uint8Array(sectors.length * miniSectorSize)
      sectors.forEach((sector, index) => {
        out.set(miniStream.subarray(sector * miniSectorSize, (sector + 1) * miniSectorSize), index * miniSectorSize)
      })
      streams.set(entry.name, out.subarray(0, entry.size))
    } else {
      streams.set(entry.name, readChain(entry.startSector, fat).subarray(0, entry.size))
    }
  }

  return streams
}

/* ── BIFF 레코드 ─────────────────────────────────────────────────────────── */

interface BiffChunks {
  data: Uint8Array
  /** CONTINUE 레코드가 시작하는 위치 집합 */
  boundaries: Set<number>
}

function concatRecords(records: Array<{ start: number; length: number }>, workbook: Uint8Array): BiffChunks {
  const total = records.reduce((sum, record) => sum + record.length, 0)
  const data = new Uint8Array(total)
  const boundaries = new Set<number>()
  let cursor = 0
  for (const record of records) {
    if (cursor > 0) boundaries.add(cursor)
    data.set(workbook.subarray(record.start, record.start + record.length), cursor)
    cursor += record.length
  }
  return { data, boundaries }
}

/** SST(+CONTINUE) 를 읽어 공유 문자열 배열을 만든다. */
function parseSst(chunks: BiffChunks): string[] {
  const { data, boundaries } = chunks
  let pos = 8 // cstTotal(4) + cstUnique(4)
  let count = 0

  // cstUnique 는 data 첫 8바이트
  if (data.length >= 8) count = readU32(data, 4)

  const strings: string[] = []
  const decoder = new TextDecoder('utf-16le')

  while (strings.length < count && pos < data.length) {
    const cch = readU16(data, pos)
    pos += 2
    const flags = data[pos]
    pos += 1
    let high = (flags & 0x01) !== 0
    const wide = (flags & 0x08) !== 0
    const ext = (flags & 0x04) !== 0
    let runs = 0
    if (wide) {
      runs = readU16(data, pos)
      pos += 2
    }
    let extSize = 0
    if (ext) {
      extSize = readU32(data, pos)
      pos += 4
    }

    let value = ''
    let remaining = cch
    while (remaining > 0) {
      if (boundaries.has(pos)) {
        // 문자열이 CONTINUE 경계를 넘으면 새 폭 플래그가 먼저 온다.
        high = (data[pos] & 0x01) !== 0
        pos += 1
      }
      if (high) {
        value += decoder.decode(data.subarray(pos, pos + 2))
        pos += 2
      } else {
        value += String.fromCharCode(data[pos])
        pos += 1
      }
      remaining--
    }

    // 서식(runs)·확장 정보 건너뛰기(경계에 끼면 경계 바이트도 건너뛴다)
    let skip = runs * 4 + extSize
    while (skip > 0 && pos < data.length) {
      if (boundaries.has(pos)) {
        pos += 1
        continue
      }
      pos += 1
      skip--
    }

    strings.push(value)
  }

  return strings
}

function rkNumber(rk: number): number {
  if (rk & 0x02) return (rk | 0) >> 2
  const view = new DataView(new ArrayBuffer(8))
  view.setUint32(0, 0, true)
  view.setUint32(4, (rk & 0xfffffffc) >>> 0, true)
  return view.getFloat64(0, true)
}

function formatNumber(value: number): string {
  if (Number.isInteger(value)) return String(value)
  return String(Math.round(value * 1e6) / 1e6)
}

/** BIFF8 워크북 스트림 → 행/열 표. */
export function readBiffSheet(workbook: Uint8Array): string[][] {
  const cells = new Map<string, string>()
  let sst: string[] = []
  let pendingSstRecords: Array<{ start: number; length: number }> | null = null

  let offset = 0
  while (offset + 4 <= workbook.length) {
    const type = readU16(workbook, offset)
    const length = readU16(workbook, offset + 2)
    const start = offset + 4
    if (start + length > workbook.length) break
    const body = workbook.subarray(start, start + length)

    if (type === 0x00fc) {
      // SST — 뒤따르는 CONTINUE 들을 모아 한 번에 읽는다
      pendingSstRecords = [{ start, length }]
    } else if (type === 0x003c && pendingSstRecords) {
      pendingSstRecords.push({ start, length })
    } else if (pendingSstRecords) {
      sst = parseSst(concatRecords(pendingSstRecords, workbook))
      pendingSstRecords = null
    }

    switch (type) {
      case 0x00fd: {
        // LABELSST
        const row = readU16(body, 0)
        const col = readU16(body, 2)
        const index = readU32(body, 6)
        cells.set(`${row}:${col}`, sst[index] ?? '')
        break
      }
      case 0x0204: {
        // LABEL
        const row = readU16(body, 0)
        const col = readU16(body, 2)
        const cch = readU16(body, 6)
        const high = (body[8] & 0x01) !== 0
        const text = high
          ? new TextDecoder('utf-16le').decode(body.subarray(9, 9 + cch * 2))
          : String.fromCharCode(...body.subarray(9, 9 + cch))
        cells.set(`${row}:${col}`, text)
        break
      }
      case 0x0203: {
        // NUMBER
        const row = readU16(body, 0)
        const col = readU16(body, 2)
        const view = new DataView(body.buffer, body.byteOffset + 6, 8)
        cells.set(`${row}:${col}`, formatNumber(view.getFloat64(0, true)))
        break
      }
      case 0x027e: {
        // RK
        const row = readU16(body, 0)
        const col = readU16(body, 2)
        cells.set(`${row}:${col}`, formatNumber(rkNumber(readU32(body, 6))))
        break
      }
      case 0x00bd: {
        // MULRK
        const row = readU16(body, 0)
        const firstCol = readU16(body, 2)
        const count = (length - 6) / 6
        for (let i = 0; i < count; i++) {
          const col = firstCol + i
          cells.set(`${row}:${col}`, formatNumber(rkNumber(readU32(body, 4 + i * 6 + 2))))
        }
        break
      }
      case 0x0006: {
        // FORMULA — 문자열 결과는 뒤따르는 STRING 레코드라 여기서는 숫자/불리언만
        const row = readU16(body, 0)
        const col = readU16(body, 2)
        const view = new DataView(body.buffer, body.byteOffset + 6, 8)
        if (body[12] === 0xff && body[13] === 0xff) {
          const kind = body[6]
          if (kind === 1) cells.set(`${row}:${col}`, body[8] ? 'TRUE' : 'FALSE')
        } else {
          cells.set(`${row}:${col}`, formatNumber(view.getFloat64(0, true)))
        }
        break
      }
      case 0x0205: {
        // BOOLERR
        const row = readU16(body, 0)
        const col = readU16(body, 2)
        cells.set(`${row}:${col}`, body[7] ? '' : body[6] ? 'TRUE' : 'FALSE')
        break
      }
      default:
        break
    }

    offset = start + length
  }

  if (pendingSstRecords) sst = parseSst(concatRecords(pendingSstRecords, workbook))

  if (cells.size === 0) return []

  let maxRow = 0
  let maxCol = 0
  for (const key of cells.keys()) {
    const [row, col] = key.split(':').map(Number)
    if (row > maxRow) maxRow = row
    if (col > maxCol) maxCol = col
  }

  const rows: string[][] = []
  for (let row = 0; row <= maxRow; row++) {
    const cellsRow: string[] = []
    for (let col = 0; col <= maxCol; col++) cellsRow.push(cells.get(`${row}:${col}`) ?? '')
    if (cellsRow.some((value) => value.trim() !== '')) rows.push(cellsRow)
  }
  return rows
}

/** .xls 바이트 → 행/열 표. */
export function readXls(bytes: Uint8Array): string[][] {
  const streams = readCfbStreams(bytes)
  const workbook = streams.get('Workbook') ?? streams.get('Book')
  if (!workbook) throw new Error('INVALID_XLS: Workbook 스트림을 찾지 못했습니다')
  return readBiffSheet(workbook)
}
