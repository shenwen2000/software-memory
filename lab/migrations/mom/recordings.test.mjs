import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { test } from 'node:test'
import { evaluate } from '../../../src/evaluate.mjs'
import { htmlReport } from '../../../src/html.mjs'
import { render } from '../../../src/render.mjs'
import { caseNames, loadCase } from '../../../src/evidence.mjs'
import { hash, here, versions } from './pins.mjs'

const suite = hash(Buffer.concat(['pins.mjs', 'driver.go.txt', 'go.mod', 'go.sum', 'replay.mjs']
  .map(f => readFileSync(join(here, f)))))
const expected = [
  ['v050-to-v070', 'v050', 'v070', 'regression'],
  ['v050-to-fix', 'v050', 'fix', 'preserved'],
  ['v060-to-v070', 'v060', 'v070', 'preserved'],
  ['v060-to-fix', 'v060', 'fix', 'preserved'],
  ['v050-via-v070-to-fix', 'v070', 'fix', 'still-broken']
]
const lost = ['autonomy retained', 'language retained', 'mode retained']

test('the same legacy files and the v0.7.0 rewrite agree on both hosts', async () => {
  const outputs = []
  for (const host of ['win32-x64', 'linux-x64']) {
    const dir = join(here, 'recordings', host)
    const direct = join(dir, 'direct')
    const after = join(dir, 'recovery')
    const read = (root, key) => readFileSync(join(root, '.inputs', key + '.yaml'))
    assert.deepEqual(await caseNames(direct), expected.slice(0, 4).map(r => r[0]).sort())
    assert.deepEqual(await caseNames(after), [expected[4][0]])
    assert.deepEqual(read(direct, 'v050'), read(after, 'v050'))
    assert.equal(hash(read(direct, 'v050')), '25fa16b0873525ba2b096f2513ab0aa5fbabe8631627b4489aa1099186d4904d')
    assert.equal(hash(read(direct, 'v060')), 'f098644305712cc8f7123d57011c9603cbdd3531753585da119b4abd163b1f39')
    assert.equal(hash(read(after, 'v050-v070')), '247aed5ed8f8c9ed2c85d5e7a266b52df52f5aa66bac0bcefa7e6b07a4e1f2ee')
    const rows = []
    for (const [name, from, to, outcome] of expected) {
      const via = from === 'v070'
      const files = await loadCase(join(via ? after : direct, name))
      const r = evaluate(files, { minRounds: 3, requireRepeat: true, expect: via ? 'recovery' : 'preserved' })
      const input = read(direct, via ? 'v050' : from)
      const id = 'momhq/mom#58 · ' + hash(Buffer.concat([Buffer.from(suite), input]))
      assert.equal(r.source, via ? 'momhq/mom#58 · via v0.7.0 · ' +
        hash(Buffer.concat([Buffer.from(id), read(after, 'v050-v070')])) : id)
      assert.equal(r.runtime, 'Go 1.26.12 ' + (host === 'win32-x64' ? 'windows' : 'linux') + '/amd64 · yaml.v3 3.0.1')
      assert.equal(r.from, versions[from][0])
      assert.equal(r.to, versions[to][0])
      assert.equal(r.rounds, 3)
      assert.equal(r.outcome, outcome)
      assert.equal(r.exitCode, outcome === 'preserved' ? 0 : 1)
      assert.equal(r.repeat, 'pass')
      assert.equal(r.checks.length, 5)
      assert.equal(files.length, via ? 15 : 12)
      assert.deepEqual(r.checks.filter(t => t.rebuildOnly).map(t => t.name), via ? lost : [])
      for (const { lane, report } of files) {
        const fail = via && lane === 'before' || outcome !== 'preserved' && lane === 'upgrade'
        assert.deepEqual(report.metrics, { parsed: true, inputUnchanged: true, settingsKept: fail ? 1 : 4 })
        assert.deepEqual(report.tests.filter(t => t.status === 'fail').map(t => t.name).sort(), fail ? lost : [])
        delete report.runtime
      }
      rows.push(files)
    }
    outputs.push(rows)
  }
  assert.deepEqual(outputs[0], outputs[1])
})

test('the migration tutorial includes failed outcomes without turning into a release check', () => {
  const run = (...args) => spawnSync(process.execPath,
    [join(here, '../../../memory.mjs'), 'demo', 'migration', ...args],
    { encoding: 'utf8', timeout: 60000, windowsHide: true })
  const r = run('--format', 'json')
  assert.equal(r.status, 0, r.stderr)
  const data = JSON.parse(r.stdout)
  assert.equal(data.example, 'migration')
  assert.deepEqual(data.cases.map(c => c.exitCode), [1, 0, 1, 0, 0])
  const report = run('--format=html')
  assert.equal(report.status, 0)
  assert.match(report.stdout, /旧文件 → v0.7.0 保存 → 修复版/)
  assert.doesNotMatch(report.stdout, /<script|undefined|<iframe/i)
  assert.equal(run('--min-rounds=4').status, 2)
  assert.match(render(data, 'summary'), /After v0.7.0 saved it, only 1\/4 survived/)
  const en = htmlReport({ ...data, lang: 'en' })
  assert.match(en, /1 of 4/)
  assert.match(en, /for="path-3" class="end fail"/)
  assert.match(en, /name="path" id="path-3"[^>]*checked/)
  data.cases[2].measurements.find(m => m.lane === 'upgrade').metrics.settingsKept = 4
  assert.doesNotMatch(htmlReport(data), /补丁只读回了/)
  assert.doesNotMatch(render(data, 'summary'), /only 1\/4 survived/)
})
