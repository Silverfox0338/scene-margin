import { useEffect, type RefObject } from 'react'
import type { Editor } from '@tiptap/react'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

/** How far down the pane the line being typed stays. A little above the middle leaves more of what's next in view. */
export const typewriterHeight = .45
const key = new PluginKey('typewriter')

/** Scrolls so the cursor sits at the typewriter line. */
function center(view: EditorView, scroller: HTMLElement) {
  const caret = view.coordsAtPos(view.state.selection.head)
  const frame = scroller.getBoundingClientRect()
  const shift = (caret.top + caret.bottom) / 2 - (frame.top + frame.height * typewriterHeight)
  if (Math.abs(shift) > 1) scroller.scrollTop += shift
}

/**
 * Typewriter scrolling: while it's on, typing and moving the cursor with the keyboard keep the current line at
 * the same height on screen, and the page moves instead. Clicking somewhere leaves the page where it is.
 */
export function useTypewriter(editor: Editor | null, scroller: RefObject<HTMLElement | null>, enabled: boolean) {
  useEffect(() => {
    if (!editor || !enabled) return
    const plugin = new Plugin({
      key,
      props: {
        // Called in place of the usual scroll whenever an edit or key press asks to show the cursor.
        handleScrollToSelection(view) {
          if (!scroller.current) return false
          center(view, scroller.current)
          return true
        },
      },
    })
    let added = false
    const add = () => {
      if (added || editor.isDestroyed) return
      added = true
      editor.registerPlugin(plugin)
      if (editor.view.hasFocus() && scroller.current) center(editor.view, scroller.current)
    }
    // When it's on as the page opens, the editor isn't on the page yet.
    if (editor.isInitialized) add()
    else editor.on('create', add)
    return () => {
      editor.off('create', add)
      if (added && !editor.isDestroyed) editor.unregisterPlugin(key)
    }
  }, [editor, scroller, enabled])
}
