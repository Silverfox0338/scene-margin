import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Mark } from '@tiptap/pm/model'
import { changeBlocks, editorBlocks, selectedBlocks, type Anchor } from './editor'
import { imageFileLimit, isFontFamily, normalizeColor, safeImageSource, safeLink, textFormats, within, type EmbeddedImage, type FontFamily, type Kind, type ParagraphFormatting } from './model'

type Ink = { color?: string | null; font?: FontFamily | null; size?: number | null }

export function changeInk(editor: Editor, changes: Ink) {
  return editor.chain().focus().setMark('ink', changes).run()
}

export function fontState(editor: Editor) {
  const { color, font, size } = editor.getAttributes('ink')
  return { color: normalizeColor(color), font: isFontFamily(font) ? font : 'Courier Prime', size: within(size, 6, 96) ? size : 12 }
}

export function setList(editor: Editor, kind: Kind, fallback: Kind) {
  return changeBlocks(editor, { kind: editor.state.selection.$from.parent.attrs.kind === kind ? fallback : kind, checked: false })
}

const paragraphKeys = ['alignment', 'indent', 'paragraphStyle', 'lineHeight', 'spaceAfter'] as const
const formatMarks: readonly string[] = [...textFormats, 'ink']

function paragraphAttributes(editor: Editor) {
  const paragraph = editor.state.selection.$from.parent.attrs
  return Object.fromEntries(paragraphKeys.map(key => [key, paragraph[key] ?? null])) as ParagraphFormatting
}

export type PaintedFormat = { marks: readonly Mark[]; paragraph: ParagraphFormatting }

export function captureFormat(editor: Editor): PaintedFormat {
  const { selection, storedMarks } = editor.state
  const { $from } = selection
  const marks = (storedMarks ?? (selection.empty ? $from.marks() : $from.nodeAfter?.marks ?? $from.marks()))
    .filter(mark => formatMarks.includes(mark.type.name))
  return { marks, paragraph: paragraphAttributes(editor) }
}

export function applyFormat(editor: Editor, format: PaintedFormat) {
  return editor.chain().command(({ tr, state }) => {
    const { empty, $from, ranges } = tr.selection
    closeHistory(tr)
    const stored = empty ? [...(tr.storedMarks ?? $from.marks()).filter(mark => !formatMarks.includes(mark.type.name)), ...format.marks] : undefined
    if (!empty) {
      for (const range of ranges) {
        for (const name of formatMarks) tr.removeMark(range.$from.pos, range.$to.pos, state.schema.marks[name])
        for (const mark of format.marks) tr.addMark(range.$from.pos, range.$to.pos, mark)
      }
    }
    selectedBlocks(tr.selection, (node, pos) => { tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...format.paragraph }) })
    if (stored) tr.setStoredMarks(stored)
    return true
  }).run()
}

export function clearFormatting(editor: Editor) {
  editor.commands.focus()
  return applyFormat(editor, { marks: [], paragraph: Object.fromEntries(paragraphKeys.map(key => [key, null])) })
}

export function normalizeLink(value: string) {
  const text = value.trim()
  if (!text) return
  return safeLink(/^[a-z][a-z+.-]*:/i.test(text) ? text : `https://${text}`)
}

export function applyLink(editor: Editor, anchor: Anchor, href: string, label: string) {
  if (!editor.state.doc.eq(anchor.doc)) return false
  return editor.chain().focus().command(({ tr, state }) => {
    const mark = state.schema.marks.scriptLink.create({ href })
    closeHistory(tr)
    if (anchor.from === anchor.to) {
      tr.insert(anchor.from, state.schema.text(label, [mark]))
    } else {
      tr.removeMark(anchor.from, anchor.to, mark.type)
      tr.addMark(anchor.from, anchor.to, mark)
    }
    return true
  }).run()
}

export function addCommentAnchor(editor: Editor, anchor: Anchor, id: string) {
  if (!editor.state.doc.eq(anchor.doc)) return
  const tr = editor.state.tr
  if (anchor.to > anchor.from) tr.addMark(anchor.from, anchor.to, editor.schema.marks.commentAnchor.create({ id }))
  editor.view.dispatch(tr.setMeta('addToHistory', false).setMeta('preventUpdate', true))
  return editorBlocks(editor)
}

export function removeCommentAnchor(editor: Editor, id: string) {
  const tr = editor.state.tr
  tr.removeMark(0, editor.state.doc.content.size, editor.schema.marks.commentAnchor.create({ id }))
  editor.view.dispatch(tr.setMeta('addToHistory', false).setMeta('preventUpdate', true))
  return editorBlocks(editor)
}

export function revealComment(editor: Editor, id: string) {
  let range: { from: number; to: number } | undefined
  editor.state.doc.descendants((node, pos) => {
    if (!range && node.isText && node.marks.some(mark => mark.type.name === 'commentAnchor' && mark.attrs.id === id)) {
      range = { from: pos, to: pos + node.nodeSize }
    }
    return !range
  })
  if (!range) return false
  return editor.chain().focus().setTextSelection(range).scrollIntoView().run()
}

export async function readImage(file: File, alt: string): Promise<EmbeddedImage> {
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type) || file.size > imageFileLimit) {
    throw new Error('Choose a PNG, JPEG, WebP, or GIF under 2 MB.')
  }
  try {
    const bitmap = await createImageBitmap(file)
    bitmap.close()
  } catch { throw new Error('Could not read this image.') }
  const src = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read this image.'))
    reader.onerror = () => reject(new Error('Could not read this image.'))
    reader.readAsDataURL(file)
  })
  if (!safeImageSource(src)) throw new Error('Could not read this image.')
  return { src, alt }
}

export type ProofIssue = { from: number; to: number; text: string; label: string }
const proofRules = [
  { pattern: /\b([A-Za-z]{2,})[ \t]+\1\b/gi, label: 'Repeated word' },
  { pattern: /[^\s][ \t]{2,}(?=\S)/g, label: 'Extra spaces' },
  { pattern: /[ \t]+[,.!?]/g, label: 'Space before punctuation' },
]

export function proofIssues(editor: Editor): ProofIssue[] {
  const issues: ProofIssue[] = []
  editor.state.doc.descendants((node, offset) => {
    if (!node.isTextblock) return true
    const text = node.textBetween(0, node.content.size, '', '\n')
    for (const rule of proofRules) for (const match of text.matchAll(rule.pattern)) {
      const from = offset + 1 + match.index
      if (issues.length < 100) issues.push({ from, to: from + match[0].length, text: match[0], label: rule.label })
    }
    return false
  })
  return issues.sort((a, b) => a.from - b.from)
}
