import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { HighlightStyle, StreamLanguage, bracketMatching, indentOnInput, syntaxHighlighting } from '@codemirror/language'
import { verilog } from '@codemirror/legacy-modes/mode/verilog'
import { Annotation, Compartment, EditorState, Transaction } from '@codemirror/state'
import { Decoration, EditorView, MatchDecorator, ViewPlugin, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view'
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
  selectedSignal?: string
  onPosition: (position: { line: number; column: number }) => void
}

export default function Editor({ file, source, onChange, onRun, selectedSignal, onPosition }: EditorProps) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView>(null)
  const signalHighlight = useRef(new Compartment())
  const props = useRef({ source, onChange, onRun, onPosition })

  useLayoutEffect(() => {
    props.current = { source, onChange, onRun, onPosition }
  })

  useEffect(() => {
    if (!host.current) return
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: props.current.source,
        extensions: [
          signalHighlight.current.of([]),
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
            if (update.selectionSet || update.docChanged) {
              const head = update.state.selection.main.head
              const line = update.state.doc.lineAt(head)
              props.current.onPosition({ line: line.number, column: head - line.from + 1 })
            }
            if (update.docChanged && !update.transactions.some((transaction) => transaction.annotation(external))) {
              props.current.onChange(update.state.doc.toString())
            }
          }),
        ],
      }),
    })
    view.current = editor
    props.current.onPosition({ line: 1, column: 1 })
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

  useEffect(() => {
    const editor = view.current
    if (!editor) return
    const extension = selectedSignal ? highlightSignal(selectedSignal) : []
    editor.dispatch({ effects: signalHighlight.current.reconfigure(extension) })
  }, [file, selectedSignal])

  return <div ref={host} className="editor-host" />
}

function highlightSignal(signal: string) {
  const name = signal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const matcher = new MatchDecorator({
    regexp: new RegExp('(?<![\\w$])' + name + '(?![\\w$])', 'g'),
    decoration: Decoration.mark({ class: 'cm-inspected-signal' }),
  })
  return ViewPlugin.fromClass(class {
    decorations
    constructor(view: EditorView) {
      this.decorations = matcher.createDeco(view)
    }
    update(update: Parameters<MatchDecorator['updateDeco']>[0]) {
      this.decorations = matcher.updateDeco(update, this.decorations)
    }
  }, { decorations: (plugin) => plugin.decorations })
}
