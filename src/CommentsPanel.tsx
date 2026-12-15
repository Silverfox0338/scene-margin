import { Check, MessageSquare, RotateCcw, Trash2 } from 'lucide-react'
import type { ScriptComment } from './model'

export function CommentsPanel({ comments, onJump, onResolve, onRemove }: {
  comments: ScriptComment[]; onJump: (id: string) => void;
  onResolve: (id: string) => void; onRemove: (id: string) => void;
}) {
  const time = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
  const items = [...comments].sort((a, b) => Number(!!a.resolved) - Number(!!b.resolved) || b.createdAt - a.createdAt)
  return <>
    {!items.length ? <p className="outline-empty">Add a comment from the toolbar.</p> : <ul className="comment-list">{items.map(comment => <li key={comment.id}>
      <div className="comment-meta"><MessageSquare size={14} /><time dateTime={new Date(comment.createdAt).toISOString()}>{time.format(comment.createdAt)}</time>
        {comment.resolved && <span className="comment-state">Resolved</span>}</div>
      {comment.quote && <button className="comment-quote comment-jump" onClick={() => onJump(comment.id)} title="Go to commented text">{comment.quote}</button>}
      <p>{comment.body}</p>
      <div className="comment-actions">
        <button className="button quiet compact" onClick={() => onResolve(comment.id)}>{comment.resolved ? <RotateCcw size={13} /> : <Check size={13} />}{comment.resolved ? 'Reopen' : 'Resolve'}</button>
        <button className="icon-button danger-ink" aria-label="Delete comment" title="Delete comment" onClick={() => onRemove(comment.id)}><Trash2 size={15} /></button>
      </div>
    </li>)}</ul>}
  </>
}
