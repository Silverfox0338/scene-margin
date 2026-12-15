import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Check, ChevronDown } from 'lucide-react'

export type MenuAction = {
  label: string; icon?: ReactNode; shortcut?: string; disabled?: boolean; run: () => void;
  /** Marks a choice: checked shows a tick, unchecked keeps its space. */
  checked?: boolean; separated?: boolean;
}

export function EditorMenu({ label, items, content, extraClass = '', icon, iconOnly = false }: { label: string; items: MenuAction[];
  /** Anything shown above the items. */
  content?: (close: () => void) => ReactNode; extraClass?: string; icon?: ReactNode; iconOnly?: boolean }) {
  const [open, setOpen] = useState(false)
  const container = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const popover = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])
  useLayoutEffect(() => {
    const menu = popover.current
    if (!open || !menu) return
    const { left, right } = menu.getBoundingClientRect()
    const shift = Math.max(Math.min(0, window.innerWidth - 8 - right), 8 - left)
    if (shift) menu.style.translate = `${shift}px`
  }, [open])
  function choose(action: () => void) {
    setOpen(false)
    trigger.current?.focus()
    action()
  }
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && open) {
      setOpen(false)
      trigger.current?.focus()
      event.stopPropagation()
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const move = () => {
      const buttons = Array.from(popover.current?.querySelectorAll<HTMLButtonElement>('button:enabled') ?? [])
      if (!buttons.length) return
      const index = buttons.findIndex(button => button === document.activeElement)
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
        : event.key === 'ArrowUp' ? (index < 0 ? buttons.length - 1 : (index - 1 + buttons.length) % buttons.length)
          : (index + 1) % buttons.length
      buttons[next].focus()
    }
    if (open) move()
    else { setOpen(true); requestAnimationFrame(move) }
  }
  return <div className={`menu-control ${extraClass}`} ref={container} onKeyDown={navigate} onBlur={event => {
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
  }}>
    <button className="menu-trigger" ref={trigger} aria-expanded={open} title={iconOnly ? label : undefined} onClick={() => setOpen(!open)}>{icon}<span className={iconOnly ? 'sr-only' : undefined}>{label}</span>{icon && !iconOnly && <ChevronDown size={13} />}</button>
    {open && <div className="menu-popover" ref={popover}>
      {content?.(() => { setOpen(false); trigger.current?.focus() })}
      {items.map((item, index) => <button key={index} className={item.separated ? 'separated' : undefined} disabled={item.disabled} aria-pressed={item.checked} onClick={() => choose(item.run)}>
        {item.checked !== undefined && <Check className="menu-check" size={15} style={{ visibility: item.checked ? 'visible' : 'hidden' }} />}{item.icon}<span>{item.label}</span>{item.shortcut && <kbd>{item.shortcut}</kbd>}</button>)}
    </div>}
  </div>
}
