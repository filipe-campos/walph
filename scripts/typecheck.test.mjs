import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { collectProjects, stripJsonc } from './typecheck.mjs'

describe('stripJsonc', () => {
  it('removes line and block comments and trailing commas, keeping strings intact', () => {
    const text = `{
      // a comment
      "paths": { "@shared/*": ["./src/*"], }, /* block */
      "url": "http://x//y",
    }`
    expect(JSON.parse(stripJsonc(text))).toEqual({ paths: { '@shared/*': ['./src/*'] }, url: 'http://x//y' })
  })

  it('keeps escaped quotes inside strings', () => {
    expect(JSON.parse(stripJsonc('{ "a": "say \\"hi\\" // not a comment" }'))).toEqual({
      a: 'say "hi" // not a comment'
    })
  })
})

describe('collectProjects', () => {
  // Keyed by the resolved path: on Windows `resolve` adds the drive and backslashes.
  const files = {
    [resolve('/r/tsconfig.json')]: '{ "files": [], "references": [{ "path": "./tools.json" }, { "path": "./app" }] }',
    [resolve('/r/tools.json')]: '{ "include": ["x.ts"] }',
    [resolve('/r/app/tsconfig.json')]:
      '{ "files": [], "references": [{ "path": "./a.json" }, { "path": "../tools.json" }] }',
    [resolve('/r/app/a.json')]: '{ "include": ["src"], "references": [{ "path": "../tools.json" }] }'
  }
  const read = (path) => {
    const text = files[path]
    if (text === undefined) throw new Error(`unexpected read ${path}`)
    return text
  }

  it('expands solution files and returns each leaf project once, in reference order', () => {
    expect(collectProjects(resolve('/r/tsconfig.json'), read)).toEqual([
      resolve('/r/tools.json'),
      resolve('/r/app/a.json')
    ])
  })
})
