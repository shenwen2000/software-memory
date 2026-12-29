import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadCase, receipt, sanitizeReport, saveReceipt } from '../src/evidence.mjs'
import { evaluate } from '../src/evaluate.mjs'
import { render } from '../src/render.mjs'
import { htmlReport } from '../src/html.mjs'

const broken = { name: 'open', status: 'fail', signature: 'entry-missing' }
const passed = { name: 'open', status: 'pass' }
const other = { ...broken, signature: 'permission-denied' }
const guard = { name: 'preserve', status: 'pass' }

function row(lane, check, round = 1) {
  return receipt({
    lane, round, version: lane === 'before' ? '1' : '2',
    ...(['upgrade', 'rebuild'].includes(lane) ? { from: '1' } : {}),
    report: { source: 'testing', runtime: 'linux-x64', tests: [check, guard] }
  })
}

function run({ before = broken, clean = passed, upgrade = passed, rebuild, round = 1 } = {}) {
  const list = [row('before', before, round), row('clean', clean, round), row('upgrade', upgrade, round)]
  if (rebuild) list.push(row('rebuild', rebuild, round))
  return list
}

for (const [description, opts, outcome, code] of [
  ['verified recovery', {}, 'recovered', 0],
  ['unchanged failure after upgrade', { upgrade: broken }, 'still-broken', 1],
  ['manual rebuild alone cannot rescue the verdict', { upgrade: broken, rebuild: passed }, 'still-broken', 1],
  ['manual path also checked', { rebuild: broken }, 'still-broken', 1],
  ['same failure on the candidate alone', { clean: broken }, 'not-fixed', 1],
  ['different error in control', { clean: other }, 'inconclusive', 2],
  ['different failure under upgrade', { upgrade: other }, 'inconclusive', 2],
  ['skips are not passes', { clean: { ...passed, status: 'skip' } }, 'inconclusive', 2],
  ['failed setup is not a reproduced issue', { before: { ...passed, status: 'error' } }, 'inconclusive', 2],
  ['no failing baseline', { before: passed }, 'inconclusive', 2]
]) {
  test(description, () => {
    const result = evaluate(run(opts))
    assert.equal(result.outcome, outcome)
    assert.equal(result.exitCode, code)
  })
}

test('reports a workaround explicitly', () => {
  const result = evaluate(run({ upgrade: broken, rebuild: passed }))
  assert.equal(result.checks.find(c => c.name === 'open').rebuildOnly, true)
})

test('data loss blocks release even if the bug is fixed', () => {
  const rows = run()
  rows[2].report.tests[1] = { ...guard, status: 'fail', signature: 'lost-data' }
  assert.equal(evaluate(rows).outcome, 'regression')
})

test('missing tests, changed suites and truncated runs never pass', () => {
  for (const change of [
    rows => { rows[2].report.tests.pop() },
    rows => { rows[0].report.source = 'another suite' },
    rows => { rows[1].report.runtime = 'an incompatible platform' },
    rows => { rows[2].from = 'unrelated' },
    rows => { rows[2].version = '3' },
    rows => { rows[1].report.tests = [] },
    rows => { rows.pop() },
    rows => { rows.push(rows[0]) },
    rows => { rows.forEach(r => { r.round = 2 }) }
  ]) {
    const rows = run()
    change(rows)
    assert.equal(evaluate(rows).exitCode, 2)
  }
})

test('round pairing and instability', () => {
  assert.equal(evaluate(run(), { minRounds: 2 }).exitCode, 2)
  assert.equal(evaluate([...run(), ...run({ round: 2 })], { minRounds: 2 }).exitCode, 0)
  assert.equal(evaluate([...run(), ...run({ round: 2, rebuild: passed })]).exitCode, 2)
  const result = evaluate([...run(), ...run({ round: 2, upgrade: broken })])
  assert.equal(result.outcome, 'inconclusive')
  assert.equal(result.checks[0].states.upgrade.status, 'mixed')
})

test('no rule, command, path or stack from input is kept', () => {
  const report = sanitizeReport({ ...run()[0].report, command: 'do-not-run',
    tests: [{ ...broken, stack: '/do-not-run', stdout: 'do-not-run' }] })
  assert.deepEqual(report.tests, [broken])
  assert.ok(!JSON.stringify(report).includes('do-not-run'))
  assert.throws(() => sanitizeReport({ ...report, tests: [passed, passed] }), /Duplicate/)
  assert.throws(() => sanitizeReport({ ...report, tests: [{ ...broken, signature: '' }] }), /signature/)
  assert.throws(() => sanitizeReport({ ...report, metrics: { x: '/path' } }), /Metrics/)
  assert.throws(() => sanitizeReport({ ...report, source: 'name\u001b[0m' }), /source/)
  assert.throws(() => receipt({ ...run()[0], lane: '../other' }), /Expected/)
})

test('Markdown escapes untrusted label text', () => {
  const rows = run()
  for (const r of rows) r.report.tests[0].name = 'a | <tag> @someone [go](url)'
  const text = render({ cases: [{ name: 'test', ...evaluate(rows) }] }, 'markdown')
  assert.ok(!text.includes('<tag>') && !text.includes('@someone') && !text.includes('[go]'))
  assert.ok(text.includes('&#124;'))
})

test('HTML treats test names and case names as text', () => {
  const rows = run()
  const payload = '</code><script>alert(0)</script>'
  for (const r of rows) r.report.tests[0].name = payload
  const markup = htmlReport({ cases: [{ name: payload, ...evaluate(rows) }] })
  assert.doesNotMatch(markup, /<script/i)
  assert.match(markup, /&lt;script&gt;/)
})

test('append-only receipts, exact filenames and no ambiguous directory contents', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'software-memory-files-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const rows = run()
  for (const r of rows) await saveReceipt(dir, r)
  assert.equal(evaluate(await loadCase(dir)).exitCode, 0)
  await assert.rejects(saveReceipt(dir, row('before', passed)), /exists/)
  const saved = await readFile(join(dir, 'before.1.json'), 'utf8')
  assert.equal(JSON.parse(saved).report.tests[0].status, 'fail')
  await writeFile(join(dir, 'before.2.json'), saved)
  await assert.rejects(loadCase(dir), /filename/)
  await writeFile(join(dir, 'accidental.json'), '{}')
  await assert.rejects(loadCase(dir), /Unexpected/)
})
