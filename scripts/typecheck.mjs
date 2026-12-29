// Typechecks every project of the monorepo with TypeScript 7 (`typescript7`; `pnpm exec tsc` is the TS 6 used by the
// linter). The projects come from the `references` of the root `tsconfig.json`, followed through the solution files
// (`files: []`) of each app and package, so a new app only needs its reference there.
// Usage: `pnpm typecheck [filter…]` (filters keep the projects whose path contains one of them, e.g. `apps/desktop`).
// Exits with 1 if any project fails; each project's output is printed in one block.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { availableParallelism } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(import.meta.dirname, '..')

/** JSON with comments and trailing commas (tsconfig files) to plain JSON. Strings are kept as they are. */
export function stripJsonc(text) {
  let out = ''
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (inString) {
      out += char
      if (char === '\\') out += text[++i] ?? ''
      else if (char === '"') inString = false
    } else if (char === '"') {
      inString = true
      out += char
    } else if (char === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++
      out += '\n'
    } else if (char === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2)
      if (i === -1) break
      i++
    } else out += char
  }
  return out.replace(/,(\s*[}\]])/g, '$1')
}

// A reference names either a config file or the folder of its `tsconfig.json`.
const configPath = (path) => (path.endsWith('.json') ? path : join(path, 'tsconfig.json'))

/** The leaf projects reachable from `entry`: a solution file (`files: []` + `references`) is expanded, not checked. */
export function collectProjects(entry, read = (path) => readFileSync(path, 'utf8')) {
  const projects = []
  const seen = new Set()
  const visit = (path) => {
    const file = configPath(path)
    if (seen.has(file)) return
    seen.add(file)
    const config = JSON.parse(stripJsonc(read(file)))
    const references = config.references ?? []
    const isSolution = Array.isArray(config.files) && config.files.length === 0 && references.length > 0
    if (!isSolution) projects.push(file)
    for (const reference of references) visit(resolve(dirname(file), reference.path))
  }
  visit(entry)
  return projects
}

function check(tsc, project) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [tsc, '--noEmit', '-p', project], { cwd: ROOT })
    let output = ''
    child.stdout.on('data', (chunk) => (output += chunk))
    child.stderr.on('data', (chunk) => (output += chunk))
    child.on('close', (code) => done({ project, code, output }))
  })
}

async function main(filters) {
  // The package `exports` hides `bin/`: the binary is found from its package.json, wherever the install hoisted it.
  const pkg = createRequire(import.meta.url).resolve('typescript7/package.json')
  const tsc = join(dirname(pkg), JSON.parse(readFileSync(pkg, 'utf8')).bin.tsc)
  const queue = collectProjects(join(ROOT, 'tsconfig.json')).filter(
    (project) => filters.length === 0 || filters.some((f) => relative(ROOT, project).includes(f))
  )
  const results = []
  const worker = async () => {
    for (let project = queue.shift(); project; project = queue.shift()) results.push(await check(tsc, project))
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(4, availableParallelism() - 1)) }, worker))
  let failed = 0
  for (const { project, code, output } of results) {
    const name = relative(ROOT, project)
    if (code === 0) console.log(`typecheck: ${name} ok`)
    else {
      failed++
      console.error(`typecheck: ${name} failed\n${output.trimEnd()}`)
    }
  }
  return failed === 0 ? 0 : 1
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2))
}
