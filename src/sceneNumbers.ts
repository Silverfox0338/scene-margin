/** Scene numbers a writer fixes (12, 12A, A12) and the automatic numbers that fill in around them. */

const pattern = /^[A-Z0-9][A-Z0-9.-]{0,7}$/

/** The stored form of a scene number, or undefined when it can't be one. */
export function cleanSceneNumber(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  const number = value.trim().toUpperCase()
  return pattern.test(number) ? number : undefined
}

type Numbered = { kind: string; text: string; sceneNumber?: string }

const whole = (number: string) => Number(number.match(/^\d+/)?.[0] ?? NaN)

/** The next letter suffix: 12 → 12A, 12A → 12B, 12Z → 12AA. */
export function nextLetter(number: string) {
  const [, stem, letters] = number.match(/^(.*?)([A-Z]*)$/)!
  if (!letters) return `${stem}A`
  const last = letters.at(-1)!
  return last === 'Z' ? `${stem}${letters}A` : `${stem}${letters.slice(0, -1)}${String.fromCharCode(last.charCodeAt(0) + 1)}`
}

/**
 * The label of every numbered scene heading, by block index. A scene without its own number takes the next whole number.
 * It takes a letter after the scene before instead (12A), the way scripts in production do, when a fixed number comes later
 * and either the scene before is fixed or lettered, or the next whole number is already that later fixed one's.
 * So scenes added between fixed scenes never reuse a number those scenes left behind.
 * Once scenes are locked, every new scene takes a letter, the ones added after the last scene too.
 */
export function sceneLabels(blocks: Numbered[], locked = false): Map<number, string> {
  const labels = new Map<number, string>()
  const scenes = blocks.flatMap((block, index) => block.kind === 'scene' && block.text.trim() ? [{ index, fixed: cleanSceneNumber(block.sceneNumber) }] : [])
  const ahead: (string | undefined)[] = []
  for (let order = scenes.length - 1, next: string | undefined; order >= 0; order--) {
    ahead[order] = next
    next = scenes[order].fixed ?? next
  }
  let previous = ''
  let held = false
  scenes.forEach(({ index, fixed }, order) => {
    let label = fixed
    if (!label) {
      const later = ahead[order]
      const next = (Number.isFinite(whole(previous)) ? whole(previous) : order) + 1
      const lettered = (locked && (!!previous || later !== undefined)) || (later !== undefined && (held || /[A-Z]$/.test(previous) || !(whole(later) > next)))
      // Scenes added before a fixed first scene go in front of it: A1, B1.
      label = !lettered ? String(next) : previous ? nextLetter(previous) : `${String.fromCharCode(65 + Math.min(order, 25))}${later}`
    }
    labels.set(index, label)
    previous = label
    held = !!fixed
  })
  return labels
}
