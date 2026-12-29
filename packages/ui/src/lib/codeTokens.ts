// Syntax colors for code blocks in an app without a CodeMirror editor (the web): the same roles as the Walph editor
// theme, painted by `styles/code-tokens.css` from the `--syn-*` tokens, so both themes follow.
import { syntaxHighlighting } from '@codemirror/language'
import type { Extension } from '@codemirror/state'
import { tagHighlighter, tags as t } from '@lezer/highlight'

const highlighter = tagHighlighter([
  {
    tag: [t.keyword, t.modifier, t.controlKeyword, t.operatorKeyword, t.definitionKeyword, t.moduleKeyword, t.self],
    class: 'tok-keyword'
  },
  {
    tag: [t.function(t.variableName), t.function(t.definition(t.variableName)), t.function(t.propertyName)],
    class: 'tok-function'
  },
  { tag: [t.typeName, t.className, t.namespace, t.standard(t.typeName)], class: 'tok-type' },
  { tag: [t.string, t.special(t.string), t.url, t.character, t.attributeValue], class: 'tok-string' },
  { tag: [t.number, t.bool, t.null, t.atom, t.unit], class: 'tok-number' },
  { tag: [t.constant(t.name), t.standard(t.name), t.regexp, t.escape, t.labelName], class: 'tok-constant' },
  { tag: [t.propertyName, t.definition(t.propertyName), t.attributeName], class: 'tok-property' },
  { tag: [t.tagName, t.special(t.tagName)], class: 'tok-tag' },
  { tag: [t.variableName, t.definition(t.variableName), t.name], class: 'tok-variable' },
  {
    tag: [t.operator, t.punctuation, t.separator, t.bracket, t.angleBracket, t.derefOperator, t.meta],
    class: 'tok-operator'
  },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], class: 'tok-comment' },
  { tag: t.heading, class: 'tok-heading' },
  { tag: t.emphasis, class: 'tok-emphasis' },
  { tag: t.strong, class: 'tok-strong' },
  { tag: t.link, class: 'tok-link' },
  { tag: t.invalid, class: 'tok-invalid' }
])

/** For `setHighlightTheme`. */
export const tokenHighlightTheme: Extension = syntaxHighlighting(highlighter)
