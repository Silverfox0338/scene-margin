const isCue = block => block.kind === 'character' || block.kind === 'speaker'
/** The name without extensions such as (V.O.), and where it ends in the text. */
function cue(text) {
  const match = text.match(/^(\s*)(.*?)\s*(\([^)]*\)\s*)*$/s)
  return { from: match[1].length, to: match[1].length + match[2].length, name: match[2].toUpperCase() }
}

/** Whether two names differ by one letter added, dropped, changed or swapped. */
function close(a, b) {
  if (a === b || Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 4) return false
  // GUARD 1 and GUARD 2 are different people.
  if (a.replace(/\d+/g, '') === b.replace(/\d+/g, '')) return false
  let start = 0
  while (start < a.length && a[start] === b[start]) start++
  let end = 0
  while (end < Math.min(a.length, b.length) - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  const left = a.slice(start, a.length - end)
  const right = b.slice(start, b.length - end)
  return (left.length <= 1 && right.length <= 1) || (left.length === 2 && left === right[1] + right[0])
}

plugin.check('headings', ({ scene, settings }) => {
  if (scene.format !== 'film' && scene.format !== 'tv') return []
  return scene.blocks().flatMap(block => {
    const text = block.text.trimEnd()
    if (block.kind !== 'scene' || !text.trim()) return []
    const bare = text.match(/^(INT|EXT|EST|INT\/EXT|I\/E)\s/i)
    if (bare) return [{ block: block.index, from: 0, to: bare[1].length, message: `“${bare[1].toUpperCase()}” needs a period.`, fix: `${bare[1]}.` }]
    if (!/^(INT|EXT|EST|I\/E)\b/i.test(text)) return [{ block: block.index, message: 'This heading doesn’t say INT. or EXT.' }]
    if (settings.times && !/\s[-–—]\s*\S/.test(text)) return [{ block: block.index, message: 'This heading has no time of day.' }]
    return []
  })
})

plugin.check('names', ({ scene }) => {
  const cues = scene.blocks().filter(isCue).map(block => ({ ...cue(block.text), block: block.index })).filter(item => item.name)
  const uses = new Map()
  for (const { name } of cues) uses.set(name, (uses.get(name) || 0) + 1)
  return cues.flatMap(({ name, from, to, block }) => {
    const better = [...uses].filter(([other, times]) => times > uses.get(name) && close(name, other)).sort((a, b) => b[1] - a[1])[0]
    return better ? [{ block, from, to, message: `“${name}” may be “${better[0]}”.`, fix: better[0] }] : []
  }).slice(0, 200)
})

plugin.check('silent', ({ scene }) => scene.blocks().flatMap((block, index, blocks) => {
  if (!isCue(block) || !block.text.trim()) return []
  let next = index + 1
  while (blocks[next] && blocks[next].kind === 'parenthetical') next++
  // The line being written isn't finished yet.
  if (scene.current >= index && scene.current <= next) return []
  const answer = blocks[next]
  return answer && answer.kind === 'dialogue' && answer.text.trim() ? [] : [{ block: index, message: `${cue(block.text).name} has no dialogue here.` }]
}).slice(0, 200))

plugin.command('tidy-names', ({ scene }) => {
  let changed = 0
  for (const block of scene.blocks()) {
    if (!isCue(block)) continue
    const tidy = block.text.trim().replace(/\s+/g, ' ').replace(/\s*\(\s*/g, ' (').replace(/\s*\)/g, ')').toUpperCase()
    if (tidy === block.text) continue
    scene.setText(block.index, tidy)
    changed++
  }
  scene.message(changed ? `Tidied ${changed} ${changed === 1 ? 'name' : 'names'}.` : 'Every character name is already tidy.')
})
