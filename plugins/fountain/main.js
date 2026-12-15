const heading = /^(?:INT|EXT|EST|INT\.?\/EXT|I\/E)[. ]/i
const isUpper = text => /\p{L}/u.test(text) && text === text.toUpperCase()
const looksLikeCue = text => isUpper(text.replace(/\([^)]*\)/g, '')) && !/^[!@.>#=~]/.test(text)
const titleKeys = { title: 'title', credit: 'credit', author: 'author', authors: 'author', source: 'source', 'draft date': 'date', date: 'date', contact: 'contact' }

/* Emphasis: *italic*, **bold**, ***both***, _underline_, with a backslash before a plain symbol. */
const styles = { '***': ['bold', 'italic'], '**': ['bold'], '*': ['italic'], _: ['underline'] }
function readEmphasis(source) {
  const tokens = []
  for (let at = 0; at < source.length;) {
    if (source[at] === '\\' && /[*_\\!@.>#=~\[]/.test(source[at + 1] || '')) { tokens.push({ text: source[at + 1] }); at += 2; continue }
    const marker = ['***', '**', '*', '_'].find(item => source.startsWith(item, at))
    tokens.push(marker ? { text: marker, marker, before: source[at - 1] || ' ', after: source[at + marker.length] || ' ' } : { text: source[at] })
    at += marker ? marker.length : 1
  }
  const open = {}
  tokens.forEach((token, index) => {
    if (!token.marker) { if (token.text === '\n') for (const key of Object.keys(open)) delete open[key]; return }
    if (open[token.marker] !== undefined && !/\s/.test(token.before)) {
      tokens[open[token.marker]].start = styles[token.marker]
      token.end = styles[token.marker]
      delete open[token.marker]
    } else if (!/\s/.test(token.after)) open[token.marker] = index
  })
  let text = ''
  const active = new Set()
  const spans = []
  for (const token of tokens) {
    if (token.start) token.start.forEach(format => active.add(format))
    else if (token.end) token.end.forEach(format => active.delete(format))
    else {
      const formats = ['bold', 'italic', 'underline'].filter(format => active.has(format))
      const last = spans[spans.length - 1]
      if (formats.length) {
        if (last && last.to === text.length && last.formats.join() === formats.join()) last.to += token.text.length
        else spans.push({ from: text.length, to: text.length + token.text.length, formats })
      }
      text += token.text
    }
  }
  return spans.length ? { text, spans } : { text }
}
const plain = text => text.replace(/[\\*_]/g, '\\$&')
function writeEmphasis({ text, spans = [] }) {
  let result = ''
  let end = 0
  for (const span of spans) {
    result += plain(text.slice(end, span.from))
    const marks = (span.formats.includes('underline') ? '_' : '') + (span.formats.includes('bold') ? '**' : '') + (span.formats.includes('italic') ? '*' : '')
    // Markers have to touch the words, and can't reach across a line.
    result += text.slice(span.from, span.to).split('\n').map(line => {
      const [, before, words, after] = line.match(/^(\s*)(.*?)(\s*)$/s)
      return before + (words ? marks + plain(words) + [...marks].reverse().join('') : '') + after
    }).join('\n')
    end = span.to
  }
  return result + plain(text.slice(end))
}

plugin.importer('open', ({ file, scene }) => {
  let source = file.text
  let notes = false
  source = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\[\[[\s\S]*?\]\]/g, () => { notes = true; return '' })
  let lines = source.split('\n')
  while (lines.length && !lines[0].trim()) lines.shift()

  let titlePage
  const first = (lines[0] || '').match(/^([A-Za-z ]+):/)
  if (first && titleKeys[first[1].trim().toLowerCase()]) {
    titlePage = {}
    let key
    while (lines.length && lines[0].trim()) {
      const line = lines.shift()
      const entry = line.match(/^([A-Za-z ]+):\s*(.*)$/)
      if (entry && !/^\s/.test(line)) key = titleKeys[entry[1].trim().toLowerCase()]
      const value = readEmphasis(entry && !/^\s/.test(line) ? entry[2] : line.trim()).text
      if (key && value) titlePage[key] = (titlePage[key] ? titlePage[key] + '\n' : '') + value
    }
    for (const key of Object.keys(titlePage)) titlePage[key] = titlePage[key].slice(0, 600)
  }

  const blocks = []
  // Where the last speech began and ended, so a cue marked ^ can be set beside it.
  let speech
  let numbered = false
  let synopses = false
  const add = (kind, text, extra) => blocks.push({ kind, ...readEmphasis(text), ...extra })
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at].trimEnd()
    const text = line.trim()
    if (!text || /^={3,}$/.test(text)) continue
    const blankBefore = !at || !lines[at - 1].trim()
    const next = (lines[at + 1] || '').trim()
    if (/^#+\s*\S/.test(text)) { add('act', text.replace(/^#+\s*/, '')); continue }
    if (/^=/.test(text)) { synopses = true; continue }
    if (/^\.[^.]/.test(text) || (blankBefore && heading.test(text))) {
      const number = text.match(/\s*#([\w.-]+)#\s*$/)
      if (number) numbered = true
      const fixed = number && /^[A-Z0-9][A-Z0-9.-]{0,7}$/i.test(number[1]) ? { sceneNumber: number[1].toUpperCase() } : undefined
      add('scene', text.replace(/^\./, '').replace(/\s*#[\w.-]+#\s*$/, ''), fixed)
      continue
    }
    if (/^>.*<$/.test(text)) { add('action', text.slice(1, -1).trim(), { alignment: 'center' }); continue }
    if (text[0] === '>') { add('transition', text.slice(1).trim()); continue }
    if (blankBefore && !next && /TO:$/.test(text) && isUpper(text)) { add('transition', text); continue }
    if (text[0] === '@' || (blankBefore && next && looksLikeCue(text))) {
      const start = blocks.length
      add('character', text.replace(/^@/, '').replace(/\s*\^$/, ''))
      let words = []
      const speak = () => { if (words.length) add('dialogue', words.join('\n')); words = [] }
      while (at + 1 < lines.length && lines[at + 1] !== '' && (lines[at + 1].trim() || lines[at + 1].length >= 2)) {
        const spoken = lines[++at].trim()
        if (/^\(.*\)$/.test(spoken)) { speak(); add('parenthetical', spoken) } else words.push(spoken.replace(/^~\s*/, ''))
      }
      speak()
      if (/\^$/.test(text) && speech && speech.end === start) {
        const right = blocks.splice(start)
        blocks.push({ kind: 'dual', text: '', dual: [blocks.splice(speech.start), right] })
        speech = undefined
      } else speech = { start, end: blocks.length }
      continue
    }
    // Action keeps its own line breaks until the next empty line.
    const action = [line.replace(/^\s*!/, '')]
    while (next && at + 1 < lines.length && lines[at + 1].trim() && !/^\s*[.>#=@]/.test(lines[at + 1])) action.push(lines[++at].trimEnd().replace(/^\s*!/, ''))
    add('action', action.join('\n').replace(/^~\s*/, ''))
  }
  const left = [notes && 'Notes', synopses && 'Synopses'].filter(Boolean)
  if (left.length) scene.message(`${left.join(' and ')} weren’t imported.`.replace('Notes and Synopses', 'Notes and synopses'))
  // Numbers that run 1, 2, 3 are left automatic, so scenes added later keep counting.
  const scenes = blocks.filter(block => block.kind === 'scene' && block.text.trim())
  if (scenes.every((block, index) => block.sceneNumber === String(index + 1))) scenes.forEach(block => { delete block.sceneNumber })
  return { format: blocks.some(block => block.kind === 'act') ? 'tv' : 'film', blocks, titlePage, sceneNumbers: numbered }
})

plugin.exporter('save', ({ scene }) => {
  const parts = []
  const title = scene.titlePage
  if (title) {
    const entry = (name, value) => value.trim() ? [`${name}:${value.includes('\n') ? '\n' + value.split('\n').map(line => '    ' + plain(line)).join('\n') : ' ' + plain(value)}`] : []
    parts.push([...entry('Title', title.title || scene.title), ...entry('Credit', title.credit), ...entry('Author', title.author),
      ...entry('Source', title.source), ...entry('Draft date', title.date), ...entry('Contact', title.contact)].join('\n'))
  }
  let item = 0
  let images = false
  let speaking = false
  const push = (text, together) => { if (together && parts.length) parts[parts.length - 1] += '\n' + text; else parts.push(text) }
  /** Writes a character name or a line of its speech, and says whether the block was one. */
  const speak = (block, second) => {
    if (!block.text.trim()) return false
    const text = writeEmphasis(block)
    if (block.kind === 'character' || block.kind === 'speaker') {
      push((looksLikeCue(block.text.trim()) ? text.trim() : `@${text.trim()}`) + (second ? ' ^' : ''))
      speaking = true
      return true
    }
    if (!speaking || !['dialogue', 'parenthetical'].includes(block.kind)) return false
    // Dialogue holds an empty line open with two spaces.
    push(text.split('\n').map(line => line.trim() ? line : '  ').join('\n'), true)
    return true
  }
  for (const block of scene.blocks()) {
    item = block.kind === 'numbered' ? item + 1 : 0
    if (block.kind === 'image') { images = true; speaking = false; push(`[[Image${block.alt ? `: ${block.alt}` : ''}]]`); continue }
    if (block.table) {
      speaking = false
      push(block.table.rows.map(cells => '!' + cells.map(cell => cell.blocks.map(entry => entry.text).join(' ')).join(' | ')).join('\n'))
      continue
    }
    // Fountain marks the second of two speeches spoken at once with ^ after its character name.
    if (block.dual) {
      block.dual.forEach((side, index) => side.forEach(entry => speak(entry, index === 1)))
      speaking = false
      continue
    }
    if (!block.text.trim()) continue
    if (speak(block)) continue
    speaking = false
    const text = writeEmphasis(block)
    switch (block.kind) {
      case 'scene': push((heading.test(block.text) ? text : `.${text}`) + (block.sceneLabel ? ` #${block.sceneLabel}#` : '')); break
      case 'act': push(`# ${text}`); break
      case 'transition': push(/TO:$/.test(block.text) && isUpper(block.text) ? text : `> ${text}`); break
      case 'bullet': push(`- ${text}`); break
      case 'numbered': push(`${item}. ${text}`); break
      case 'checklist': push(`${block.checked ? '☑' : '☐'} ${text}`); break
      default:
        if (block.alignment === 'center' && !block.text.includes('\n')) push(`> ${text} <`)
        else push(/^[!@.>#=~]/.test(block.text.trim()) || heading.test(block.text) || isUpper(block.text.split('\n')[0]) ? `!${text}` : text)
    }
  }
  if (images) scene.message('Images were written as notes.')
  return parts.join('\n\n') + '\n'
})
