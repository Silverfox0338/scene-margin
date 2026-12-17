import { useRef, useState, type CSSProperties } from 'react'
import { ImagePlus, Plus, Trash2, UserRound } from 'lucide-react'
import { Dialog } from './dialogs'
import { nextColor, npcLimit, npcNoteLimit, readPortrait, type Npc } from './npcs'

/**
 * The project's NPCs: every character who speaks, with a profile or the button to make one, and profiles whose
 * character no longer speaks anywhere. A profile gives the character a color in the dialog graph and in playtest.
 */
export function NpcDialog({ npcs, speakers, onClose, onSave }: {
  npcs: Npc[];
  /** Each name that speaks in the project, with how many scenes it speaks in. */
  speakers: Map<string, number>;
  onClose: () => void; onSave: (npcs: Npc[]) => void;
}) {
  const [profiles, setProfiles] = useState(npcs)
  const [problem, setProblem] = useState('')
  const picking = useRef<string>('')
  const file = useRef<HTMLInputElement>(null)
  const names = [...new Set([...[...speakers.keys()].sort((a, b) => a.localeCompare(b)), ...profiles.map(npc => npc.name)])]
  const change = (name: string, changes: Partial<Npc>) => setProfiles(profiles.map(npc => npc.name === name ? { ...npc, ...changes } : npc))

  async function portrait(chosen: File | undefined) {
    if (!chosen) return
    try { change(picking.current, { portrait: await readPortrait(chosen) }); setProblem('') }
    catch (error) { setProblem(error instanceof Error ? error.message : 'The picture couldn’t be read.') }
  }

  return <Dialog title="NPCs" description="A profile belongs to a character by the name in their cues. It colors their scenes in the dialog graph and their lines in playtest. The script stays as it is." wide onClose={onClose}>
    <form onSubmit={event => { event.preventDefault(); onSave(profiles.map(npc => ({ ...npc, note: npc.note?.trim() || undefined }))) }}>
      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden aria-label="Portrait picture"
        onChange={event => { void portrait(event.target.files?.[0]); event.target.value = '' }} />
      {problem && <p className="inline-error" role="alert">{problem}</p>}
      {names.length ? <ul className="npc-list">{names.map(name => {
        const npc = profiles.find(item => item.name === name)
        const scenes = speakers.get(name) ?? 0
        return <li key={name} className="npc-row" style={npc ? { '--npc': npc.color } as CSSProperties : undefined}>
          <span className="npc-portrait" aria-hidden="true">{npc?.portrait ? <img src={npc.portrait} alt="" /> : <UserRound size={18} />}</span>
          <span className="npc-name"><strong>{name}</strong><small>{scenes ? `Speaks in ${scenes} ${scenes === 1 ? 'scene' : 'scenes'}` : 'Not in the script'}</small></span>
          {npc ? <>
            <input type="color" aria-label={`Color for ${name}`} value={npc.color} onChange={event => change(name, { color: event.target.value })} />
            <input className="npc-note" aria-label={`Note for ${name}`} placeholder="Note" value={npc.note ?? ''} maxLength={npcNoteLimit} onChange={event => change(name, { note: event.target.value })} />
            <span className="npc-actions">
              <button type="button" className="icon-button" aria-label={npc.portrait ? `Change portrait for ${name}` : `Add portrait for ${name}`} title={npc.portrait ? 'Change portrait' : 'Add portrait'}
                onClick={() => { picking.current = name; file.current?.click() }}><ImagePlus size={15} /></button>
              {npc.portrait && <button type="button" className="button quiet compact" onClick={() => change(name, { portrait: undefined })}>Remove portrait</button>}
              <button type="button" className="icon-button" aria-label={`Remove profile for ${name}`} title="Remove profile" onClick={() => setProfiles(profiles.filter(item => item.name !== name))}><Trash2 size={15} /></button>
            </span>
          </> : <button type="button" className="button quiet" disabled={profiles.length >= npcLimit}
            onClick={() => setProfiles([...profiles, { name, color: nextColor(profiles) }])}><Plus size={15} />Create profile</button>}
        </li>
      })}</ul> : <p className="panel-note">No one speaks in this project yet. Write a character cue, and they’ll be listed here.</p>}
      <div className="dialog-actions">
        <button type="button" className="button quiet" onClick={onClose}>Cancel</button>
        <button className="button primary">Save NPCs</button>
      </div>
    </form>
  </Dialog>
}
