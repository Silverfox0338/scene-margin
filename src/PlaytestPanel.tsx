import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowRight, Play, RotateCcw, Undo2 } from 'lucide-react'
import type { Block } from './model'
import { npcFor, type Npc } from './npcs'
import { choose, readScene, startScene, startingValues, type Line, type Values } from './playtest'
import { sceneTitle } from './branches'
import { typeNames, type GameVariable } from './variables'

type Entry =
  | { type: 'scene'; title: string; index: number }
  | { type: 'line'; line: Line }
  | { type: 'chose'; text: string }
  | { type: 'change'; text: string }
  | { type: 'skipped'; text: string }
/** Where the player is: a scene, or the end. Each step keeps how long the story was before it, so Back can return. */
type Step = { scene: number | null; values: Values; logLength: number; ending?: string }

/**
 * Plays the open tab as a player would: lines, then the choices that are open, with every variable's value at
 * hand. Edits to the script show at once, so a scene can be fixed and played again without starting over.
 */
export function PlaytestPanel({ blocks, variables = [], npcs = [], cursor, onJump }: {
  blocks: Block[]; variables?: GameVariable[]; npcs?: Npc[];
  /** The block the cursor is in, to start from its scene. */
  cursor: number;
  onJump: (index: number) => void;
}) {
  const [steps, setSteps] = useState<Step[]>([])
  const [log, setLog] = useState<Entry[]>([])
  const [showHidden, setShowHidden] = useState(false)
  const story = useRef<HTMLOListElement>(null)
  const step = steps.at(-1)
  const scene = step?.scene != null ? readScene(blocks, step.scene, step.values, variables) : undefined
  const here = startScene(blocks, cursor)

  useEffect(() => { story.current?.lastElementChild?.scrollIntoView({ block: 'nearest' }) }, [log.length, steps.length])

  function start(from: number | undefined) {
    if (from === undefined) return
    setLog([])
    setSteps([{ scene: from, values: startingValues(variables), logLength: 0 }])
  }
  /** Moves on from the current scene, writing what was seen into the story. */
  function advance(entries: Entry[], next: Omit<Step, 'logLength'>) {
    if (!scene || !step) return
    const seen: Entry[] = [{ type: 'scene', title: scene.title, index: scene.index }, ...scene.lines.map(line => ({ type: 'line' as const, line })), ...entries]
    setLog([...log, ...seen])
    setSteps([...steps, { ...next, logLength: log.length + seen.length }])
  }
  function pick(choice: number, text: string) {
    if (!step) return
    const outcome = choose(blocks, choice, step.values, variables)
    advance([{ type: 'chose', text }, ...outcome.lines.map(line => ({ type: 'line' as const, line })),
      ...outcome.changes.map(text => ({ type: 'change' as const, text })), ...outcome.skipped.map(text => ({ type: 'skipped' as const, text }))],
    { scene: outcome.next, values: outcome.values, ...(outcome.missing ? { ending: 'This choice leads to a scene that’s gone.' } : {}) })
  }
  function back() {
    const previous = steps.slice(0, -1)
    setSteps(previous)
    setLog(log.slice(0, previous.at(-1)?.logLength ?? 0))
  }
  function setValue(name: string, value: Values[string]) {
    if (step) setSteps([...steps.slice(0, -1), { ...step, values: { ...step.values, [name]: value } }])
  }

  if (!step) return <div className="tools-body playtest">
    <p className="panel-note">Play this tab as a player would. Choices whose condition doesn’t hold are hidden, and variables change as you go.</p>
    {here === undefined ? <p className="panel-note">Add a scene heading to play from.</p> : <div className="playtest-start">
      <button className="button primary" onClick={() => start(startScene(blocks, 0))}><Play size={15} />Play from the start</button>
      {here !== startScene(blocks, 0) && <button className="button quiet" onClick={() => start(here)}>Play from {sceneTitle(blocks[here].text)}</button>}
    </div>}
  </div>

  const open = scene?.choices.filter(choice => choice.open) ?? []
  const hidden = scene?.choices.filter(choice => !choice.open) ?? []
  return <div className="tools-body playtest">
    <div className="playtest-actions">
      <button className="button quiet" disabled={steps.length < 2} onClick={back}><Undo2 size={15} />Back</button>
      <button className="button quiet" onClick={() => setSteps([])}><RotateCcw size={15} />Restart</button>
    </div>
    <ol className="playtest-log" ref={story} aria-label="Story so far">
      {log.map((entry, index) => <li key={index} className={`playtest-${entry.type}${entry.type === 'line' ? ` kind-${entry.line.kind}` : ''}`}>
        {entry.type === 'scene' ? entry.title : entry.type === 'line' ? <LineText line={entry.line} npcs={npcs} /> : entry.type === 'chose' ? <><span className="sr-only">You chose: </span>{entry.text}</> : entry.text}
      </li>)}
    </ol>
    <section className="playtest-scene" aria-label="Current scene" aria-live="polite">
      {step.scene === null ? <p className="playtest-end">{step.ending ?? 'The end.'}</p>
        : !scene ? <><p className="inline-error">The script changed here, so this scene can’t be found.</p><button className="button quiet" onClick={() => setSteps([])}>Restart</button></>
        : <>
          <h3><button className="playtest-heading" title="Show this scene in the script" onClick={() => onJump(scene.index)}>{scene.title}</button></h3>
          {scene.lines.map((line, index) => <p key={index} className={`kind-${line.kind}`}><LineText line={line} npcs={npcs} portrait /></p>)}
          {scene.choices.length === 0 ? <button className="button primary" onClick={() => advance([], { scene: scene.next, values: step.values })}>
            {scene.next === null ? 'Finish' : 'Continue'}<ArrowRight size={15} /></button>
            : <ul className="playtest-choices" aria-label="Choices">
              {open.map(choice => <li key={choice.index}><button className="button" onClick={() => pick(choice.index, choice.text)}>{choice.text}</button></li>)}
              {showHidden && hidden.map(choice => <li key={choice.index}><button className="button hidden-choice" title={choice.reason} onClick={() => pick(choice.index, choice.text)}>
                {choice.text}<small>{choice.condition} · {choice.reason}</small></button></li>)}
            </ul>}
          {scene.choices.length > 0 && !open.length && !showHidden && <p className="panel-note" role="status">Every choice here is hidden by its condition, so a player would be stuck.</p>}
          {hidden.length > 0 && <label className="playtest-toggle"><input type="checkbox" checked={showHidden} onChange={event => setShowHidden(event.target.checked)} />
            Show {hidden.length === 1 ? 'the hidden choice' : `${hidden.length} hidden choices`}</label>}
        </>}
    </section>
    {variables.length > 0 && <section className="playtest-values" aria-label="Variables">
      <h3>Variables</h3>
      <p className="panel-note">Change a value to try another path.</p>
      <dl>{variables.map(variable => {
        const value = step.values[variable.name]
        const label = `${variable.name} (${typeNames[variable.type].toLowerCase()})`
        return <div key={variable.name}><dt>{variable.name}</dt><dd>{variable.type === 'boolean'
          ? <select aria-label={label} value={String(value)} onChange={event => setValue(variable.name, event.target.value === 'true')}><option value="false">false</option><option value="true">true</option></select>
          : <ValueField label={label} value={value} number={variable.type === 'number'} onChange={next => setValue(variable.name, next)} />}</dd></div>
      })}</dl>
    </section>}
  </div>
}

/** A line of the story. A character with a profile is named in their color, with their portrait in the current scene. */
function LineText({ line, npcs, portrait = false }: { line: Line; npcs: Npc[]; portrait?: boolean }) {
  const npc = line.kind === 'character' || line.kind === 'speaker' ? npcFor(line.text, npcs) : undefined
  if (!npc) return <>{line.text}</>
  return <span className="playtest-speaker" style={{ '--npc': npc.color } as CSSProperties}>
    {portrait && npc.portrait && <img src={npc.portrait} alt="" />}{line.text}</span>
}

/** A number or text value. A number is kept only once what's typed reads as one, and the field shows the value it holds when left. */
function ValueField({ label, value, number, onChange }: { label: string; value: Values[string]; number: boolean; onChange: (value: Values[string]) => void }) {
  const [text, setText] = useState(String(value))
  const [editing, setEditing] = useState(false)
  const valid = !number || (text.trim() !== '' && Number.isFinite(Number(text)))
  return <input aria-label={label} value={editing ? text : String(value)} inputMode={number ? 'decimal' : undefined} aria-invalid={!valid}
    onFocus={() => { setText(String(value)); setEditing(true) }} onBlur={() => setEditing(false)}
    onChange={event => {
      setText(event.target.value)
      if (!number) onChange(event.target.value)
      else if (event.target.value.trim() !== '' && Number.isFinite(Number(event.target.value))) onChange(Number(event.target.value))
    }} />
}
