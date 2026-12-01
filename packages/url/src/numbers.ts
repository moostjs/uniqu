const EXPONENT_RE = /^(-?)(\d+)(?:\.(\d+))?e([+-]\d+)$/u

/**
 * Plain-decimal text of a finite number. `String(n)` switches to exponent form
 * (`1e+21`, `1.5e-7`), which the lexer reads as a bare word, not a number. The
 * digits of the shortest round-trip form are shifted instead (string work, no
 * `toFixed` rounding), so `parseUrl` reads it back as the same number — or, for an
 * integer beyond ±(2^53 − 1), as its text ({@link numberLiteral}).
 */
// Differs from `fmtNumber` in @uniqu/core's arith.ts on purpose: that one keeps exponent
// form (shorter, read by the arithmetic parser); a filter value must lex as a number.
export function numberToPlain(n: number): string {
  const s = String(n)
  // Fast path: only exponent forms need rewriting.
  if (!s.includes('e')) return s
  const m = EXPONENT_RE.exec(s)
  if (!m) return s
  const [, sign, int, frac = '', exp] = m
  const digits = int + frac
  const point = int.length + Number(exp)
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`
  if (point >= digits.length) return `${sign}${digits}${'0'.repeat(point - digits.length)}`
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`
}

/** A literal this short holds at most 15 digits, and a double keeps any 15 digits exactly. */
const ALWAYS_EXACT_LENGTH = 15

/**
 * The value of an unquoted number literal (`-?(0|[1-9]\d*)(\.\d+)?`): the JS number when it
 * holds the literal exactly, else the literal's text. An integer must be safe (2^53 is text:
 * 2^53 + 1 rounds to it); a fraction must read back as the same digits, trailing zeros aside
 * (`1.50` is 1.5, `0.30000000000000004` a number, `12345678901234567.89` text).
 */
export function numberLiteral(text: string): number | string {
  const n = Number(text)
  if (text.length <= ALWAYS_EXACT_LENGTH) return n
  const point = text.indexOf('.')
  // Drop trailing fraction zeros with a loop: a regex backtracks quadratically on a long zero run.
  let end = text.length
  if (point !== -1) {
    while (text[end - 1] === '0') end--
  }
  // An integer, `7` or `7.000`.
  if (point === -1 || end === point + 1) return Number.isSafeInteger(n) ? n : text
  return numberToPlain(n) === text.slice(0, end) ? n : text
}
