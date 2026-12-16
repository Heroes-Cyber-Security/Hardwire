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
  { tag: tags.comment, color: '#78818b', fontStyle: 'italic' },
  { tag: [tags.keyword, tags.controlKeyword, tags.definitionKeyword], color: '#d4affb' },
  { tag: [tags.typeName, tags.atom], color: '#86c5c1' },
  { tag: [tags.number, tags.literal, tags.string], color: '#eab684' },
  { tag: [tags.meta, tags.macroName, tags.special(tags.variableName)], color: '#f6a453' },
  { tag: [tags.operator, tags.punctuation], color: '#aab4bd' },
])

interface EditorProps {
  file: LabFile
  source: string
  onChange: (source: string) => void
  onCursor: (line: number, column: number) => void
  onRun: () => void
}

export default function Editor({ file, source, onChange, onCursor, onRun }: EditorProps) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView>(null)
  const props = useRef({ source, onChange, onCursor, onRun })

  useLayoutEffect(() => {
    props.current = { source, onChange, onCursor, onRun }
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
            if (update.docChanged || update.selectionSet) {
              const position = update.state.selection.main.head
              const line = update.state.doc.lineAt(position)
              props.current.onCursor(line.number, position - line.from + 1)
            }
          }),
        ],
      }),
    })
    view.current = editor
    props.current.onCursor(1, 1)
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
