/** Such as “1,650 words”. The sandbox has no number formatting of its own. */
const showWords = words => `${String(words).replace(/\B(?=(\d{3})+$)/g, ',')} ${words === 1 ? 'word' : 'words'}`

const speakers = ['character', 'speaker']
const speech = ['dialogue', 'voiceover', 'line']
const headings = ['scene', 'segment', 'shot', 'section']
const count = text => (text.match(/\S+/g) || []).length
const nameOf = text => text.replace(/\s*\([^)]*\)\s*/g, ' ').trim().toUpperCase()
/** Every paragraph, with both speeches of dual dialogue in place of the pair. Each keeps the pair's index. */
const paragraphs = scene => scene.blocks().flatMap(block => block.dual ? block.dual.flat().map(item => ({ ...item, index: block.index })) : [block])
const textOf = block => block.table ? block.table.rows.flat().flatMap(cell => cell.blocks.map(item => item.text)).join(' ') : block.text

// A screenplay page holds about 54 lines and plays for about a minute.
const columns = { dialogue: 35, parenthetical: 25, character: 38 }
function minutes(scene, pace) {
  const blocks = paragraphs(scene)
  if (scene.format !== 'film' && scene.format !== 'tv') return blocks.reduce((sum, block) => sum + count(textOf(block)), 0) / pace
  const lines = blocks.reduce((sum, block) => {
    const width = columns[block.kind] || 60
    const rows = textOf(block).split('\n').reduce((total, line) => total + Math.max(1, Math.ceil(line.length / width)), 0)
    return sum + rows + (block.kind === 'dialogue' || block.kind === 'parenthetical' ? 0 : 1)
  }, 0)
  return lines / 54
}

function roles(scene) {
  const found = new Map()
  let current
  paragraphs(scene).forEach(block => {
    if (speakers.includes(block.kind)) {
      current = nameOf(block.text)
      if (current && !found.has(current)) found.set(current, { words: 0, speeches: 0, block: block.index })
      if (current) found.get(current).speeches++
    } else if (block.kind === 'line') {
      const match = block.text.match(/^([^:]{1,40}):\s*(.*)$/s)
      if (!match) return
      const name = nameOf(match[1])
      const role = found.get(name) || { words: 0, speeches: 0, block: block.index }
      role.words += count(match[2])
      role.speeches++
      found.set(name, role)
    } else if (speech.includes(block.kind)) {
      if (current && found.has(current)) found.get(current).words += count(block.text)
    } else if (block.kind !== 'parenthetical') current = undefined
  })
  return [...found].map(([name, role]) => ({ name, ...role })).sort((a, b) => b.words - a.words)
}

plugin.status('length', ({ scene, settings }) => {
  const time = minutes(scene, settings.pace)
  return time < 1 ? 'Under 1 min' : `About ${Math.round(time)} min`
})

plugin.panel('overview', ({ scene }) => {
  const blocks = paragraphs(scene)
  const total = blocks.reduce((sum, block) => sum + count(textOf(block)), 0)
  const spoken = blocks.filter(block => speech.includes(block.kind)).reduce((sum, block) => sum + count(block.text), 0)
  const places = new Set(blocks.filter(block => block.kind === 'scene' && block.text.trim())
    .map(block => block.text.toUpperCase().replace(/^[^.\s]*[.\s]\s*/, '').replace(/\s+-\s+[^-]*$/, '').trim()))
  return [
    { type: 'stat', label: 'Words', value: total },
    { type: 'stat', label: 'Spoken', value: total ? `${Math.round(spoken / total * 100)}%` : '0%' },
    { type: 'stat', label: 'Locations', value: places.size },
  ]
})

plugin.panel('characters', ({ scene }) => {
  const list = roles(scene)
  const total = list.reduce((sum, role) => sum + role.words, 0)
  if (!total) return [{ type: 'text', text: 'Shares appear once characters speak.' }]
  return list.slice(0, 40).map(role => ({
    type: 'bar', label: role.name, value: role.words, max: total,
    detail: `${Math.round(role.words / total * 100)}% · ${showWords(role.words)}`,
  }))
})

plugin.panel('scenes', ({ scene }) => {
  const list = []
  for (const block of paragraphs(scene)) {
    if (headings.includes(block.kind) && block.text.trim()) list.push({ text: block.text, block: block.index, words: 0 })
    else if (list.length) list[list.length - 1].words += count(textOf(block))
  }
  if (!list.length) return [{ type: 'text', text: 'Scenes appear once the script has headings.' }]
  return [{ type: 'list', items: list.slice(0, 300).map(({ text, block, words }) => ({ text: text.slice(0, 300), block, detail: showWords(words) })) }]
})
