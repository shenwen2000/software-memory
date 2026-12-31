import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { receipt } from '../src/evidence.mjs'
import { evaluate } from '../src/evaluate.mjs'
import { render } from '../src/render.mjs'
import { htmlReport } from '../src/html.mjs'

const open = { name: 'opens', status: 'pass' }
const broken = { ...open, status: 'fail', signature: 'missing' }
const guard = { name: 'preferences preserved', status: 'pass' }
const source = 'check-v1'
const runtime = 'test runtime'
function row(lane, t, round = 1) {
  const version = lane === 'before' ? 'old' : 'new'
  const from = lane === 'upgrade' ? 'old' : undefined
  return receipt({ lane, round, version, from, report: { source, runtime, tests: [t, guard] } })
}
const core = (round = 1) => [row('before', broken, round), row('clean', open, round), row('upgrade', open, round)]
const strict = { requireRepeat: true }

test('old recovery and candidate recurrence are independent, with or without a rebuild', () => {
  const original = evaluate(core())
  assert.equal(original.repeat, 'not-tested')
  assert.equal(original.exitCode, 0)
  const issue = evaluate([...core(), row('repeat', broken)])
  assert.equal(issue.recovery, 'recovered')
  assert.equal(issue.repeat, 'recurred')
  assert.equal(issue.outcome, 'recurred')
  assert.equal(issue.exitCode, 1)
  assert.deepEqual(issue.lanes, ['before', 'clean', 'upgrade', 'repeat'])
  const reverse = evaluate([...core().slice(0, 2), row('upgrade', broken), row('repeat', open)])
  assert.equal(reverse.recovery, 'still-broken')
  assert.equal(reverse.repeat, 'pass')
  assert.equal(reverse.exitCode, 1)
  const guardLost = row('repeat', open)
  guardLost.report.tests[1] = { ...guard, status: 'fail', signature: 'wrong-default' }
  assert.equal(evaluate([...core(), guardLost]).outcome, 'regression')
  assert.equal(evaluate([...core(), row('repeat', open)], strict).exitCode, 0)
})

test('repeat requires matched conditions, stable tests and exact pairing', () => {
  const fresh = () => [...core(), row('repeat', open), ...core(2), row('repeat', open, 2)]
  const opts = { minRounds: 2, ...strict }
  assert.equal(evaluate(fresh(), opts).exitCode, 0)
  for (const modify of [
    rows => rows.pop(),
    rows => { rows[3].round = 2 },
    rows => { rows[3].round = 3 },
    rows => { rows[3].version = 'old' },
    rows => { rows[3].report.runtime = 'other' },
    rows => { rows[3].report.source = 'other' },
    rows => { rows[3].report.tests.pop() },
    rows => { rows[3].report.tests.push({ ...open, name: 'new check' }) },
    rows => { rows[3].report.tests[0] = broken },
    rows => { for (const i of [3, 7]) rows[i].report.tests[0] = { ...broken, signature: 'different' } },
    rows => { for (const i of [3, 7]) rows[i].report.tests[0] = { ...open, status: 'skip' } }
  ]) {
    const rows = fresh()
    modify(rows)
    const result = evaluate(rows, opts)
    assert.equal(result.recovery, 'recovered')
    assert.equal(result.repeat, 'inconclusive')
    assert.equal(result.exitCode, 2)
  }
  assert.throws(() => receipt({ ...row('repeat', open), from: 'old' }), /Only upgrade/)
  assert.equal(evaluate(core(), strict).exitCode, 2)
  assert.equal(evaluate([...core().slice(0, 2), row('upgrade', broken)], strict).exitCode, 1)
})

test('preservation is opt-in and cannot make missing or failing observations pass', () => {
  const tests = [row('before', open), ...core().slice(1)]
  const opts = { expect: 'preserved' }
  assert.equal(evaluate(tests).exitCode, 2)
  assert.equal(evaluate(tests, opts).outcome, 'preserved')
  assert.equal(evaluate(tests, opts).exitCode, 0)
  assert.equal(evaluate(tests, { ...opts, ...strict }).exitCode, 2)
  assert.equal(evaluate(core(), opts).exitCode, 2)
  assert.equal(evaluate(tests.slice(0, -1), opts).exitCode, 2)
  assert.equal(evaluate([...tests, row('repeat', broken)], opts).outcome, 'regression')
  assert.equal(evaluate([...tests.slice(0, -1), row('upgrade', broken)], opts).exitCode, 1)
  assert.throws(() => evaluate(tests, { expect: 'whatever' }), /Expected/)
})

test('a pre-existing failure cannot establish loss, even when it repeats', () => {
  const opts = { expect: 'preserved', ...strict }
  const rows = [row('before', broken), row('clean', open), row('upgrade', broken), row('repeat', broken)]
  const result = evaluate(rows, opts)
  assert.equal(result.exitCode, 2)
  assert.equal(result.recovery, 'inconclusive')
  assert.equal(result.repeat, 'inconclusive')
  assert.match(result.reasons.join(' '), /passing baseline/)
  rows[2].report.tests[1] = { ...guard, status: 'fail', signature: 'lost' }
  assert.equal(evaluate(rows, opts).outcome, 'regression')
  const regression = evaluate([row('before', open), row('clean', open), row('upgrade', broken)])
  assert.equal(regression.outcome, 'regression')
  assert.deepEqual(regression.reasons, [])
})

test('all presentation formats distinguish recurrence from successful recovery', () => {
  const cases = [{ name: 'demo', ...evaluate([...core(), row('repeat', broken)]) }]
  for (const format of ['text', 'markdown']) {
    const text = render({ cases }, format)
    assert.match(text, /Original failure recurred/)
    assert.match(text, /Recovery · Recovered/)
    assert.match(text, /Repeat/)
  }
  const html = htmlReport({ cases })
  assert.match(html, /恢复检查 · <b>已恢复/)
  assert.match(html, /新版重走 · <b>再次复发/)
  assert.doesNotMatch(html, /<script/i)
})

test('an explicitly required assertion cannot disappear from every lane behind a passing guard', () => {
  const rows = [row('before', open), row('clean', open), row('upgrade', open), row('repeat', open)]
  const opts = { expect: 'preserved', requireRepeat: true, requireChecks: [open.name, guard.name] }
  assert.equal(evaluate(rows, opts).exitCode, 0)
  for (const r of rows) r.report.tests.shift()
  assert.equal(evaluate(rows, { expect: 'preserved' }).exitCode, 0)
  const missing = evaluate(rows, opts)
  assert.equal(missing.exitCode, 2)
  assert.deepEqual(missing.requiredChecks, [open.name, guard.name])
  assert.match(missing.reasons.join(' '), /Required check absent.*opens/)
  assert.throws(() => evaluate(rows, { requireChecks: [' '] }), /test name/)
  rows[2].report.tests[0] = { ...guard, status: 'fail', signature: 'lost' }
  assert.equal(evaluate(rows, opts).exitCode, 1)
})

test('capture repeat and use the strict check through verify and history', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'memory repeat '))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = fileURLToPath(new URL('../memory.mjs', import.meta.url))
  const cli = (args, report) => {
    const result = spawnSync(process.execPath, [file, ...args], {
      input: JSON.stringify(report), encoding: 'utf8', windowsHide: true, timeout: 60000
    })
    assert.ifError(result.error)
    return result
  }
  const path = join(dir, 'saved')
  for (const item of core()) {
    const args = ['capture', path, item.lane, '--version', item.version, '--input', '-']
    if (item.from) args.push('--from', item.from)
    assert.equal(cli(args, item.report).status, 0)
  }
  const check = ['verify', path, '--require-repeat', '--format=json']
  assert.equal(cli(check).status, 2)
  assert.equal(cli(['verify', path, '--expect=other']).status, 2)
  assert.equal(cli(['capture', path, 'repeat', '--version', 'new', '--input', '-'], row('repeat', broken).report).status, 0)
  const result = cli(check)
  assert.equal(result.status, 1)
  assert.equal(JSON.parse(result.stdout).cases[0].repeat, 'recurred')
  assert.equal(cli(['history', dir]).status, 1)
})
