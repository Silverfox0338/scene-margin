import { blockNames, isListKind, type Block, type DocumentTab, type Draft, type Kind } from './model'
import { branchReport } from './branches'
import { formatPage } from './page'
import { hasRevisionMarks } from './revisions'

/** What a file format will lose, said before the file is written. */
export type ExportLoss = { id: string; text: string }

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`
const nameList = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

/** Every paragraph, the ones inside table cells and dual dialogue included. */
function* allBlocks(blocks: Block[]): Generator<Block> {
  for (const block of blocks) {
    yield block
    for (const row of block.table?.rows ?? []) for (const cell of row) yield* allBlocks(cell.blocks)
    for (const side of block.dual ?? []) yield* allBlocks(side)
  }
}

type Census = { tables: number; images: number; duals: number; links: number; comments: number; resolved: number; spaced: number; kinds: Map<Kind, number> }

function census(tabs: DocumentTab[]): Census {
  const result: Census = { tables: 0, images: 0, duals: 0, links: 0, comments: 0, resolved: 0, spaced: 0, kinds: new Map() }
  for (const tab of tabs) {
    result.comments += tab.comments?.length ?? 0
    result.resolved += tab.comments?.filter(comment => comment.resolved).length ?? 0
    // Paragraphs inside a table go with it, so only links are counted there. Both speeches of dual dialogue count as paragraphs.
    for (const block of tab.blocks.flatMap(item => item.dual ? item.dual.flat() : [item])) {
      if (block.table) result.tables++
      else if (block.image) result.images++
      else {
        result.kinds.set(block.kind, (result.kinds.get(block.kind) ?? 0) + 1)
        if (block.indent || block.lineHeight || block.spaceAfter !== undefined || block.paragraphStyle) result.spaced++
      }
    }
    result.duals += tab.blocks.filter(block => block.dual).length
    for (const block of allBlocks(tab.blocks)) result.links += block.spans?.filter(span => span.href).length ?? 0
  }
  return result
}

/** Kinds Final Draft keeps under another name. The rest of the kinds it has no place for become Action. */
const renamed: Partial<Record<Kind, string>> = {
  voiceover: 'Dialogue', speaker: 'Character', segment: 'Scene Heading', title: 'General', section: 'General',
}
const kept: Kind[] = ['scene', 'act', 'action', 'character', 'dialogue', 'parenthetical', 'transition', 'shot']
const comments = (count: number) => ({ id: 'comments', text: `${plural(count, 'comment')} will be left out.` })
const links = (count: number) => ({ id: 'links', text: `${plural(count, 'link')} will keep ${count === 1 ? 'its' : 'their'} text but lose the web address.` })

/** Choices that lead to a scene. Files without links name the scene after the choice instead. */
function choiceLinks(tabs: DocumentTab[]): ExportLoss | undefined {
  const count = tabs.reduce((sum, tab) => sum + branchReport(tab.blocks).links, 0)
  if (count) return { id: 'choice-links', text: `${plural(count, 'choice link')} will become text after ${count === 1 ? 'its choice' : 'each choice'}, such as “→ THE CAVE”.` }
}

/** Revision marks, and with them colored pages, and the labels of locked pages, which these formats number in order. */
function production(tabs: DocumentTab[], pages: boolean): ExportLoss[] {
  return [
    ...(hasRevisionMarks(tabs) ? [{ id: 'revisions', text: 'Revision marks and colored revision pages will be left out.' }] : []),
    ...(pages && tabs.some(tab => tab.locked?.pages) ? [{ id: 'locked', text: 'Locked page numbers, such as 12A, will be left out. Pages will be numbered in order.' }] : []),
  ]
}

/** Headings with a synopsis or a status. Final Draft keeps a synopsis only on what it writes as a scene heading. */
function headingDetails(tabs: DocumentTab[]) {
  const headings = tabs.flatMap(tab => tab.blocks)
  return {
    synopses: headings.filter(block => block.synopsis).length,
    unplaced: headings.filter(block => block.synopsis && block.kind !== 'scene' && block.kind !== 'segment').length,
    statuses: headings.filter(block => block.status).length,
  }
}

export function checkFinalDraft(draft: Draft, tabs: DocumentTab[]): ExportLoss[] {
  const found = census(tabs)
  const losses: ExportLoss[] = []
  const add = (id: string, text: string | false) => { if (text) losses.push({ id, text }) }
  add('tables', found.tables > 0 && `${plural(found.tables, 'table')} will become plain lines of text, because Final Draft scripts have no tables. Formatting inside the cells is lost.`)
  add('images', found.images > 0 && `${plural(found.images, 'image')} will be replaced with ${found.images === 1 ? 'its' : 'their'} description.`)
  const moved = [...found.kinds.keys()]
  const asAction = moved.filter(kind => !kept.includes(kind) && !renamed[kind] && !isListKind(kind))
  add('kinds', asAction.length > 0 && `${nameList(asAction.map(kind => blockNames[kind]))} paragraphs will become Action.`)
  const lists = moved.filter(isListKind)
  add('lists', lists.length > 0 && `${nameList(lists.map(kind => blockNames[kind]))} paragraphs will become Action, with the bullet, number or box typed in front.`)
  const others = moved.filter(kind => renamed[kind])
  add('renamed', others.length > 0 && `${nameList(others.map(kind => `${blockNames[kind]} becomes ${renamed[kind]}`))}.`)
  if (found.links) losses.push(links(found.links))
  // Comments travel as script notes, which have no resolved state.
  add('resolved', found.resolved > 0 && `${plural(found.resolved, 'resolved comment')} will become open script notes.`)
  add('spacing', found.spaced > 0 && `${plural(found.spaced, 'paragraph')} will lose custom indents, line spacing or heading styles.`)
  add('tabs', tabs.length > 1 && `The ${tabs.length} tabs will run together as one script, without their names.`)
  add('header', (draft.page ?? formatPage(draft.template.format)).header.trim() !== '' && 'The page header will be left out.')
  const details = headingDetails(tabs)
  add('synopses', details.unplaced > 0 && `${plural(details.unplaced, 'synopsis', 'synopses')} on acts, shots or sections will be left out. Scene synopses are kept as scene summaries.`)
  add('statuses', details.statuses > 0 && `${plural(details.statuses, 'heading status', 'heading statuses')} will be left out, because Final Draft has no place for them.`)
  losses.push(...production(tabs, true))
  const linked = choiceLinks(tabs)
  if (linked) losses.push(linked)
  return losses
}

/** Word keeps nearly everything. Comments, synopses, statuses and revision marks have nowhere to go. */
export function checkWord(_draft: Draft, tabs: DocumentTab[]): ExportLoss[] {
  const found = census(tabs)
  const losses: ExportLoss[] = []
  if (found.comments) losses.push(comments(found.comments))
  const details = headingDetails(tabs)
  if (details.synopses || details.statuses) losses.push({ id: 'synopses', text: `${nameList([
    ...(details.synopses ? [plural(details.synopses, 'synopsis', 'synopses')] : []), ...(details.statuses ? [plural(details.statuses, 'heading status', 'heading statuses')] : []),
  ])} will be left out.` })
  losses.push(...production(tabs, true))
  const linked = choiceLinks(tabs)
  if (linked) losses.push(linked)
  return losses
}

export function checkPlainText(draft: Draft, tabs: DocumentTab[]): ExportLoss[] {
  const found = census(tabs)
  const losses: ExportLoss[] = []
  if (found.images) losses.push({ id: 'images', text: `${plural(found.images, 'image')} will be left out.` })
  if (found.duals) losses.push({ id: 'dual', text: `${plural(found.duals, 'dual dialogue pair')} will be written one speaker after the other.` })
  if (found.links) losses.push(links(found.links))
  if (found.comments) losses.push(comments(found.comments))
  if (draft.titlePage && Object.values(draft.titlePage).some(value => value.trim())) losses.push({ id: 'title', text: 'The title page will be left out.' })
  const details = headingDetails(tabs)
  if (details.synopses || details.statuses) losses.push({ id: 'synopses', text: `${nameList([
    ...(details.synopses ? [plural(details.synopses, 'synopsis', 'synopses')] : []), ...(details.statuses ? [plural(details.statuses, 'heading status', 'heading statuses')] : []),
  ])} will be left out.` })
  losses.push(...production(tabs, false))
  const linked = choiceLinks(tabs)
  if (linked) losses.push(linked)
  return losses
}
