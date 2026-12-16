import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { HighlightStyle, StreamLanguage, bracketMatching, indentOnInput, syntaxHighlighting } from '@codemirror/language'
import { verilog } from '@codemirror/legacy-modes/mode/verilog'
import { Annotation, EditorState, Transaction } from '@codemirror/state'
import { EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import { useEffect, useLayoutEffect, useRef } from 'react'

import type { LabFile } from './sources'

const external = Annotation.define<boolean>()

const highlight = HighlightStyle.define([
  { tag: tags.comment, color: 'var(--quiet)', fontStyle: 'italic' },
  { tag: [tags.keyword, tags.controlKeyword, tags.definitionKeyword], color: '#dfbeff' },
  { tag: [tags.typeName, tags.atom], color: '#a3e8d6' },
  { tag: [tags.number, tags.literal, tags.string], color: '#ffcc9a' },
  { tag: [tags.meta, tags.macroName, tags.special(tags.variableName)], color: '#ffb875' },
  { tag: [tags.operator, tags.punctuation], color: 'var(--muted)' },
])

interface EditorProps {
  file: LabFile
  source: string
  onChange: (source: string) => void
  onRun: () => void
}

export default function Editor({ file, source, onChange, onRun }: EditorProps) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView>(null)
  const props = useRef({ source, onChange, onRun })

  useLayoutEffect(() => {
    props.current = { source, onChange, onRun }
  })

  useEffect(() => {
    if (!host.current) return
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: props.current.source,
        extensions: [
          EditorState.tabSize.of(2), history(), lineNumbers(), highlightActiveLine(), highlightActiveLineGutter(),
          StreamLanguage.define(verilog), indentOnInput(), bracketMatching(), syntaxHighlighting(highlight),
          keymap.of([
            { key: 'Mod-Enter', run: () => { props.current.onRun(); return true } },
            ...defaultKeymap, ...historyKeymap,
          ]),
          EditorView.contentAttributes.of({
            'aria-label': file + ' Verilog source', spellcheck: 'false',
            autocapitalize: 'off', autocomplete: 'off',
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !update.transactions.some((transaction) => transaction.annotation(external))) {
              props.current.onChange(update.state.doc.toString())
            }
          }),
        ],
      }),
    })
    view.current = editor
    return () => {
      view.current = null
      editor.destroy()
    }
  }, [file])

  useEffect(() => {
    const editor = view.current
    if (!editor || editor.state.doc.toString() === source) return
    editor.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: source },
      annotations: [external.of(true), Transaction.addToHistory.of(false)],
    })
  }, [source])

  return <div ref={host} className="editor-host" />
}
