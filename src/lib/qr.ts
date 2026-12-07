/**
 * A QR encoder, written out rather than installed.
 *
 * Every printed thing this platform hands a student — a flyer on a campus
 * board, a tear-off tab, a table tent — is useless without the two seconds it
 * takes to point a phone at it. So the materials need QR codes, and a QR code
 * on a flyer has exactly two acceptable sources: a library in the bundle, or
 * generated here. It is NOT allowed to be an image fetched from a third-party
 * chart API at print time, which is how most codebases do this: that makes a
 * printed flyer's correctness depend on someone else's outage, prints a broken
 * box when it happens, and tells an outside party every listing we promote.
 *
 * Scope is deliberately the smallest thing that covers the job:
 *
 *   • **Byte mode only.** Everything encoded here is a URL. Alphanumeric mode
 *     would pack an uppercase URL tighter, but our URLs carry lowercase slugs
 *     and `utm_` keys, so byte mode is what they would use anyway.
 *   • **Versions 1–10, ECC L and M.** v10-M holds 213 bytes; the longest link
 *     this app builds is a listing URL with four UTM parameters, around 140.
 *     Anything past that is a bug in the caller, not a reason to carry the
 *     tables for 40 versions.
 *   • **No decoder.** `scripts/verify-growth.mjs` walks the same placement
 *     path backwards to prove a symbol reads back to its payload.
 *
 * Correctness notes for anyone editing this: the block-splitting rule below is
 * computed, not tabulated, and it reproduces the published tables for every
 * version/ECC pair this file supports. `TOTAL_CODEWORDS`, `DATA_CODEWORDS` and
 * `BLOCKS` are the only memorised numbers, and `verify:growth` checks them for
 * internal consistency (data + ec = total, ec divides evenly into blocks).
 */

// ─── CAPACITY TABLES ──────────────────────────────────────────────────────────

export type Ecc = 'L' | 'M'

/** Total codewords (data + error correction) per version. ECC-independent. */
export const TOTAL_CODEWORDS = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346] as const

/** Data codewords per version, by ECC level. */
export const DATA_CODEWORDS: Record<Ecc, readonly number[]> = {
  L: [19, 34, 55, 80, 108, 136, 156, 194, 232, 274],
  M: [16, 28, 44, 64, 86, 108, 124, 154, 182, 216],
}

/** Error-correction block count per version, by ECC level. */
export const BLOCKS: Record<Ecc, readonly number[]> = {
  L: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4],
  M: [1, 1, 1, 1, 2, 4, 4, 4, 5, 5],
}

export const MAX_VERSION = 10

/** Alignment-pattern centre coordinates, by version (1 has none). */
const ALIGNMENT: Record<number, readonly number[]> = {
  1: [],
  2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30],
  6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50],
}

/** Bits the character-count indicator takes in byte mode. */
function countBits(version: number): number {
  return version <= 9 ? 8 : 16
}

export function sizeOf(version: number): number {
  return version * 4 + 17
}

export type BlockSpec = {
  /** Data codewords in this block. */
  data: number
  /** Error-correction codewords in this block. Equal across every block. */
  ec: number
}

/**
 * How a version's data codewords divide into error-correction blocks.
 *
 * The standard's rule: with `b` blocks and `d` data codewords, `d % b` of the
 * blocks carry one extra codeword, and those are the *last* ones. Computing it
 * reproduces the published tables — v8-M is 2×38 + 2×39, v9-M is 3×36 + 2×37,
 * v10-M is 4×43 + 1×44 — so there is no table here to mistype.
 */
export function blockSpecs(version: number, ecc: Ecc): BlockSpec[] {
  const i = version - 1
  const total = TOTAL_CODEWORDS[i]
  const data = DATA_CODEWORDS[ecc][i]
  const blocks = BLOCKS[ecc][i]
  const ec = (total - data) / blocks
  const short = Math.floor(data / blocks)
  const long = data % blocks
  return Array.from({ length: blocks }, (_, n) => ({
    data: n < blocks - long ? short : short + 1,
    ec,
  }))
}

/** Payload bytes a version holds, after the mode and count indicators. */
export function capacityBytes(version: number, ecc: Ecc): number {
  const data = DATA_CODEWORDS[ecc][version - 1]
  const overhead = 4 + countBits(version)
  return Math.floor((data * 8 - overhead) / 8)
}

/** Smallest version that holds `byteLength`, or null if nothing here does. */
export function fitVersion(byteLength: number, ecc: Ecc): number | null {
  for (let v = 1; v <= MAX_VERSION; v++) if (capacityBytes(v, ecc) >= byteLength) return v
  return null
}

// ─── GF(256) ──────────────────────────────────────────────────────────────────
// Reed–Solomon over the QR field: primitive polynomial 0x11d, generator α = 2.

const EXP = new Uint8Array(512)
const LOG = new Uint8Array(256)
;(() => {
  let x = 1
  for (let i = 0; i < 255; i++) {
    EXP[i] = x
    LOG[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]
})()

function gmul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0
  return EXP[LOG[a] + LOG[b]]
}

/** The generator polynomial for `degree` error-correction codewords. */
function generatorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1])
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1)
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j]
      next[j + 1] ^= gmul(poly[j], EXP[i])
    }
    poly = next
  }
  return poly
}

/** Remainder of `data` · x^degree divided by the generator — the EC codewords. */
export function rsEncode(data: Uint8Array, degree: number): Uint8Array {
  const gen = generatorPoly(degree)
  const rem = new Uint8Array(degree)
  for (const byte of data) {
    const factor = byte ^ rem[0]
    rem.copyWithin(0, 1)
    rem[degree - 1] = 0
    if (factor !== 0) {
      // gen[0] is always 1, so the leading term is already accounted for.
      for (let i = 0; i < degree; i++) rem[i] ^= gmul(gen[i + 1], factor)
    }
  }
  return rem
}

// ─── BITSTREAM ────────────────────────────────────────────────────────────────

/**
 * The data codewords for a payload: mode, count, bytes, terminator, padding.
 *
 * Exported because the verifier compares what it reads out of a finished
 * symbol against this, which is the whole point of having it as a function.
 */
export function dataCodewords(bytes: Uint8Array, version: number, ecc: Ecc): Uint8Array {
  const capacity = DATA_CODEWORDS[ecc][version - 1]
  const bits: number[] = []
  const push = (value: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1)
  }

  push(0b0100, 4)                       // byte mode
  push(bytes.length, countBits(version))
  for (const b of bytes) push(b, 8)

  // Terminator, but never past the capacity: a symbol filled to the last bit
  // takes a shorter terminator, and the spec allows it to be omitted entirely.
  const limit = capacity * 8
  for (let i = 0; i < 4 && bits.length < limit; i++) bits.push(0)
  while (bits.length % 8 !== 0 && bits.length < limit) bits.push(0)

  const out = new Uint8Array(capacity)
  for (let i = 0; i < bits.length; i++) {
    if (bits[i]) out[i >> 3] |= 0x80 >> (i & 7)
  }
  // Pad bytes alternate 0xEC / 0x11 — specified values, not filler of choice.
  const firstPad = Math.ceil(bits.length / 8)
  for (let i = firstPad; i < capacity; i++) {
    out[i] = (i - firstPad) % 2 === 0 ? 0xec : 0x11
  }
  return out
}

/** Data blocks interleaved, then EC blocks interleaved — the final codeword stream. */
export function interleave(data: Uint8Array, version: number, ecc: Ecc): Uint8Array {
  const specs = blockSpecs(version, ecc)
  const dataBlocks: Uint8Array[] = []
  const ecBlocks: Uint8Array[] = []
  let at = 0
  for (const spec of specs) {
    const block = data.subarray(at, at + spec.data)
    at += spec.data
    dataBlocks.push(block)
    ecBlocks.push(rsEncode(block, spec.ec))
  }

  const out: number[] = []
  const maxData = Math.max(...specs.map(s => s.data))
  for (let i = 0; i < maxData; i++) {
    for (const block of dataBlocks) if (i < block.length) out.push(block[i])
  }
  const maxEc = Math.max(...specs.map(s => s.ec))
  for (let i = 0; i < maxEc; i++) {
    for (const block of ecBlocks) if (i < block.length) out.push(block[i])
  }
  return new Uint8Array(out)
}

// ─── FORMAT AND VERSION INFORMATION ───────────────────────────────────────────

/**
 * The 15-bit format information: 2 bits of ECC level, 3 of mask, 10 of BCH,
 * the whole thing XORed with 0x5412 so it is never all-zero.
 */
export function formatBits(ecc: Ecc, mask: number): number {
  const eccBits = ecc === 'M' ? 0b00 : 0b01   // L = 01, M = 00, per the spec
  const value = (eccBits << 3) | mask
  // Remainder of value·x^10 modulo the generator 0b10100110111 (degree 10).
  // Reducing from bit 14 down to bit 10 — the five bits `value` occupies once
  // shifted — leaves a 10-bit remainder.
  let rem = value << 10
  for (let bit = 14; bit >= 10; bit--) {
    if (rem & (1 << bit)) rem ^= 0b10100110111 << (bit - 10)
  }
  return ((value << 10) | (rem & 0x3ff)) ^ 0b101010000010010
}

/** The 18-bit version information, present only from version 7. */
export function versionBits(version: number): number {
  // Same shape as the format BCH: generator 0b1111100100101 (degree 12),
  // reducing bits 17 down to 12.
  let rem = version << 12
  for (let bit = 17; bit >= 12; bit--) {
    if (rem & (1 << bit)) rem ^= 0b1111100100101 << (bit - 12)
  }
  return (version << 12) | (rem & 0xfff)
}

// ─── MATRIX ───────────────────────────────────────────────────────────────────

/** 0 = light, 1 = dark, null = not yet written (i.e. available to data). */
type Cell = 0 | 1 | null

function blank(size: number): Cell[][] {
  return Array.from({ length: size }, () => Array.from({ length: size }, () => null as Cell))
}

function drawFinder(m: Cell[][], row: number, col: number) {
  for (let r = -1; r <= 7; r++) {
    for (let c = -1; c <= 7; c++) {
      const rr = row + r
      const cc = col + c
      if (rr < 0 || cc < 0 || rr >= m.length || cc >= m.length) continue
      const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3))
      // Rings 0..3 are the 7×7 eye; ring 4 is the separator around it.
      m[rr][cc] = ring === 2 || ring === 4 ? 0 : ring <= 3 ? 1 : 0
    }
  }
}

function drawAlignment(m: Cell[][], row: number, col: number) {
  for (let r = -2; r <= 2; r++) {
    for (let c = -2; c <= 2; c++) {
      const ring = Math.max(Math.abs(r), Math.abs(c))
      m[row + r][col + c] = ring === 1 ? 0 : 1
    }
  }
}

/**
 * Everything that is not data: finders, separators, timing, alignment, the
 * dark module, and the reserved format/version areas (written as 0 here and
 * overwritten later — reserving them is what keeps the data walk off them).
 */
function drawFunctionPatterns(m: Cell[][], version: number) {
  const size = m.length

  drawFinder(m, 0, 0)
  drawFinder(m, 0, size - 7)
  drawFinder(m, size - 7, 0)

  // Timing patterns, in the gaps the finders left.
  for (let i = 8; i < size - 8; i++) {
    const bit: Cell = i % 2 === 0 ? 1 : 0
    m[6][i] = bit
    m[i][6] = bit
  }

  const centres = ALIGNMENT[version]
  for (const r of centres) {
    for (const c of centres) {
      // The three corners are finder territory.
      if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue
      drawAlignment(m, r, c)
    }
  }

  // Reserve the format areas.
  for (let i = 0; i < 9; i++) {
    if (m[8][i] === null) m[8][i] = 0
    if (m[i][8] === null) m[i][8] = 0
  }
  for (let i = 0; i < 8; i++) {
    m[8][size - 1 - i] = 0
    m[size - 1 - i][8] = 0
  }
  m[size - 8][8] = 1 // the dark module

  if (version >= 7) {
    for (let i = 0; i < 18; i++) {
      m[Math.floor(i / 3)][size - 11 + (i % 3)] = 0
      m[size - 11 + (i % 3)][Math.floor(i / 3)] = 0
    }
  }
}

/**
 * The order data bits are written in: upward and downward through two-module
 * columns from the right edge, skipping the vertical timing pattern at column
 * 6 and every function module.
 *
 * Exported so the verifier can read a symbol back along the same path. A bug
 * shared by both directions would hide, which is why the verifier also checks
 * the finders, timing and format bits independently.
 */
export function moduleSequence(version: number): Array<[row: number, col: number]> {
  const size = sizeOf(version)
  const m = blank(size)
  drawFunctionPatterns(m, version)

  const seq: Array<[number, number]> = []
  let upward = true
  for (let right = size - 1; right >= 1; right -= 2) {
    // Column 6 is the timing pattern; the column pair shifts left past it.
    const col = right <= 6 ? right - 1 : right
    for (let i = 0; i < size; i++) {
      const row = upward ? size - 1 - i : i
      for (const c of [col, col - 1]) {
        if (m[row][c] === null) seq.push([row, c])
      }
    }
    upward = !upward
  }
  return seq
}

/** The mask condition: true means this module is inverted. */
export function maskAt(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0: return (row + col) % 2 === 0
    case 1: return row % 2 === 0
    case 2: return col % 3 === 0
    case 3: return (row + col) % 3 === 0
    case 4: return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0
    case 5: return ((row * col) % 2) + ((row * col) % 3) === 0
    case 6: return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0
    case 7: return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0
    default: throw new Error(`bad mask ${mask}`)
  }
}

/** The four penalty rules. Lower is better; the chosen mask is the minimum. */
export function penalty(m: readonly (readonly number[])[]): number {
  const size = m.length
  let score = 0

  // Rule 1 — runs of five or more same-coloured modules in a line.
  for (let i = 0; i < size; i++) {
    for (const read of [(j: number) => m[i][j], (j: number) => m[j][i]]) {
      let run = 1
      for (let j = 1; j < size; j++) {
        if (read(j) === read(j - 1)) {
          run++
          if (run === 5) score += 3
          else if (run > 5) score += 1
        } else run = 1
      }
    }
  }

  // Rule 2 — every 2×2 block of one colour.
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = m[r][c]
      if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3
    }
  }

  // Rule 3 — the finder-lookalike 1:1:3:1:1 run with four light modules beside it.
  const pattern = [1, 0, 1, 1, 1, 0, 1]
  const light4 = [0, 0, 0, 0]
  const matches = (read: (j: number) => number, at: number, want: number[]) =>
    want.every((w, k) => read(at + k) === w)
  for (let i = 0; i < size; i++) {
    for (const read of [(j: number) => m[i][j], (j: number) => m[j][i]]) {
      for (let j = 0; j + 7 <= size; j++) {
        if (!matches(read, j, pattern)) continue
        const before = j - 4 >= 0 && matches(read, j - 4, light4)
        const after = j + 7 + 4 <= size && matches(read, j + 7, light4)
        if (before || after) score += 40
      }
    }
  }

  // Rule 4 — how far the dark proportion strays from half, per 5%.
  let dark = 0
  for (const row of m) for (const v of row) dark += v
  const ratio = (dark * 100) / (size * size)
  score += Math.floor(Math.abs(ratio - 50) / 5) * 10

  return score
}

export type QrSymbol = {
  version: number
  ecc: Ecc
  mask: number
  size: number
  /** Row-major modules: 1 = dark. */
  modules: number[][]
  /** What was encoded, for callers that log or caption it. */
  text: string
  /**
   * The penalty of all eight mask candidates, in mask order.
   *
   * Carried out of the encoder so the verifier can assert the chosen mask is
   * the minimum. It cannot reconstruct the candidates itself: the format bits
   * differ per mask and sit outside the data path, so un-masking a finished
   * symbol does not recover what was scored.
   */
  maskScores: number[]
}

/**
 * Encode `text` as a QR symbol.
 *
 * Throws rather than returning a placeholder when the payload does not fit: a
 * silently truncated QR code is a flyer that leads somewhere wrong, which is
 * worse than a page that refuses to build the material at all.
 */
export function encodeQr(text: string, opts: { ecc?: Ecc; minVersion?: number } = {}): QrSymbol {
  const ecc = opts.ecc ?? 'M'
  const bytes = new TextEncoder().encode(text)
  const fitted = fitVersion(bytes.length, ecc)
  if (fitted === null) {
    throw new Error(
      `QR payload too long: ${bytes.length} bytes, max ${capacityBytes(MAX_VERSION, ecc)} at ECC ${ecc}`,
    )
  }
  const version = Math.max(fitted, opts.minVersion ?? 1)
  const size = sizeOf(version)

  const stream = interleave(dataCodewords(bytes, version, ecc), version, ecc)
  const base = blank(size)
  drawFunctionPatterns(base, version)

  const seq = moduleSequence(version)
  const bits: number[] = []
  for (const byte of stream) for (let i = 7; i >= 0; i--) bits.push((byte >> i) & 1)
  // Remainder modules past the last codeword stay light.
  for (let i = 0; i < seq.length; i++) {
    const [r, c] = seq[i]
    base[r][c] = ((bits[i] ?? 0) as Cell)
  }

  // Try all eight masks and keep the least penalised, which is what the spec
  // asks for and what makes a code read reliably off a phone camera.
  let best: { mask: number; modules: number[][]; score: number } | null = null
  const maskScores: number[] = []
  for (let mask = 0; mask < 8; mask++) {
    const candidate = base.map(row => row.map(v => (v ?? 0) as number))
    for (const [r, c] of seq) if (maskAt(mask, r, c)) candidate[r][c] ^= 1
    writeFormat(candidate, ecc, mask)
    if (version >= 7) writeVersion(candidate, version)
    const score = penalty(candidate)
    maskScores.push(score)
    if (!best || score < best.score) best = { mask, modules: candidate, score }
  }

  return { version, ecc, mask: best!.mask, size, modules: best!.modules, text, maskScores }
}

function writeFormat(m: number[][], ecc: Ecc, mask: number) {
  const size = m.length
  const bits = formatBits(ecc, mask)
  // Bit 0 is the least significant. The two copies sit at coordinates
  // irregular enough that spelling them out beats a formula.
  for (let i = 0; i <= 5; i++) m[8][i] = (bits >> i) & 1
  m[8][7] = (bits >> 6) & 1
  m[8][8] = (bits >> 7) & 1
  m[7][8] = (bits >> 8) & 1
  for (let i = 9; i <= 14; i++) m[14 - i][8] = (bits >> i) & 1

  for (let i = 0; i <= 7; i++) m[size - 1 - i][8] = (bits >> i) & 1
  for (let i = 8; i <= 14; i++) m[8][size - 15 + i] = (bits >> i) & 1
  m[size - 8][8] = 1 // dark module, never masked
}

function writeVersion(m: number[][], version: number) {
  const size = m.length
  const bits = versionBits(version)
  for (let i = 0; i < 18; i++) {
    const bit = (bits >> i) & 1
    const a = Math.floor(i / 3)
    const b = size - 11 + (i % 3)
    m[a][b] = bit
    m[b][a] = bit
  }
}

// ─── RENDERING ────────────────────────────────────────────────────────────────

/**
 * An SVG string for a symbol.
 *
 * One `<path>` of rectangles rather than a rect per module: a v10 code is 57×57
 * and roughly 1,600 dark modules, and 1,600 elements is enough to make a print
 * preview holding eight flyers crawl. `shape-rendering="crispEdges"` keeps the
 * module edges hard when a browser scales it into a print layout.
 *
 * The quiet zone is 4 modules, the spec's minimum, and not negotiable when the
 * code is going on paper next to other ink.
 */
export function qrToSvg(sym: QrSymbol, opts: { px?: number; quiet?: number; dark?: string; light?: string } = {}): string {
  const quiet = opts.quiet ?? 4
  const span = sym.size + quiet * 2
  const px = opts.px ?? span * 4
  const dark = opts.dark ?? '#000000'
  const light = opts.light ?? '#ffffff'

  let d = ''
  for (let r = 0; r < sym.size; r++) {
    for (let c = 0; c < sym.size; c++) {
      if (sym.modules[r][c]) d += `M${c + quiet} ${r + quiet}h1v1h-1z`
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${span} ${span}" ` +
    `shape-rendering="crispEdges" role="img" aria-label="QR code">` +
    `<rect width="${span}" height="${span}" fill="${light}"/>` +
    `<path d="${d}" fill="${dark}"/></svg>`
  )
}

/** The same SVG as a data URI, for an `<img src>` or a CSS background. */
export function qrDataUri(sym: QrSymbol, opts?: Parameters<typeof qrToSvg>[1]): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(qrToSvg(sym, opts))}`
}
