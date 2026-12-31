import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { caseNames, loadCase } from '../../../src/evidence.mjs'
import { evaluate } from '../../../src/evaluate.mjs'
import { digest, refs } from './sources.mjs'

const root = fileURLToPath(new URL('./recordings/', import.meta.url))
const suite = digest(Buffer.concat(['sources.mjs', 'replay.mjs'].map(f => readFileSync(new URL(f, import.meta.url)))))
const probes = {
  wmux: {
    issue: 'openwong2kim/wmux#981', runtime: 'node 24.14.0 · win32-x64',
    target: 'terminal colors retained', signature: 'palette-overrides-dropped', guard: 'base palette retained',
    metrics: lane => ({ colorsKept: lane === 'before' ? 0 : 3, loads: lane === 'repeat' ? 2 : 1 })
  },
  canasta: {
    issue: 'CanastaWiki/Canasta-CLI#938', runtime: 'Python 3.12.16 Windows',
    target: 'unrelated directory left alone', signature: 'unrelated-directory-selected', guard: 'declared wiki selected',
    metrics: lane => ({ selected: lane === 'before' ? 2 : 1 })
  }
}

test('the two isolated probes retain their input controls and their actual outcomes', async () => {
  assert.deepEqual(await caseNames(root), Object.keys(probes).sort())
  for (const [id, expected] of Object.entries(probes)) {
    const rows = await loadCase(join(root, id))
    const result = evaluate(rows, { minRounds: 3, requireRepeat: true })
    assert.equal(rows.length, 12)
    assert.deepEqual(result.lanes, ['before', 'clean', 'upgrade', 'repeat'])
    assert.equal(result.source, expected.issue + ' · ' + suite)
    assert.equal(result.runtime, expected.runtime)
    assert.deepEqual([result.from, result.to], refs[id])
    assert.equal(result.outcome, 'recovered')
    assert.equal(result.repeat, 'pass')
    assert.equal(result.exitCode, 0)
    for (const { lane, report } of rows) {
      assert.deepEqual(report.metrics, expected.metrics(lane))
      assert.deepEqual(report.tests, [
        { name: expected.target, ...(lane === 'before' ? { status: 'fail', signature: expected.signature } : { status: 'pass' }) },
        { name: expected.guard, status: 'pass' }
      ])
    }
  }
})
