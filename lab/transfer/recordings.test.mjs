import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { caseNames, loadCase } from '../../src/evidence.mjs'
import { evaluate } from '../../src/evaluate.mjs'

const dir = fileURLToPath(new URL('./', import.meta.url))
const file = name => readFileSync(join(dir, name))
const hash = createHash('sha256').update(file('package-lock.json')).update(file('replay.mjs')).digest('hex')
const strategies = ['content', 'metadata']

test('one dependency change prevents recurrence but leaves an already stale Stylelint cache', async () => {
  const trials = []
  for (const platform of ['win32-x64', 'linux-x64']) {
    const root = join(dir, 'recordings', platform)
    assert.deepEqual(await caseNames(root), strategies.map(s => 'stylelint-' + s))
    const snapshot = []
    for (const strategy of strategies) {
      const data = await loadCase(join(root, 'stylelint-' + strategy))
      assert.equal(data.length, 15)
      const result = evaluate(data, { minRounds: 3, requireRepeat: true })
      assert.equal(result.runtime, 'node 24.16.0 · ' + platform)
      assert.equal(result.source, 'cacheable#1648 · stylelint · ' + strategy + ' · ' + hash)
      assert.equal(result.from, 'stylelint 17.12.0 / file-entry-cache 11.1.3')
      assert.equal(result.to, 'stylelint 17.12.0 / file-entry-cache 11.1.7')
      assert.equal(result.recovery, 'still-broken')
      assert.equal(result.repeat, 'pass')
      assert.equal(result.exitCode, 1)
      assert.equal(result.checks[0].rebuildOnly, true)
      assert.equal(result.checks[1].outcome, 'guard-ok')
      for (const { lane, report } of data) {
        const lost = lane === 'before' || lane === 'upgrade'
        assert.deepEqual(report.metrics, { cliExit: lost ? 0 : 2, hadCache: !['clean', 'rebuild'].includes(lane),
          diagnostics: lost ? 0 : 1, ordinaryEditExit: 2 })
        assert.deepEqual(report.tests, [
          { name: 'block-no-empty on b.css line 1', ...(lost ? { status: 'fail', signature: 'changed-stylesheet-skipped' } : { status: 'pass' }) },
          { name: 'stylesheets and config unchanged', status: 'pass' }
        ])
        delete report.runtime
      }
      snapshot.push(data)
    }
    trials.push(snapshot)
  }
  assert.deepEqual(trials[0], trials[1])
})
