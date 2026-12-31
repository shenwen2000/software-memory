// Controlled dependency comparison. Only the copied cache package changes.
// Run after npm ci in this directory. No package installation at replay time.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { saveReceipt } from '../../src/evidence.mjs'

const { values } = parseArgs({ options: { out: { type: 'string' }, rounds: { type: 'string', default: '3' } } })
if (!values.out || !/^(?:[1-9]|10)$/.test(values.rounds)) throw new Error('Expected --out <new directory> [--rounds 1..10]')
const here = dirname(fileURLToPath(import.meta.url))
const modules = join(here, 'node_modules')
const file = name => readFileSync(join(here, name))
const read = path => readFileSync(path, 'utf8')
const pkg = path => JSON.parse(read(join(path, 'package.json')))
const base = 'file-entry-cache'
const next = 'cache-fixed'
const label = id => 'stylelint 17.12.0 / file-entry-cache ' + (id === base ? '11.1.3' : '11.1.7')
const runtime = 'node ' + process.versions.node + ' · ' + process.platform + '-' + process.arch
const hash = createHash('sha256').update(file('package-lock.json')).update(file('replay.mjs')).digest('hex')
const out = resolve(values.out)
const lock = JSON.parse(file('package-lock.json')).packages
for (const name of ['stylelint', base, next, 'flat-cache']) {
  const p = pkg(join(modules, name))
  assert.equal(p.name, name === next ? base : name)
  assert.equal(p.version, lock['node_modules/' + name].version)
}
assert.equal(pkg(join(modules, 'stylelint')).dependencies[base], '^11.1.3')
assert.equal(pkg(join(modules, base)).version, '11.1.3')
assert.equal(pkg(join(modules, next)).version, '11.1.7')
assert.equal(pkg(join(modules, 'stylelint')).version, '17.12.0')
assert.equal(pkg(join(modules, 'flat-cache')).version, '6.1.25')
mkdirSync(dirname(out), { recursive: true })
mkdirSync(out)
const builds = mkdtempSync(join(here, '.build-'))
const entries = {}
const config = 'stylelint.config.json'
const files = ['a.css', 'b.css']
const settings = '{"rules":{"block-no-empty":true}}\n'
const a = 'a { color: red; }\n'
const good = 'b { color: blue; }\n'
const invalid = 'b {}\n'
const cache = '.cache-state'

function prepare(id) {
  const dest = join(builds, id)
  cpSync(join(modules, 'stylelint'), join(dest, 'stylelint'), { recursive: true })
  const location = join(dest, 'node_modules', base)
  cpSync(join(modules, id), location, { recursive: true })
  const entry = join(dest, 'stylelint/bin/stylelint.mjs')
  const resolved = createRequire(entry).resolve(base)
  assert.ok(!relative(location, resolved).startsWith('..'))
  assert.equal(createRequire(resolved).resolve('flat-cache'), createRequire(import.meta.url).resolve('flat-cache'))
  entries[id] = entry
}

function write(dir, name, data, time = 1700000000) {
  const path = join(dir, name)
  writeFileSync(path, data)
  utimesSync(path, time, time)
  assert.ok(Math.abs(statSync(path).mtimeMs - time * 1000) < 2)
}
function fixture(root, name, edited = false) {
  const dir = join(root, name)
  mkdirSync(dir)
  write(dir, config, settings)
  write(dir, files[0], a)
  write(dir, files[1], edited ? invalid : good, edited ? 1700000100 : 1700000000)
  return dir
}
function invoke(dir, id, strategy, stage) {
  const warm = stage === 'warm'
  const subset = stage === 'subset'
  const paths = subset ? [files[0]] : files
  const cached = existsSync(join(dir, cache))
  assert.equal(cached, !['clean', 'rebuild', 'warm'].includes(stage))
  const result = spawnSync(process.execPath, [entries[id], '--cache', '--cache-location', cache,
    '--cache-strategy', strategy, '--formatter', 'json', '--config', config, ...paths], {
    cwd: dir, windowsHide: true, encoding: 'utf8', timeout: 240000, maxBuffer: 262144,
    env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, NO_COLOR: '1', HOME: dir, USERPROFILE: dir,
      TMPDIR: dir, TEMP: dir, TMP: dir, TZ: 'UTC', NODE_DISABLE_COMPILE_CACHE: '1' }
  })
  if (result.error) throw result.error
  assert.ok([0, 2].includes(result.status), 'Unexpected Stylelint failure')
  const rows = JSON.parse(result.stderr)
  assert.deepEqual(rows.map(r => basename(r.source)).sort(), paths)
  let diagnostics = 0
  for (const row of rows) {
    assert.deepEqual(row.parseErrors, [])
    assert.deepEqual(row.invalidOptionWarnings, [])
    for (const warning of row.warnings) {
      assert.equal(basename(row.source), 'b.css')
      assert.equal(warning.rule, 'block-no-empty')
      assert.equal(warning.line, 1)
      assert.equal(warning.severity, 'error')
      diagnostics++
    }
  }
  assert.ok(diagnostics <= 1)
  assert.equal(result.status, diagnostics * 2)
  assert.equal(read(join(dir, files[0])), a)
  assert.equal(read(join(dir, files[1])), warm ? good : invalid)
  assert.equal(read(join(dir, config)), settings)
  if (warm || subset) {
    assert.equal(diagnostics, 0)
    assert.ok(statSync(join(dir, cache)).size > 1)
  }
  return { cliExit: result.status, hadCache: cached, diagnostics }
}
function sequence(dir, id, strategy, subset) {
  invoke(dir, id, strategy, 'warm')
  write(dir, files[1], invalid, 1700000100)
  if (subset) invoke(dir, id, strategy, 'subset')
  return invoke(dir, id, strategy, 'final')
}
async function trial(root, strategy, round) {
  const control = sequence(fixture(root, 'ordinary'), base, strategy, false)
  assert.equal(control.diagnostics, 1, 'Old dependency must catch the ordinary edit')
  const same = fixture(root, 'affected')
  const before = sequence(same, base, strategy, true)
  assert.equal(before.diagnostics, 0, 'The expected subset failure was not reproduced')
  const clean = invoke(fixture(root, 'fresh', true), next, strategy, 'clean')
  const upgrade = invoke(same, next, strategy, 'upgrade')
  // Keep the project path and all inputs identical. Remove only this trial's result cache.
  rmSync(join(same, cache))
  const rebuild = invoke(same, next, strategy, 'rebuild')
  const repeat = sequence(fixture(root, 'new-sequence'), next, strategy, true)
  for (const [lane, metrics] of Object.entries({ before, clean, upgrade, rebuild, repeat })) {
    const target = { name: 'block-no-empty on b.css line 1', ...(metrics.diagnostics === 1
      ? { status: 'pass' } : { status: 'fail', signature: 'changed-stylesheet-skipped' }) }
    const tests = [target, { name: 'stylesheets and config unchanged', status: 'pass' }]
    await saveReceipt(join(out, 'stylelint-' + strategy), {
      lane, version: label(lane === 'before' ? base : next), round,
      ...(['upgrade', 'rebuild'].includes(lane) ? { from: label(base) } : {}),
      report: { source: 'cacheable#1648 · stylelint · ' + strategy + ' · ' + hash, runtime, tests,
        metrics: { ...metrics, ordinaryEditExit: control.cliExit } }
    })
  }
  console.log(strategy, round, 'ordinary / before / clean / upgrade / rebuild / repeat',
    [control, before, clean, upgrade, rebuild, repeat].map(m => m.cliExit).join(','))
}
try {
  prepare(base)
  prepare(next)
  for (let round = 1; round <= Number(values.rounds); round++) {
    const strategies = ['metadata', 'content']
    for (const strategy of round % 2 ? strategies : strategies.reverse()) {
      const temp = mkdtempSync(join(tmpdir(), 'memory-stylelint-'))
      try { await trial(temp, strategy, round) }
      finally { rmSync(temp, { recursive: true, force: true, maxRetries: 3 }) }
    }
  }
} finally { rmSync(builds, { recursive: true, force: true, maxRetries: 3 }) }
