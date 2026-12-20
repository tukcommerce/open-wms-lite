/**
 * CSV/TSV 파서 — 외부 라이브러리 없이, 마켓 엑셀 내려받기에서 실제로 나오는
 * 형식만 정확히 처리한다.
 *
 * - 인코딩: UTF-8(BOM 포함), UTF-16LE/BE(BOM), EUC-KR/CP949(11번가·ESM 내려받기)
 * - 구분자: 쉼표·탭·세미콜론 (첫 줄에서 자동 판별)
 * - 따옴표: `"..."` 안의 구분자·줄바꿈·`""` 이스케이프
 *
 * 표 계산만 하고 '무엇이 무슨 열인지'는 매핑 단계(`excel-orders.ts`)가 맡는다.
 */

/** 파일 앞부분으로 인코딩을 판별해 문자열로 만든다. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3))
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2))
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2))
  }

  // BOM 이 없으면 UTF-8 로 먼저 시도하고, 깨지면 CP949(EUC-KR 상위집합)로 읽는다.
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    try {
      return new TextDecoder('euc-kr').decode(bytes)
    } catch {
      return new TextDecoder('utf-8').decode(bytes)
    }
  }
}

/** 첫 줄에서 구분자를 고른다(따옴표 밖의 문자만 센다). */
export function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? ''
  const counts: Record<string, number> = { ',': 0, '\t': 0, ';': 0, '|': 0 }
  let quoted = false
  for (const ch of firstLine) {
    if (ch === '"') quoted = !quoted
    else if (!quoted && ch in counts) counts[ch]++
  }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]
  return best && best[1] > 0 ? best[0] : ','
}

/** 문자열 → 행/열. 빈 줄은 버리고, 각 칸의 앞뒤 공백은 남긴다(값은 매핑에서 trim). */
export function parseDelimited(text: string, delimiter?: string): string[][] {
  const body = text.replace(/^\uFEFF/, '')
  const sep = delimiter ?? detectDelimiter(body)
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false

  for (let i = 0; i < body.length; i++) {
    const ch = body[i]

    if (quoted) {
      if (ch === '"') {
        if (body[i + 1] === '"') {
          cell += '"'
          i++
        } else {
          quoted = false
        }
      } else {
        cell += ch
      }
      continue
    }

    if (ch === '"') {
      quoted = true
      continue
    }
    if (ch === sep) {
      row.push(cell)
      cell = ''
      continue
    }
    if (ch === '\r') {
      // CRLF·CR 모두 행 끝으로 본다.
      if (body[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
      continue
    }
    if (ch === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
      continue
    }
    cell += ch
  }

  if (cell !== '' || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }

  return rows.filter((cells) => cells.some((value) => value.trim() !== ''))
}
