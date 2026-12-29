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
  const files = {
    '/r/tsconfig.json': '{ "files": [], "references": [{ "path": "./tools.json" }, { "path": "./app" }] }',
    '/r/tools.json': '{ "include": ["x.ts"] }',
    '/r/app/tsconfig.json': '{ "files": [], "references": [{ "path": "./a.json" }, { "path": "../tools.json" }] }',
    '/r/app/a.json': '{ "include": ["src"], "references": [{ "path": "../tools.json" }] }'
  }
  const read = (path) => {
    const text = files[path]
    if (text === undefined) throw new Error(`unexpected read ${path}`)
    return text
  }

  it('expands solution files and returns each leaf project once, in reference order', () => {
    expect(collectProjects('/r/tsconfig.json', read)).toEqual(['/r/tools.json', '/r/app/a.json'])
  })
})
