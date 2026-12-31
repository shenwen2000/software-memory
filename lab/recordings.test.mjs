// Offline checks for the two saved environments. A passing test means the
// recordings agree, including the known failures. It is not a release gate.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { caseNames, loadCase, readReports } from '../src/evidence.mjs'
import { evaluate } from '../src/evaluate.mjs'
import { readExperiment } from './upstream/assess.mjs'

const root = fileURLToPath(new URL('./recordings/', import.meta.url))
const hosts = ['win32-x64', 'linux-x64']
const node = 'node 24.16.0 · '
const baseline = ['npm-11.3.0', 'npm-11.9.0', 'tsc-5.9.3']

test('the batch import tutorial is exactly the first recorded Linux control', async () => {
  const queries = await readReports(join(root, '../../fixtures/prettier-sequence'), '3.8.4', '3.8.5')
  const original = await loadCase(join(root, 'linux-x64/cache/prettier-version-control'))
  assert.deepEqual(queries, original.filter(r => r.round === 1))
  assert.equal(evaluate(queries, { requireRepeat: true }).outcome, 'recurred')
})

test('nine cache comparisons agree on both hosts, including independent repeat checks', async () => {
  const outputs = []
  for (const host of hosts) {
    const folder = join(root, host, 'cache')
    const rows = await readExperiment(folder, { minRounds: 3 })
    assert.equal(rows.length, 9)
    assert.deepEqual(rows.filter(r => !r.inPlace).map(r => r.id), ['prettier-source'])
    assert.deepEqual(rows.filter(r => !r.repeat).map(r => r.id), ['prettier-version-control'])
    assert.deepEqual(rows.find(r => r.id === 'prettier-release').probes, {
      parentNoIgnore: true, candidateCollision: false,
      candidateCollisionNoIgnore: false, candidateCollisionContent: true
    })
    const results = []
    for (const { runtime, ...row } of rows) {
      assert.equal(runtime, node + host)
      assert.equal(row.rounds, 3)
      assert.equal(row.exitCode, row.inPlace && row.repeat ? 0 : 1)
      assert.equal(row.fresh, true)
      assert.equal(row.rebuild, true)
      const receipts = await loadCase(join(folder, row.id))
      assert.equal(receipts.length, 15)
      const combined = evaluate(receipts, { minRounds: 3, requireRepeat: true })
      assert.equal(combined.recovery, row.recovery)
      assert.equal(combined.repeat, row.repeat ? 'pass' : 'recurred')
      assert.equal(combined.exitCode, row.exitCode)
      for (const r of receipts) {
        assert.equal(r.report.runtime, runtime)
        assert.equal(r.report.metrics.preserved, true)
        delete r.report.runtime
      }
      results.push({ row, receipts })
    }
    outputs.push(results)
  }
  assert.deepEqual(outputs[0], outputs[1])
})

test('both native Rollup consumers and the incremental build match the recorded outcomes', async () => {
  const outputs = []
  for (const host of hosts) {
    const windows = host === 'win32-x64'
    const producer = windows ? 'linux-x64' : 'win32-x64'
    const missing = windows ? 'missing-rollup-win32-x64-msvc' : 'missing-rollup-linux-x64-gnu'
    const folder = join(root, host, 'baseline')
    assert.deepEqual(await caseNames(folder), baseline)
    const results = []
    for (const id of baseline) {
      const receipts = await loadCase(join(folder, id))
      assert.equal(receipts.length, 12)
      const result = evaluate(receipts, { minRounds: 3 })
      assert.equal(result.rounds, 3)
      assert.equal(result.checks.length, 2)
      assert.equal(result.checks.filter(c => c.outcome === 'guard-ok').length, 1)
      assert.equal(result.outcome, id === 'npm-11.9.0' ? 'recovered' : 'still-broken')
      if (id === 'tsc-5.9.3') assert.ok(result.checks.some(c => c.rebuildOnly))
      for (const { lane, report } of receipts) {
        const npm = id.startsWith('npm-')
        assert.equal(report.runtime, node + (npm ? producer + ' flags → ' : '') + host)
        delete report.runtime
        if (!npm) continue
        const m = report.metrics
        const ok = lane === 'clean' || (lane !== 'before' && id === 'npm-11.9.0')
        assert.equal(m.installExit, 0)
        assert.equal(m.ciExit, 0)
        assert.equal(m.launchExit, ok ? 0 : 1)
        assert.equal(m.platformEntries, ok ? 19 : 1)
        assert.equal(m.hasHostPackage, ok)
        const launch = report.tests.find(t => t.name === 'rollup --version')
        assert.equal(launch.status, ok ? 'pass' : 'fail')
        if (!ok) {
          assert.equal(launch.signature, missing)
          launch.signature = 'missing-host-package'
        }
      }
      results.push(receipts)
    }
    outputs.push(results)
  }
  assert.deepEqual(outputs[0], outputs[1])
})
