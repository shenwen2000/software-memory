// Trusted, locally prepared binaries only. Each operation is a separate process.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { binary, hash, here, versions } from './pins.mjs'
import { saveReceipt } from '../../../src/evidence.mjs'

const { values } = parseArgs({ options: { store: { type: 'string' }, out: { type: 'string' },
  rounds: { type: 'string', default: '3' }, 'empty-language': { type: 'boolean' },
  'through-v070': { type: 'boolean' } } })
if (!values.store || !values.out || !/^(?:[1-9]|10)$/.test(values.rounds)) {
  throw new Error('Expected --store <prepared store> --out <new directory> [--rounds 1..10] [--empty-language] [--through-v070]')
}
const store = resolve(values.store)
const out = resolve(values.out)
const rounds = Number(values.rounds)
const probe = values['empty-language']
const through = values['through-v070']
const build = JSON.parse(readFileSync(join(store, 'built.json'), 'utf8'))
const read = file => readFileSync(join(here, file))
assert.equal(build.driver, hash(read('driver.go.txt')))
for (const key of Object.keys(versions)) {
  assert.equal(hash(readFileSync(join(store, binary(key)))), build.bins[key])
  assert.equal(hash(readFileSync(join(store, key, 'config.go'))), versions[key][2])
}
const fields = ['language', 'mode', 'autonomy', 'knowledge base expiry']
const wanted = [probe ? '' : 'pt', 'concise', 'balanced', '21d']
const runtime = build.go.replace(/^go version go/, 'Go ') + ' · yaml.v3 3.0.1'
const suite = hash(Buffer.concat(['pins.mjs', 'driver.go.txt', 'go.mod', 'go.sum', 'replay.mjs'].map(read)))
const write = probe ? 'write-empty-language' : 'write'
const file = dir => join(dir, 'config.yaml')
async function collect(name, round, from, to, results) {
  for (const [lane, report] of Object.entries(results)) {
    await saveReceipt(join(out, name), {
      lane, round, version: versions[lane === 'before' ? from : to][0],
      ...(['upgrade', 'rebuild'].includes(lane) ? { from: versions[from][0] } : {}), report
    })
  }
  const lost = results.upgrade.tests.filter(t => t.status === 'fail').map(t => t.name).join(', ')
  console.log(name, 'round', round, 'upgrade', lost ? 'FAILED ' + lost : 'pass')
}
function call(key, operation, dir) {
  const result = spawnSync(join(store, binary(key)), [operation, dir], { cwd: dir, encoding: 'utf8',
    env: { SystemRoot: process.env.SystemRoot, HOME: dir, USERPROFILE: dir, TEMP: dir, TMP: dir, TMPDIR: dir },
    timeout: 30000, windowsHide: true, maxBuffer: 16384 })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error('Upstream ' + operation + ' failed for ' + key)
  return result.stdout
}
function inspect(key, dir, source) {
  const original = readFileSync(file(dir))
  const actual = JSON.parse(call(key, 'read', dir))
  assert.ok(Array.isArray(actual) && actual.length === fields.length && actual.every(v => typeof v === 'string'))
  const tests = fields.map((name, i) => ({ name: name + ' retained',
    ...(actual[i] === wanted[i] ? { status: 'pass' } : { status: 'fail', signature: 'preference-changed' }) }))
  const unchanged = original.equals(readFileSync(file(dir)))
  tests.push({ name: 'reading leaves input intact', ...(unchanged ? { status: 'pass' } :
    { status: 'fail', signature: 'input-rewritten' }) })
  return { source, runtime, tests, metrics: { parsed: true, inputUnchanged: unchanged,
    settingsKept: tests.slice(0, fields.length).filter(t => t.status === 'pass').length } }
}

mkdirSync(dirname(out), { recursive: true })
mkdirSync(out)
const inputs = join(out, '.inputs')
mkdirSync(inputs)
for (const writer of through ? ['v050'] : ['v050', 'v060']) {
  const original = join(inputs, writer + '.yaml')
  const readers = ['v070', 'fix']
  for (let round = 1; round <= rounds; round++) {
    const base = mkdtempSync(join(tmpdir(), 'memory-mom-'))
    const temp = (name, seed) => {
      const dir = join(base, name)
      mkdirSync(dir)
      if (seed) {
        copyFileSync(seed, file(dir))
        assert.ok(readFileSync(seed).equals(readFileSync(file(dir))))
      }
      return dir
    }
    try {
      const before = temp('original')
      call(writer, write, before)
      const bytes = readFileSync(file(before))
      if (round === 1) writeFileSync(original, bytes, { flag: 'wx' })
      assert.ok(readFileSync(original).equals(bytes), 'The old writer emitted inconsistent files')
      const source = 'momhq/mom#58 · ' + hash(Buffer.concat([Buffer.from(suite), bytes]))
      const baseline = inspect(writer, before, source)
      assert.ok(baseline.tests.every(t => t.status === 'pass'), 'The old writer did not round-trip the choices')
      if (through) {
        // The v0.7.0 upgrade command persists the Load result with Save. The
        // patched reader must now consume those bytes, not the original input.
        const via = temp('via', original)
        call('v070', 'resave', via)
        const saved = join(inputs, 'v050-v070.yaml')
        if (round === 1) writeFileSync(saved, readFileSync(file(via)), { flag: 'wx' })
        assert.ok(readFileSync(saved).equals(readFileSync(file(via))))
        const id = 'momhq/mom#58 · via v0.7.0 · ' + hash(Buffer.concat([Buffer.from(source), readFileSync(saved)]))
        const clean = temp('new')
        call('fix', write, clean)
        const repeat = temp('repeat', original)
        call('fix', 'resave', repeat)
        await collect('v050-via-v070-to-fix', round, 'v070', 'fix', {
          before: inspect('v070', via, id),
          clean: inspect('fix', clean, id),
          upgrade: inspect('fix', temp('affected', saved), id),
          rebuild: inspect('fix', temp('backup', original), id),
          repeat: inspect('fix', repeat, id)
        })
        continue
      }
      for (const reader of round % 2 ? readers : [...readers].reverse()) {
        const name = writer + '-to-' + reader
        const clean = temp(name + '-clean')
        const upgrade = temp(name + '-upgrade', original)
        const repeat = temp(name + '-repeat')
        call(reader, write, clean)
        call(reader, write, repeat)
        call(reader, 'resave', repeat)
        const results = { before: baseline, clean: inspect(reader, clean, source),
          upgrade: inspect(reader, upgrade, source), repeat: inspect(reader, repeat, source) }
        await collect(name, round, writer, reader, results)
      }
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 3 })
    }
  }
}
console.log('Collection complete. Verify with history --expect ' + (through ? 'recovery' : 'preserved') + ' --require-repeat.')
