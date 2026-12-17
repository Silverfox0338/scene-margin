import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type WheelEvent } from 'react'
import type { Editor } from '@tiptap/core'
import { CircleAlert, LayoutGrid, Maximize2, Pencil, Unlink, Waypoints, X } from 'lucide-react'
import { buildGraph, layoutGraph, layoutKey, nodeHeight, nodeWidth, type GraphEdge, type GraphNode, type Point } from './dialogGraph'
import { addLinkedChoice, addScene, ensureSceneId, relink } from './graphEdits'
import type { Block } from './model'
import { npcFor, speakingScenes, type Npc } from './npcs'
import { SceneEditor } from './SceneEditor'
import type { GameVariable } from './variables'

type View = { x: number; y: number; scale: number }
type Drag =
  | { type: 'pan'; x: number; y: number; view: View }
  | { type: 'move'; node: GraphNode; x: number; y: number; origin: Point; moved: boolean }
  | { type: 'link'; from: number }
const margin = 40
const minScale = .25, maxScale = 2
/** How far the pointer goes before a press on a scene becomes a drag. */
const slop = 4
const doubleClick = 350

/**
 * The dialog graph pane: each scene of the open tab as a card, with an arrow for each choice that leads somewhere
 * and a dashed one where a scene carries on into the next. Clicking a scene shows it in the script; double-clicking
 * edits it here. Dragging from a scene's handle to another adds a choice between them, and dropping it on empty
 * space makes a new scene. Every edit is made in the script, which stays the one source.
 */
export function DialogGraphPane({ editor, blocks, projectBlocks, variables, npcs = [], layout = {}, cursor, onJump, onLayout, onClose }: {
  /** The open tab's editor, which graph edits go through. Without it the graph can only be looked at. */
  editor: Editor | null;
  blocks: Block[]; projectBlocks: Block[]; variables?: GameVariable[]; npcs?: Npc[];
  /** Scenes placed by hand, by scene ID. */
  layout?: Record<string, Point>;
  /** The block the cursor is in, to mark the scene being written. */
  cursor: number;
  onJump: (index: number) => void; onLayout: (layout: Record<string, Point>) => void; onClose: () => void;
}) {
  const graph = useMemo(() => buildGraph(blocks, projectBlocks, variables), [blocks, projectBlocks, variables])
  const laidOut = useMemo(() => layoutGraph(graph, layout), [graph, layout])
  const canvas = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<View>({ x: margin, y: margin, scale: 1 })
  const drag = useRef<Drag | null>(null)
  const lastClick = useRef<{ index: number; time: number }>({ index: NaN, time: 0 })
  const fitted = useRef(false)
  /** A scene being dragged, where it is now. */
  const [moving, setMoving] = useState<{ index: number; at: Point }>()
  /** A link being drawn: the scene it starts from and where the pointer is. */
  const [linking, setLinking] = useState<{ from: number; to: Point }>()
  const [selected, setSelected] = useState<string>()
  /** The scene open for editing, by scene ID, or start. */
  const [editing, setEditing] = useState<string>()
  /** The line to put the cursor in when the scene editor opens. */
  const [focusLine, setFocusLine] = useState<number>()
  /** One character's scenes stand out, and the rest fade, so their conversations can be followed. */
  const [speaker, setSpeaker] = useState('')
  const places = useMemo(() => moving ? new Map(laidOut).set(moving.index, moving.at) : laidOut, [laidOut, moving])
  const speakers = [...new Set(graph.nodes.flatMap(node => node.speakers))].sort((a, b) => a.localeCompare(b))
  const showing = speakers.includes(speaker) ? speaker : ''
  const lit = (index: number) => !showing || !!graph.nodes.find(node => node.index === index)?.speakers.includes(showing)
  const current = graph.nodes.reduce<number | undefined>((found, node) => node.index <= cursor ? node.index : found, undefined)
  const editIndex = editing === 'start' ? -1 : graph.nodes.find(node => node.sceneId && node.sceneId === editing)?.index
  const edge = graph.edges.find(item => item.id === selected && item.choice !== null)
  const scenes = graph.nodes.filter(node => node.index >= 0).map(node => ({ index: node.index, title: node.title }))
  const names = useMemo(() => [...new Set([...npcs.map(npc => npc.name), ...speakingScenes([{ blocks: projectBlocks }]).keys()])].sort((a, b) => a.localeCompare(b)), [npcs, projectBlocks])

  // The cursor goes to that line once, when the editor opens, and not each time the line is saved.
  useEffect(() => {
    if (focusLine === undefined) return
    const timer = setTimeout(() => setFocusLine(undefined))
    return () => clearTimeout(timer)
  }, [focusLine])
  // A scene that's gone, or an arrow whose choice is, is let go.
  useEffect(() => { if (editing && editIndex === undefined) setEditing(undefined) }, [editing, editIndex])
  useEffect(() => { if (selected && !edge) setSelected(undefined) }, [selected, edge])

  function fit() {
    const box = canvas.current?.getBoundingClientRect()
    if (!box || !places.size) return
    const points = [...places.values()]
    const left = Math.min(...points.map(point => point.x)), top = Math.min(...points.map(point => point.y))
    const width = Math.max(...points.map(point => point.x)) + nodeWidth - left, height = Math.max(...points.map(point => point.y)) + nodeHeight - top
    const scale = Math.min(1, Math.max(minScale, Math.min((box.width - margin * 2) / width, (box.height - margin * 2) / height)))
    setView({ x: Math.max(margin, (box.width - width * scale) / 2) - left * scale, y: margin - top * scale, scale })
  }
  // Fits the map once it first has room, then leaves the view where the writer puts it.
  useLayoutEffect(() => { if (!fitted.current && places.size && canvas.current?.clientWidth) { fitted.current = true; fit() } })

  /** A point on the screen as a point on the map. */
  function world(event: { clientX: number; clientY: number }): Point {
    const box = canvas.current!.getBoundingClientRect()
    return { x: (event.clientX - box.left - view.x) / view.scale, y: (event.clientY - box.top - view.y) / view.scale }
  }
  /** Selects an arrow, with focus on the map so Delete unlinks it. */
  function selectEdge(id: string) {
    setSelected(id)
    canvas.current?.focus({ preventScroll: true })
  }
  function openEditor(index: number, focus?: number) {
    if (!editor) return
    setFocusLine(focus)
    const key = index < 0 ? 'start' : ensureSceneId(editor, index)
    if (key) { setEditing(key); setSelected(undefined) }
  }
  function place(node: GraphNode | undefined, at: Point) {
    if (!node || !editor) return
    const key = layoutKey(node) ?? ensureSceneId(editor, node.index)
    if (key) onLayout({ ...layout, [key]: { x: Math.round(at.x), y: Math.round(at.y) } })
  }

  function down(event: PointerEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement
    if (target.closest('.scene-editor, .edge-menu, .graph-edge-hit')) return
    const handle = target.closest<HTMLElement>('[data-handle]')
    const scene = target.closest<HTMLElement>('.graph-node')
    if (handle && editor) {
      const from = Number(handle.dataset.handle)
      drag.current = { type: 'link', from }
      setLinking({ from, to: world(event) })
    } else if (scene) {
      const node = graph.nodes.find(item => item.index === Number(scene.dataset.scene))
      if (!node) return
      drag.current = { type: 'move', node, x: event.clientX, y: event.clientY, origin: places.get(node.index)!, moved: false }
    } else {
      drag.current = { type: 'pan', x: event.clientX, y: event.clientY, view }
      setSelected(undefined)
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const now = drag.current
    if (!now) return
    if (now.type === 'pan') setView({ ...now.view, x: now.view.x + event.clientX - now.x, y: now.view.y + event.clientY - now.y })
    else if (now.type === 'link') setLinking({ from: now.from, to: world(event) })
    else {
      const dx = event.clientX - now.x, dy = event.clientY - now.y
      if (!now.moved && Math.hypot(dx, dy) < slop) return
      // Only a graph that can be edited keeps hand-placed scenes.
      if (!editor) return
      now.moved = true
      setMoving({ index: now.node.index, at: { x: now.origin.x + dx / view.scale, y: now.origin.y + dy / view.scale } })
    }
  }
  function up(event: PointerEvent<HTMLDivElement>) {
    const now = drag.current
    drag.current = null
    if (!now) return
    if (now.type === 'link') {
      setLinking(undefined)
      if (!editor) return
      const over = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('.graph-node')
      if (over) {
        const to = Number(over.dataset.scene)
        // A choice can't lead to the opening lines, which have no heading.
        if (to < 0) return
        openEditor(now.from, addLinkedChoice(editor, now.from, to))
      } else if ((event.target as HTMLElement).closest('.graph-canvas')) {
        const at = world(event)
        const made = addScene(editor, 'NEW SCENE', now.from)
        const id = editor.state.doc.maybeChild(made.scene)?.attrs.sceneId
        if (typeof id === 'string') {
          onLayout({ ...layout, [id]: { x: Math.round(at.x), y: Math.round(at.y - nodeHeight / 2) } })
          // The new heading is selected, ready to be named.
          setFocusLine(made.scene)
          setEditing(id)
        }
      }
    } else if (now.type === 'move') {
      setMoving(undefined)
      if (now.moved) { place(now.node, moving?.at ?? now.origin); return }
      const time = event.timeStamp
      if (lastClick.current.index === now.node.index && time - lastClick.current.time < doubleClick) { openEditor(now.node.index); lastClick.current.time = 0 }
      else { lastClick.current = { index: now.node.index, time }; onJump(Math.max(0, now.node.index)) }
    }
  }
  function zoom(event: WheelEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest('.scene-editor')) return
    const box = canvas.current!.getBoundingClientRect()
    const scale = Math.min(maxScale, Math.max(minScale, view.scale * Math.exp(-event.deltaY * .0015)))
    // Keeps the point under the pointer where it is.
    const px = event.clientX - box.left, py = event.clientY - box.top
    setView({ scale, x: px - (px - view.x) * scale / view.scale, y: py - (py - view.y) * scale / view.scale })
  }
  // React's wheel listener is passive, so the page would scroll too; this one can stop it.
  useEffect(() => {
    const element = canvas.current
    const stop = (event: globalThis.WheelEvent) => { if (!(event.target as HTMLElement).closest('.scene-editor')) event.preventDefault() }
    element?.addEventListener('wheel', stop, { passive: false })
    return () => element?.removeEventListener('wheel', stop)
  }, [])

  /** Arrow keys go to the nearest scene that way, and bring it into view. E edits the scene. */
  function nodeKey(event: KeyboardEvent, from: GraphNode) {
    if (event.key.toLowerCase() === 'e' && !event.ctrlKey && !event.metaKey && !event.altKey) { event.preventDefault(); openEditor(from.index); return }
    const direction = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[event.key]
    if (!direction) return
    event.preventDefault()
    const at = places.get(from.index)!
    let best: { index: number; score: number } | undefined
    for (const [index, point] of places) {
      const dx = point.x - at.x, dy = point.y - at.y
      const along = dx * direction[0] + dy * direction[1]
      if (index === from.index || along <= 0) continue
      const score = along + Math.abs(dx * direction[1] + dy * direction[0]) * 2
      if (!best || score < best.score) best = { index, score }
    }
    if (best === undefined) return
    canvas.current?.querySelector<HTMLElement>(`[data-scene="${best.index}"]`)?.focus()
    const point = places.get(best.index)!, box = canvas.current!.getBoundingClientRect()
    const left = view.x + point.x * view.scale, top = view.y + point.y * view.scale
    if (left < 0 || top < 0 || left + nodeWidth * view.scale > box.width || top + nodeHeight * view.scale > box.height) {
      setView({ ...view, x: box.width / 2 - (point.x + nodeWidth / 2) * view.scale, y: box.height / 2 - (point.y + nodeHeight / 2) * view.scale })
    }
  }
  function keys(event: KeyboardEvent<HTMLDivElement>) {
    if (!edge || !editor || (event.target as HTMLElement).closest('input, textarea, select')) return
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); relink(editor, edge.choice!, null) }
    if (event.key === 'Escape') { event.stopPropagation(); setSelected(undefined) }
  }

  const problems = graph.nodes.filter(node => node.unreachable || node.stuck || node.broken).length
  const points = [...places.values()]
  const width = Math.max(0, ...points.map(point => point.x)) + nodeWidth + margin
  const height = Math.max(0, ...points.map(point => point.y)) + nodeHeight + margin
  const linkFrom = linking && places.get(linking.from)
  const menuAt = edge && edgeGeometry(edge, places.get(edge.from), places.get(edge.to))?.labelAt

  return <section className="pane graph-pane" aria-label="Dialog graph">
    <header className="pane-header">
      <span className="graph-title"><Waypoints size={14} />Dialog graph</span>
      <span className="graph-summary" role="status">{graph.nodes.length} {graph.nodes.length === 1 ? 'scene' : 'scenes'}{problems ? `, ${problems} with problems` : ''}</span>
      <span className="graph-actions">
        {speakers.length > 0 && <label className="tool-select graph-filter"><span className="sr-only">Show one character’s scenes</span>
          <select value={showing} onChange={event => setSpeaker(event.target.value)}>
            <option value="">Everyone</option>{speakers.map(name => <option key={name} value={name}>{name}</option>)}
          </select></label>}
        {Object.keys(layout).length > 0 && <button className="icon-button" aria-label="Tidy layout" title="Tidy layout: put every scene back in its column" onClick={() => onLayout({})}><LayoutGrid size={15} /></button>}
        <button className="icon-button" aria-label="Fit to view" title="Fit to view" onClick={fit}><Maximize2 size={15} /></button>
        <button className="icon-button" aria-label="Close dialog graph" title="Close dialog graph" onClick={onClose}><X size={15} /></button>
      </span>
    </header>
    <div className={`graph-canvas${linking ? ' linking' : ''}`} ref={canvas} tabIndex={-1} onWheel={zoom} onKeyDown={keys}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; setMoving(undefined); setLinking(undefined) }}>
      {graph.nodes.length < 2 && <p className="panel-note graph-empty">Add scene headings, and choices that lead to them, to see the story’s paths here.{editor ? ' Or drag from the dot on Start to make a scene.' : ''}</p>}
      <div className="graph-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
        <svg className="graph-edges" width={width} height={height} aria-hidden="true">
          <defs>
            <marker id="graph-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" /></marker>
            <marker id="graph-arrow-never" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" /></marker>
          </defs>
          {graph.edges.map(item => <Edge key={item.id} edge={item} from={places.get(item.from)} to={places.get(item.to)} selected={item.id === selected}
            faded={!lit(item.from) || !lit(item.to)} onSelect={editor && item.choice !== null ? () => selectEdge(item.id) : undefined} />)}
          {linkFrom && <path className="graph-linking" d={`M${linkFrom.x + nodeWidth} ${linkFrom.y + nodeHeight / 2} L${linking.to.x} ${linking.to.y}`} markerEnd="url(#graph-arrow)" />}
        </svg>
        {graph.nodes.map(node => {
          const at = places.get(node.index)!
          return <div key={node.index} className="graph-slot">
            <Node node={node} at={at} current={node.index === current} npcs={npcs} faded={!lit(node.index)} editable={!!editor}
              missing={graph.missing.filter(item => item.from === node.index).map(item => item.label)}
              onKeyboardOpen={() => onJump(Math.max(0, node.index))} onKey={event => nodeKey(event, node)} />
            {editor && <span className="graph-handle" data-handle={node.index} title="Drag to another scene to add a choice, or to empty space to make a new scene"
              style={{ left: at.x + nodeWidth - 6, top: at.y + nodeHeight / 2 - 6 }} />}
          </div>
        })}
        {edge && menuAt && editor && <div className="edge-menu" role="group" aria-label={`Choice “${edge.label}”`} style={{ left: menuAt.x, top: menuAt.y + 8 }}>
          <label className="tool-select"><span className="sr-only">Where “{edge.label}” leads</span>
            <select value={edge.to} onChange={event => relink(editor, edge.choice!, Number(event.target.value))}>
              {scenes.map(item => <option key={item.index} value={item.index}>→ {item.title}</option>)}
            </select></label>
          <button className="icon-button" aria-label="Edit this choice" title="Edit this choice" onClick={() => openEditor(edge.from)}><Pencil size={14} /></button>
          <button className="icon-button" aria-label="Unlink this choice" title="Unlink: the scene carries on to the next one (Delete)" onClick={() => relink(editor, edge.choice!, null)}><Unlink size={14} /></button>
        </div>}
      </div>
      {editor && editIndex !== undefined && <SceneEditor key={editing} editor={editor} blocks={blocks} scene={editIndex} scenes={scenes} speakers={names} variables={variables} focus={focusLine}
        onClose={() => setEditing(undefined)} onOpen={openEditor} onShow={() => onJump(Math.max(0, editIndex))} />}
    </div>
  </section>
}

function Node({ node, at, current, npcs, faded, editable, missing, onKeyboardOpen, onKey }: {
  node: GraphNode; at: Point; current: boolean; npcs: Npc[]; faded: boolean; editable: boolean; missing: string[];
  onKeyboardOpen: () => void; onKey: (event: KeyboardEvent) => void;
}) {
  // A stripe down the card's edge in the colors of the characters with profiles who speak here.
  const colors = node.speakers.flatMap(name => npcFor(name, npcs)?.color ?? [])
  const stripe = colors.length ? `linear-gradient(${colors.map((color, order) => `${color} ${order / colors.length * 100}% ${(order + 1) / colors.length * 100}%`).join(', ')})` : undefined
  const problems = [
    ...(node.unreachable ? ['No path reaches this scene.'] : []),
    ...(node.stuck ? ['No choice here can ever show, so a player would be stuck.'] : []),
    ...missing.map(label => `“${label}” leads to a scene that’s gone.`),
  ]
  const facts = node.index < 0 && !node.lines && !node.choices ? ['Where the tab begins']
    : [`${node.lines} ${node.lines === 1 ? 'line' : 'lines'}`, ...(node.choices ? [`${node.choices} ${node.choices === 1 ? 'choice' : 'choices'}`] : [])]
  const label = [node.title, node.speakers.length ? `Speakers: ${node.speakers.join(', ')}` : '', facts.join(', '),
    node.changes.length ? `Changes ${node.changes.join(', ')}` : '', ...problems].filter(Boolean).join('. ')
  const hint = editable ? 'Click to show in the script. Double-click or press E to edit. Drag to move.' : 'Show this scene in the script'
  return <button className={`graph-node${stripe ? ' striped' : ''}${current ? ' current' : ''}${problems.length ? ' problem' : ''}${node.unreachable ? ' unreachable' : ''}`}
    data-scene={node.index} data-faded={faded || undefined} style={{ left: at.x, top: at.y, width: nodeWidth, height: nodeHeight, '--stripe': stripe } as CSSProperties}
    aria-label={label} title={[...problems, hint].join('\n')}
    // Pointer clicks are handled by the canvas, which tells a click from a drag; this is Enter and Space.
    onClick={event => { if (event.detail === 0) onKeyboardOpen() }} onKeyDown={onKey}>
    <strong>{problems.length > 0 && <CircleAlert size={13} aria-hidden="true" />}{node.title}</strong>
    {node.speakers.length > 0 && <span className="graph-speakers">{node.speakers.slice(0, 3).map(name => {
      const color = npcFor(name, npcs)?.color
      return <span key={name} className={color ? 'npc' : undefined} style={color ? { '--npc': color } as CSSProperties : undefined}>{name}</span>
    })}
      {node.speakers.length > 3 && <span>+{node.speakers.length - 3}</span>}</span>}
    <small>{facts.join(' · ')}{node.changes.length ? ` · sets ${node.changes.join(', ')}` : ''}</small>
  </button>
}

/** The path an arrow takes between two cards, and where its label sits. */
function edgeGeometry(edge: GraphEdge, from?: Point, to?: Point): { path: string; labelAt: Point } | undefined {
  if (!from || !to) return undefined
  if (edge.from === edge.to) {
    // A choice that leads back to its own scene loops over the top of the card.
    const x = from.x + nodeWidth - 40, y = from.y
    return { path: `M${x} ${y} C${x} ${y - 50} ${x + 60} ${y - 50} ${x + 30} ${y}`, labelAt: { x: x + 15, y: y - 42 } }
  }
  if (to.x > from.x + nodeWidth / 2) {
    // Forward: out of the right side, into the left.
    const start = { x: from.x + nodeWidth, y: from.y + nodeHeight / 2 }, end = { x: to.x, y: to.y + nodeHeight / 2 }
    const bend = Math.max(40, (end.x - start.x) / 2)
    return { path: `M${start.x} ${start.y} C${start.x + bend} ${start.y} ${end.x - bend} ${end.y} ${end.x} ${end.y}`, labelAt: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 - 6 } }
  }
  if (Math.abs(to.x - from.x) <= nodeWidth / 2 && to.y > from.y) {
    // Down the column.
    const start = { x: from.x + nodeWidth / 2, y: from.y + nodeHeight }, end = { x: to.x + nodeWidth / 2, y: to.y }
    return { path: `M${start.x} ${start.y} C${start.x} ${start.y + 30} ${end.x} ${end.y - 30} ${end.x} ${end.y}`, labelAt: { x: (start.x + end.x) / 2 + 8, y: (start.y + end.y) / 2 + 4 } }
  }
  if (Math.abs(to.x - from.x) <= nodeWidth / 2) {
    // Back up the column: round the right side.
    const x = Math.max(from.x, to.x) + nodeWidth, a = from.y + nodeHeight / 2, b = to.y + nodeHeight / 2
    return { path: `M${from.x + nodeWidth} ${a} C${x + 60} ${a} ${x + 60} ${b} ${to.x + nodeWidth} ${b}`, labelAt: { x: x + 48, y: (a + b) / 2 } }
  }
  // Back to an earlier column: under both cards.
  const start = { x: from.x + nodeWidth / 2, y: from.y + nodeHeight }, end = { x: to.x + nodeWidth / 2, y: to.y + nodeHeight }
  return { path: `M${start.x} ${start.y} C${start.x} ${start.y + 70} ${end.x} ${end.y + 70} ${end.x} ${end.y}`, labelAt: { x: (start.x + end.x) / 2, y: Math.max(start.y, end.y) + 52 } }
}

function Edge({ edge, from, to, faded, selected, onSelect }: { edge: GraphEdge; from?: Point; to?: Point; faded: boolean; selected: boolean; onSelect?: () => void }) {
  const shape = edgeGeometry(edge, from, to)
  if (!shape) return null
  const className = `graph-edge${edge.choice === null ? ' reads-on' : ''}${edge.never ? ' never' : ''}${edge.condition ? ' conditional' : ''}${selected ? ' selected' : ''}`
  const title = edge.choice === null ? 'Carries on into the next scene' : [edge.label, edge.condition, edge.never && `Never shows, because ${edge.never}.`].filter(Boolean).join(' ')
  const text = edge.label.length > 28 ? `${edge.label.slice(0, 27)}…` : edge.label
  return <g className={className} opacity={faded ? .2 : undefined}>
    <title>{title}</title>
    <path d={shape.path} markerEnd={`url(#${edge.never ? 'graph-arrow-never' : 'graph-arrow'})`} />
    {onSelect && <path className="graph-edge-hit" d={shape.path} onPointerDown={event => { event.stopPropagation(); onSelect() }} />}
    {text && <text x={shape.labelAt.x} y={shape.labelAt.y} textAnchor="middle" className={onSelect ? 'graph-edge-hit' : undefined}
      onPointerDown={onSelect ? event => { event.stopPropagation(); onSelect() } : undefined}>{edge.condition ? '◆ ' : ''}{text}</text>}
  </g>
}
