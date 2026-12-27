export interface SpeechSpan {
  start: number
  end: number
}

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const TENS = ' ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')

function numberToWords(n: number): string {
  if (n < 20) return ONES[n]
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '')
  if (n < 1000) return ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + numberToWords(n % 100) : '')
  if (n < 1e6) return numberToWords(Math.floor(n / 1000)) + ' thousand' + (n % 1000 ? ' ' + numberToWords(n % 1000) : '')
  return numberToWords(Math.floor(n / 1e6)) + ' million'
}

/** How long a written word takes to say, in letters: "57" is spoken "fifty seven". */
export function spokenWeight(word: string): number {
  const spoken = word
    .replace(/,(?=\d{3})/g, '')
    .replace(/\$(\d+)/g, '$1 dollars')
    .replace(/\d+/g, (d) => ` ${d.length > 7 ? [...d].join(' ') : numberToWords(Number(d))} `)
    .replace(/%/g, ' percent ')
    .replace(/[^\p{L}\s]/gu, ' ')
    .trim()
  const parts = spoken.split(/\s+/).filter(Boolean)
  return Math.max(2, parts.reduce((sum, p) => sum + p.length, 0) + parts.length)
}

const PAUSE_COST = (word: string): number => (/[.?!\u2026]["'\u2019\u201d)]*$/.test(word) ? 0 : /[,;:\u2013\u2014-]["'\u2019\u201d)]*$/.test(word) ? 0.15 : 1.2)

/**
 * Decides which words belong to each stretch of speech between two pauses. A pause almost always
 * falls on a comma or a full stop, so the timing starts fresh at every pause instead of drifting.
 * Returns the index after the last word of each stretch, or null when the text cannot be split.
 */
export function splitWordsAtPauses(words: string[], spans: SpeechSpan[]): number[] | null {
  const n = words.length
  const s = spans.length
  if (s < 2 || n < s) return null
  const acc = [0]
  for (const w of words) acc.push(acc[acc.length - 1] + spokenWeight(w))
  const totalSec = spans.reduce((sum, x) => sum + x.end - x.start, 0)
  const secPerLetter = totalSec / acc[n]
  // Sentence ends inside a stretch: the voice normally pauses there
  const ends = [0]
  for (const w of words) ends.push(ends[ends.length - 1] + (PAUSE_COST(w) === 0 ? 1 : 0))

  let prev = new Float64Array(n + 1).fill(Infinity)
  prev[0] = 0
  const back: Int32Array[] = []
  for (let i = 0; i < s; i++) {
    const dur = spans[i].end - spans[i].start
    const cur = new Float64Array(n + 1).fill(Infinity)
    const from = new Int32Array(n + 1).fill(-1)
    for (let k = i + 1; k <= n - (s - 1 - i); k++) {
      const edge = k === n ? 0 : PAUSE_COST(words[k - 1])
      for (let j = k - 1; j >= i; j--) {
        if (prev[j] === Infinity) continue
        const expected = (acc[k] - acc[j]) * secPerLetter
        if (expected > dur * 3 + 2) break
        const off = (dur - expected) / Math.sqrt(0.15 + 0.12 * Math.max(dur, expected))
        const missed = (ends[k - 1] - ends[j]) * 0.35
        const cost = prev[j] + off * off + edge + missed
        if (cost < cur[k]) {
          cur[k] = cost
          from[k] = j
        }
      }
    }
    back.push(from)
    prev = cur
  }
  if (prev[n] === Infinity) return null
  const cuts: number[] = new Array(s)
  let k = n
  for (let i = s - 1; i >= 0; i--) {
    cuts[i] = k
    k = back[i][k]
  }
  return cuts
}
