import { type KeyboardEvent, type ReactNode } from 'react'
import type { Editor } from '@tiptap/core'
import { FileText, MessageSquarePlus, Trash2, Waypoints, X } from 'lucide-react'
import { sceneTitle } from './branches'
import { cueKinds, cueName } from './characters'
import { addLinkedChoice, insertLines, relink, removeLines, sceneEnd, setLineText } from './graphEdits'
import { blockNames, type Block } from './model'
import { findLogic, variableMap, type GameVariable } from './variables'

/** A field that writes to the script when it's left or Enter is pressed, so each change is one Undo step. */
function LineField({ label, text, index, editor, multiline = false, placeholder, focus = false }: {
  label: string; text: string; index: number; editor: Editor; multiline?: boolean; placeholder?: string; focus?: boolean;
}) {
  const commit = (value: string) => { if (value !== text) setLineText(editor, index, value) }
  const keys = (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); commit(event.currentTarget.value) }
    if (event.key === 'Escape') { event.currentTarget.value = text; event.currentTarget.blur(); event.stopPropagation() }
  }
  // Keyed by the script's text, so a change made in the script shows here too.
  return multiline
    ? <textarea key={text} aria-label={label} defaultValue={text} rows={2} placeholder={placeholder} autoFocus={focus} onBlur={event => commit(event.target.value)} onKeyDown={keys} />
    : <input key={text} aria-label={label} defaultValue={text} placeholder={placeholder} autoFocus={focus} onFocus={focus ? event => event.currentTarget.select() : undefined} onBlur={event => commit(event.target.value)} onKeyDown={keys} />
}

/**
 * Edits one scene from the dialog graph: its heading, who says what, and its choices with where each leads.
 * Every change is made in the script, so the text view shows it straight away and Undo works in either place.
 */
export function SceneEditor({ editor, blocks, scene, scenes, speakers, variables = [], focus, onClose, onOpen, onShow }: {
  editor: Editor; blocks: Block[];
  /** The heading's block index, or -1 for the lines before the first heading. */
  scene: number;
  scenes: { index: number; title: string }[];
  /** Names to offer for a new speech: NPC profiles and everyone who speaks in the project. */
  speakers: string[];
  variables?: GameVariable[];
  /** A line, by block index, to put the cursor in when the editor opens, such as a choice just added. */
  focus?: number;
  onClose: () => void;
  /** Edits another scene. */
  onOpen: (index: number) => void;
  /** Shows this scene in the script. */
  onShow: () => void;
}) {
  const known = variableMap(variables)
  const end = sceneEnd(editor.state.doc, scene)
  const title = scene >= 0 ? sceneTitle(blocks[scene]?.text ?? '') : 'Start'
  const rows: ReactNode[] = []
  const last = end - 1
  for (let index = scene + 1; index < end; index++) {
    const block = blocks[index]
    if (!block) break
    const remove = (count = 1) => <button type="button" className="icon-button" aria-label={`Remove ${describe(block)}`} title="Remove" onClick={() => removeLines(editor, index, index + count)}><Trash2 size={14} /></button>
    if (cueKinds.includes(block.kind)) {
      // A cue and the speech under it edit together.
      const speech = blocks[index + 1] && index + 1 < end && ['dialogue', 'parenthetical'].includes(blocks[index + 1].kind) ? index + 1 : undefined
      const name = cueName(block.text).name || 'Someone'
      rows.push(<li key={`${index}`} className="scene-line speech">
        <LineField label={`Speaker of line ${index + 1}`} text={block.text} index={index} editor={editor} focus={index === focus} placeholder="CHARACTER" />
        {speech !== undefined && <LineField label={`What ${name} says`} text={blocks[speech].text} index={speech} editor={editor} multiline placeholder="What they say" />}
        {remove(speech === undefined ? 1 : 2)}
      </li>)
      if (speech !== undefined) index = speech
      continue
    }
    if (block.kind === 'choice') {
      const problems = findLogic(block.text, 'choice', known).flatMap(logic => logic.problems)
      const target = block.target ? scenes.find(item => blocks[item.index]?.sceneId === block.target) : undefined
      const lead = block.target ? target ? String(target.index) : 'missing' : ''
      rows.push(<li key={`${index}`} className="scene-line choice">
        <LineField label={`Choice ${index + 1}`} text={block.text} index={index} editor={editor} focus={index === focus} placeholder="What the player can choose, such as [if gold >= 5] Pay" />
        <label className="tool-select"><span className="sr-only">Where choice {index + 1} leads</span>
          <select value={lead} onChange={event => relink(editor, index, event.target.value === '' ? null : Number(event.target.value))}>
            <option value="">Carries on to the next scene</option>
            {lead === 'missing' && <option value="missing" disabled>Missing scene</option>}
            {scenes.map(item => <option key={item.index} value={item.index}>→ {item.title}</option>)}
          </select></label>
        {target && <button type="button" className="icon-button" aria-label={`Edit ${target.title}`} title="Edit that scene" onClick={() => onOpen(target.index)}><Waypoints size={14} /></button>}
        {remove()}
        {problems.length > 0 && <small className="field-problem">{problems.join(' ')}</small>}
      </li>)
      continue
    }
    if (!block.text.trim() && index === last) continue
    rows.push(<li key={`${index}`} className={`scene-line kind-${block.kind}`}>
      <span className="scene-line-kind">{blockNames[block.kind]}</span>
      <LineField label={`${blockNames[block.kind]} ${index + 1}`} text={block.text} index={index} editor={editor} multiline={block.kind !== 'outcome'} />
      {remove()}
    </li>)
  }
  /** New lines go after the last line that isn't a choice or an outcome, so choices stay at the end of the scene. */
  let speechEnd = end
  while (speechEnd > scene + 1 && ['choice', 'outcome'].includes(blocks[speechEnd - 1]?.kind)) speechEnd--
  const addSpeech = (name: string) => insertLines(editor, speechEnd - 1, [{ kind: 'character', text: name }, { kind: 'dialogue', text: '' }])

  return <aside className="scene-editor" aria-label={`Edit ${title}`}>
    <header>
      {scene >= 0 ? <LineField label="Scene heading" text={blocks[scene]?.text ?? ''} index={scene} editor={editor} focus={scene === focus} placeholder="SCENE HEADING" /> : <strong>Start</strong>}
      <button type="button" className="icon-button" aria-label="Close scene editor" title="Close" onClick={onClose}><X size={15} /></button>
    </header>
    <ol className="scene-lines">{rows}</ol>
    {!rows.length && <p className="panel-note">Nothing here yet.</p>}
    <div className="scene-add">
      <label className="tool-select"><span className="sr-only">Add a line for</span>
        <select value="" onChange={event => { if (event.target.value) addSpeech(event.target.value === ' ' ? '' : event.target.value) }}>
          <option value="">Add a line for…</option>
          {speakers.map(name => <option key={name} value={name}>{name}</option>)}
          <option value=" ">Someone new</option>
        </select></label>
      <button type="button" className="button quiet compact" onClick={() => insertLines(editor, speechEnd - 1, [{ kind: 'action', text: '' }])}><MessageSquarePlus size={14} />Action</button>
      <label className="tool-select"><span className="sr-only">Add a choice leading to</span>
        <select value="" onChange={event => {
          if (event.target.value === 'next') insertLines(editor, end - 1, [{ kind: 'choice', text: '' }])
          else if (event.target.value) addLinkedChoice(editor, scene, Number(event.target.value))
        }}>
          <option value="">Add a choice…</option>
          <option value="next">that carries on</option>
          {scenes.map(item => <option key={item.index} value={item.index}>leading to {item.title}</option>)}
        </select></label>
    </div>
    <p className="panel-note">Changes go into the script when you leave a field or press Enter. Undo works here and in the script.</p>
    <button type="button" className="button quiet compact scene-show" onClick={onShow}><FileText size={14} />Show in the script</button>
  </aside>
}

const describe = (block: Block) => block.kind === 'choice' ? `choice “${block.text || 'Untitled'}”` : cueKinds.includes(block.kind) ? `${cueName(block.text).name || 'speaker'}’s line` : `${blockNames[block.kind].toLowerCase()} line`
