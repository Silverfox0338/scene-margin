import { Command as CommandIcon, Plus, Puzzle } from 'lucide-react'
import { Dialog } from './dialogs'
import { blockNames, type Kind } from './model'
import { PluginField } from './PluginFields'
import { allows, isField, showShortcut, suits, type Installed, type Panel, type Snippet, type Widget } from './plugins'
import type { PluginTools as Tools } from './usePlugins'

type Shared = { tools: Tools; onJump: (block: number) => void }
const isMac = /Mac/.test(navigator.platform)

function PanelWidget({ widget, panel, plugin, tools, onJump }: Shared & { widget: Widget; panel: Panel; plugin: Installed }) {
  if (isField(widget)) {
    return <PluginField field={widget} value={tools.fieldsFor(plugin, panel)[widget.id] ?? widget.value} onChange={value => tools.changeField(plugin, panel, widget.id, value)} />
  }
  switch (widget.type) {
    case 'text': return <p>{widget.text}</p>
    case 'heading': return <h5>{widget.text}</h5>
    case 'button': {
      const command = plugin.commands.find(command => command.id === widget.command)
      return command ? <button className="button quiet compact" disabled={tools.busy} onClick={() => tools.run(plugin, command, panel)}>{widget.label}</button> : null
    }
    case 'stat': return <div className="plugin-stat"><span>{widget.label}</span><strong>{widget.value}</strong></div>
    case 'bar': return <label className="plugin-bar"><span>{widget.label}</span><span>{widget.detail ?? widget.value.toLocaleString()}</span><progress value={Math.min(widget.value, widget.max)} max={widget.max} /></label>
    case 'list': return <ul className="plugin-list">{widget.items.map((item, index) => <li key={index}>{item.block === undefined
      ? <div><span>{item.text}</span>{item.detail && <small>{item.detail}</small>}</div>
      : <button onClick={() => onJump(item.block!)}><span>{item.text}</span>{item.detail && <small>{item.detail}</small>}</button>}</li>)}</ul>
    case 'table': return <div className="plugin-table" tabIndex={0} role="region" aria-label={panel.title}><table><thead><tr>{widget.columns.map((column, index) => <th key={index} scope="col">{column}</th>)}</tr></thead>
      <tbody>{widget.rows.map((row, index) => <tr key={index}>{row.map((cell, column) => <td key={column}>{cell}</td>)}</tr>)}</tbody></table></div>
  }
}

function PluginSection({ plugin, kinds, tools, onJump, onSnippet }: Shared & { plugin: Installed; kinds: Kind[]; onSnippet: (snippet: Snippet) => void }) {
  const live = tools.live[plugin.id]
  const snippets = snippetsFor(plugin, kinds)
  return <section className="plugin-tools-section" aria-label={plugin.name}><h3 className="section-label">{plugin.name}</h3>
    {tools.paused[plugin.id] && <div className="plugin-paused" role="alert"><p>Paused after repeated errors: {tools.paused[plugin.id]}</p>
      <button className="button quiet compact" onClick={() => tools.resume(plugin)}>Resume</button></div>}
    {plugin.panels.map(panel => <div className="plugin-panel" key={panel.id}><h4>{panel.title}</h4>
      {(live?.panels[panel.id] ?? panel.widgets).map((widget, index) => <PanelWidget key={isField(widget) ? widget.id : index} widget={widget} panel={panel} plugin={plugin} tools={tools} onJump={onJump} />)}</div>)}
    {live && plugin.checks.map(check => {
      const issues = live.checks[check.id] ?? []
      return <div className="plugin-panel" key={check.id}><h4>{check.label}</h4>{issues.length ? <ul className="plugin-list">{issues.map((issue, index) => {
        const excerpt = tools.excerpt(issue)
        return <li key={index}>
        <button onClick={() => onJump(issue.block)}><span>{issue.message}</span>{excerpt && <small>{excerpt}</small>}</button>
        {issue.fix !== undefined && allows(plugin, 'script.edit') && <button className="button quiet compact" aria-label={`Fix: ${issue.message}`} onClick={() => tools.fix(plugin, issue)}>Fix</button>}
      </li>
      })}</ul> : <p>Nothing found.</p>}</div>
    })}
    {plugin.commands.map(command => <button className="button quiet compact plugin-command" key={command.id} disabled={tools.busy || !suits(command, tools.format)} onClick={() => tools.run(plugin, command)}>
      <CommandIcon size={15} /> <span>{command.label}</span>{command.shortcut && <kbd>{showShortcut(command.shortcut, isMac)}</kbd>}</button>)}
    {snippets.map((snippet, index) => <button className="button quiet compact plugin-command" key={index} onClick={() => onSnippet(snippet)}><Plus size={16} /> {snippet.label}</button>)}
    {!plugin.panels.length && !plugin.commands.length && !plugin.checks.length && <p className="tools-empty">{snippets.length ? 'Writing blocks for this script format.' : 'This plugin has no writing tools for this format.'}</p>}
  </section>
}

export const snippetsFor = (plugin: Installed, kinds: Kind[]) => plugin.snippets.filter(snippet => snippet.blocks.every(block => kinds.includes(block.kind)))

export function PluginToolsPanel({ kinds, onManage, ...shared }: Shared & { kinds: Kind[]; onManage: () => void; onSnippet: (snippet: Snippet) => void }) {
  const { tools } = shared
  return <div className="tools-body plugin-tools">
    <button className="button quiet compact manage-button" onClick={onManage}><Puzzle size={16} /> Manage plugins</button>
    {tools.busy && <p role="status">Running command…</p>}
    {tools.feedback && <p className={tools.feedback.error ? 'inline-error' : 'plugin-feedback'} role={tools.feedback.error ? 'alert' : 'status'}>{tools.feedback.text}</p>}
    {tools.enabled.length === 0 && <p className="tools-empty">Install a plugin to add writing tools here.</p>}
    {tools.enabled.map(plugin => <PluginSection key={`${plugin.id}:${plugin.version}`} plugin={plugin} kinds={kinds} {...shared} />)}
  </div>
}

/** Schema 1 commands ask before seeing a selection and before changing anything. */
export function PluginDialogs({ tools }: { tools: Tools }) {
  const { permission, proposal } = tools
  return <>
    {permission && <Dialog title="Share selected text?" description={`${permission.plugin.name} is asking to use the text you selected for “${permission.command.label}”.`} onClose={tools.refuse}>
      <p className="edit-preview">{permission.anchor.selection}</p><div className="dialog-actions"><button className="button quiet" onClick={tools.refuse}>Cancel</button><button className="button primary" onClick={tools.share}>Allow once</button></div>
    </Dialog>}
    {proposal && <Dialog title="Preview plugin edit" description={proposal.message ?? (proposal.edit.type === 'replaceSelection' ? 'Replace the selected script text.' : 'Insert the following elements after the current element.')} onClose={tools.cancelProposal}>
      {proposal.edit.type === 'replaceSelection' ? <div className="edit-comparison"><div><h3>Before</h3><p className="edit-preview">{proposal.anchor.selection}</p></div><div><h3>After</h3><p className="edit-preview">{proposal.edit.text || '(Empty)'}</p></div></div> : <div className="edit-preview">{proposal.edit.blocks.map((block, index) => <div className="preview-block" key={index}><strong>{blockNames[block.kind]}</strong><p>{block.text}</p></div>)}</div>}
      <div className="dialog-actions"><button className="button quiet" onClick={tools.cancelProposal}>Cancel</button><button className="button primary" onClick={tools.applyProposal}>Apply edit</button></div>
    </Dialog>}
  </>
}
