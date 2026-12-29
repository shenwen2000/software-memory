// Live, local experiment. Only run against a store you prepared and trust.
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync,
  unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { projects, casesFor, identityFor } from './projects.mjs'
import { expectations, fixture } from './contract.mjs'
import { saveReceipt } from '../../src/evidence.mjs'
import { evaluate } from '../../src/evaluate.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const { values } = parseArgs({ options: {
  store: { type: 'string' }, out: { type: 'string' }, rounds: { type: 'string', default: '1' },
  only: { type: 'string' }, mode: { type: 'string', default: 'all' }
} })
if (!values.out || !/^(?:[1-9]|10)$/.test(values.rounds) ||
    !['all', 'source', 'release'].includes(values.mode) ||
    (values.only && !projects.some(p => p.name === values.only))) {
  throw new Error('Expected --out <new directory> [--store <store>] [--rounds 1..10] [--mode all|source|release] [--only eslint|stylelint|prettier]')
}
const store = resolve(values.store ?? join(here, '../.runs/upstream'))
const root = resolve(values.out)
const tmp = realpathSync(tmpdir())
const rounds = Number(values.rounds)
const load = path => JSON.parse(readFileSync(path, 'utf8'))
const runtime = `node ${process.versions.node} · ${process.platform}-${process.arch}`

function entries(plan) {
  const { project, deps, pair, sides, mode } = plan
  const dir = join(store, 'work', deps)
  const lock = readFileSync(join(here, 'deps', deps, 'package-lock.json'))
  if (!readFileSync(join(dir, 'package-lock.json')).equals(lock)) throw new Error('Unexpected dependency lock')
  const [before, after] = sides.map((side, i) => {
    const pkg = join(dir, side)
    const manifest = load(join(pkg, 'package.json'))
    if (manifest.name !== project.name || (mode !== 'source' && manifest.version !== pair[i])) {
      throw new Error('Unexpected tool version')
    }
    return join(pkg, project.entry)
  })
  return { before, after, pair, identity: identityFor(plan) }
}

function scratch(fn) {
  const dir = mkdtempSync(join(tmp, 'memory-upstream-'))
  try {
    return fn(dir)
  } finally {
    if (dirname(dir) !== tmp || realpathSync(dir) !== dir) throw new Error('Scratch location changed')
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}

// Restore the exact bytes and mtimes at the same absolute path. Cache keys may
// contain absolute filenames. Moving the files to a new directory loses the bug.
function snapshot(dir) {
  const files = readdirSync(dir).sort()
  const saved = files.map(name => {
    const file = join(dir, name)
    if (!lstatSync(file).isFile() || statSync(file).size > 1048576) throw new Error('Unexpected workspace artifact')
    return { file, bytes: readFileSync(file), time: statSync(file).mtimeMs }
  })
  return () => {
    if (JSON.stringify(readdirSync(dir).sort()) !== JSON.stringify(files)) throw new Error('Working set changed')
    for (const { file, bytes, time } of saved) {
      if (!lstatSync(file).isFile()) throw new Error('Workspace file replaced')
      if (!readFileSync(file).equals(bytes)) writeFileSync(file, bytes)
      if (statSync(file).mtimeMs !== time) utimesSync(file, time / 1000, time / 1000)
      if (!readFileSync(file).equals(bytes) || Math.abs(statSync(file).mtimeMs - time) > 1) {
        throw new Error('Unable to restore input before rebuilding')
      }
    }
  }
}

function exercise(name, { before, after }, round) {
  function separate(entry, warm = false, variant) {
    return scratch(dir => {
      const project = fixture(name, dir, variant)
      project.setup(warm ? entry : null)
      const result = project.measure(entry)
      if (result.hadCache !== warm) throw new Error('Control did not start with the intended cache state')
      return result
    })
  }
  const parentCold = separate(before)
  const clean = separate(after)
  const candidateWarm = separate(after, true)
  const controls = { parentCold, candidateWarm }
  if (name === 'prettier' && round === 1) {
    controls.parentNoIgnore = separate(before, true, { ignore: false })
    controls.candidateCollision = separate(after, true, { collision: true })
    controls.candidateCollisionNoIgnore = separate(after, true, { collision: true, ignore: false })
    controls.candidateCollisionContent = separate(after, true, { collision: true, strategy: 'content' })
  }
  const paths = scratch(dir => {
    const project = fixture(name, dir)
    project.setup(before)
    const initial = project.measure(before)
    if (!initial.hadCache || !initial.preserved || initial.targetMet || !parentCold.targetMet ||
        !parentCold.preserved || parentCold.hadCache) throw new Error('Could not isolate a cache-dependent failure')
    const restore = snapshot(dir)
    const upgrade = project.measure(after)
    if (!upgrade.hadCache) throw new Error('Old cache was unavailable')
    restore()
    unlinkSync(project.cache)
    const rebuild = project.measure(after)
    if (rebuild.hadCache || clean.hadCache) throw new Error('Unexpected cache')
    return { before: initial, clean, upgrade, rebuild }
  })
  return { controls, paths }
}

function observation(name, source, metrics) {
  const [goal, failure] = expectations[name]
  return {
    source, runtime,
    tests: [
      { name: goal, ...(metrics.targetMet ? { status: 'pass' } : { status: 'fail', signature: failure }) },
      { name: 'other project inputs preserved', ...(metrics.preserved ? { status: 'pass' } : { status: 'fail', signature: 'changed-input' }) }
    ], metrics
  }
}

mkdirSync(dirname(root), { recursive: true })
mkdirSync(root)
const controlsDir = join(root, '.controls')
mkdirSync(controlsDir)
let failed = false
for (const p of projects) {
  if (values.only && values.only !== p.name) continue
  for (const plan of casesFor(p)) {
    if (values.mode !== 'all' && (values.mode === 'source') !== (plan.mode === 'source')) continue
    const { id } = plan
    const out = join(root, id)
    const records = []
    console.log('Starting', id)
    try {
      const run = entries(plan)
      for (let round = 1; round <= rounds; round++) {
        const { paths, controls } = exercise(p.name, run, round)
        for (const [lane, metrics] of Object.entries(paths)) {
          const item = { lane, round, version: run.pair[lane === 'before' ? 0 : 1],
            ...(['upgrade', 'rebuild'].includes(lane) ? { from: run.pair[0] } : {}),
            report: observation(p.name, run.identity, metrics) }
          await saveReceipt(out, item)
          records.push(item)
        }
        writeFileSync(join(controlsDir, `${id}.${round}.json`),
          JSON.stringify({ id, round, source: run.identity, runtime, versions: run.pair, controls }, null, 2) + '\n', { flag: 'wx' })
        const result = evaluate(records)
        console.log(id, round, result.outcome, 'candidate warm', controls.candidateWarm.targetMet,
          'actual CLI exits', Object.values(paths).map(m => m.cliExit).join(','))
      }
    } catch (error) {
      failed = true
      console.error(id, error.message.slice(0, 220))
      // history must not silently report a successful subset of an incomplete run.
      mkdirSync(out, { recursive: true })
      writeFileSync(join(out, 'incomplete.json'), '{}\n', { flag: 'wx' })
    }
  }
}
if (failed) process.exitCode = 2
