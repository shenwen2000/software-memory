import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { receipt, saveReceipt, loadCase } from '../src/evidence.mjs'
import { assess, readExperiment } from '../lab/upstream/assess.mjs'
import { projects, casesFor, identityFor } from '../lab/upstream/projects.mjs'
import { decodeLint, expectations } from '../lab/upstream/contract.mjs'

test('ESLint requires the target error and exit 1, not just a nonzero exit', () => {
  const file = { filePath: '/work/case.js', fatalErrorCount: 0, errorCount: 0, messages: [] }
  const decode = exit => decodeLint('eslint', exit, JSON.stringify([file]), '').detected
  assert.equal(decode(0), false)
  assert.throws(() => decode(1))
  file.errorCount = 1
  file.messages.push({ ruleId: null, severity: 1 }, { ruleId: 'no-console', severity: 2, line: 2 })
  assert.equal(decode(1), true)
  assert.throws(() => decode(2))
  file.messages[1].line = 3
  assert.throws(() => decode(1))
  file.fatalErrorCount = 1
  assert.throws(() => decode(1))
})

test('Stylelint requires the expected custom property diagnostic on stderr', () => {
  const file = { source: '/work/app.css', warnings: [], errored: false, parseErrors: [] }
  const decode = exit => decodeLint('stylelint', exit, '', JSON.stringify([file])).detected
  assert.equal(decode(0), false)
  file.warnings = [{ rule: 'no-unknown-custom-properties', severity: 'error', text: 'Unknown --brand' }]
  file.errored = true
  assert.equal(decode(2), true)
  assert.throws(() => decode(1))
  file.warnings[0].text = 'Unknown --other'
  assert.throws(() => decode(2))
  file.warnings[0].text = 'Unknown --brand'
  file.parseErrors.push({})
  assert.throws(() => decode(2))
  assert.throws(() => decodeLint('stylelint', 0, '[]', ''))
})

function sample(name = 'eslint', count = 1) {
  const plan = casesFor(projects.find(p => p.name === name))[0]
  const { pair, id } = plan
  const source = identityFor(plan)
  const runtime = 'node test · example-x64'
  const [goal, signature] = expectations[name]
  const metrics = (targetMet, hadCache) => ({
    cliExit: targetMet && name === 'eslint' ? 1 : 0, hadCache, targetMet, preserved: true
  })
  const records = []
  const controls = []
  for (let round = 1; round <= count; round++) {
    for (const lane of ['before', 'clean', 'upgrade', 'rebuild']) {
      const before = lane === 'before'
      records.push(receipt({
        lane, round, version: before ? pair[0] : pair[1],
        ...(['upgrade', 'rebuild'].includes(lane) ? { from: pair[0] } : {}),
        report: { source, runtime, metrics: metrics(!before, before || lane === 'upgrade'), tests: [
          { name: goal, ...(before ? { status: 'fail', signature } : { status: 'pass' }) },
          { name: 'other project inputs preserved', status: 'pass' }
        ] }
      }))
    }
    const checks = { parentCold: metrics(true, false), candidateWarm: metrics(true, true) }
    if (name === 'prettier' && round === 1) {
      checks.parentNoIgnore = metrics(true, true)
      checks.candidateCollision = metrics(false, true)
      checks.candidateCollisionNoIgnore = metrics(false, true)
      checks.candidateCollisionContent = metrics(true, true)
    }
    controls.push({ id, round, source, runtime, versions: pair, controls: checks })
  }
  return { plan, records, controls }
}

test('a passing upgrade cannot mask a recurrence on the candidate', () => {
  const { plan, records, controls } = sample('prettier')
  const normal = assess(plan, records, controls)
  assert.equal(normal.exitCode, 0)
  assert.equal(normal.probes.candidateCollision, false)
  controls[0].controls.candidateWarm.targetMet = false
  const result = assess(plan, records, controls)
  assert.equal(result.inPlace, true)
  assert.equal(result.recovery, 'recovered')
  assert.equal(result.repeat, false)
  assert.equal(result.exitCode, 1)
})

test('a successful repeat cannot erase a failed in-place retry', () => {
  const { plan, records, controls } = sample('prettier')
  const upgrade = records.find(r => r.lane === 'upgrade').report
  upgrade.metrics.targetMet = false
  upgrade.tests[0] = records[0].report.tests[0]
  const result = assess(plan, records, controls)
  assert.equal(result.repeat, true)
  assert.equal(result.recovery, 'still-broken')
  assert.equal(result.rebuild, true)
  assert.equal(result.exitCode, 1)
})

test('partial, mixed or self-contradictory observations are inconclusive', () => {
  const { plan, records, controls } = sample('eslint', 2)
  assert.equal(assess(plan, records, controls, 2).exitCode, 0)
  assert.throws(() => assess(plan, records, controls, 3))
  assert.throws(() => assess(plan, records.slice(0, -1), controls))
  assert.throws(() => assess(plan, records, controls.slice(1)))
  for (const edit of [
    x => { x.runtime = 'other' }, x => { x.source = 'other' }, x => { x.versions = ['x', 'y'] },
    x => { x.round = 2 }, x => { x.controls.candidateWarm.hadCache = false },
    x => { x.controls.candidateWarm.cliExit = 0 }, x => { x.controls.parentCold.targetMet = false },
    x => { x.controls.candidateWarm.preserved = false }, x => { delete x.controls.candidateWarm }
  ]) {
    const invalid = structuredClone(controls)
    edit(invalid[0])
    assert.throws(() => assess(plan, records, invalid))
  }
  records[1].report.metrics.targetMet = false
  records[1].report.metrics.cliExit = 0
  assert.throws(() => assess(plan, records, controls))
})

test('offline reporting requires the exact requested set and all controls', async t => {
  const { plan, records, controls } = sample()
  const dir = await mkdtemp(join(tmpdir(), 'memory-pilot-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const opts = { only: 'eslint', mode: 'source' }
  const folder = join(dir, '.controls')
  await mkdir(folder)
  for (const rec of records) await saveReceipt(join(dir, plan.id), rec)
  await assert.rejects(readExperiment(dir, opts), /Missing/)
  await writeFile(join(folder, plan.id + '.1.json'), JSON.stringify(controls[0]))
  const rows = await readExperiment(dir, opts)
  assert.equal(rows[0].exitCode, 0)
  await assert.rejects(readExperiment(dir), /exact case set/)
  await writeFile(join(folder, 'unexpected.json'), '{}')
  await assert.rejects(readExperiment(dir, opts), /Unexpected control files/)
  await assert.rejects(readExperiment(dir, { ...opts, saveRepeat: true }), /Unexpected control files/)
  assert.equal((await loadCase(join(dir, plan.id))).length, 4)
})

test('saving the existing repeat is idempotent and conflicts are never replaced', async t => {
  const { plan, records, controls } = sample('prettier')
  const dir = await mkdtemp(join(tmpdir(), 'memory replay '))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, plan.id)
  const folder = join(dir, '.controls')
  await mkdir(folder)
  for (const item of records) await saveReceipt(path, item)
  controls[0].controls.candidateWarm.targetMet = false
  await writeFile(join(folder, plan.id + '.1.json'), JSON.stringify(controls[0]))
  const opts = { only: 'prettier', mode: 'source', saveRepeat: true }
  assert.equal((await readExperiment(dir, opts))[0].exitCode, 1)
  assert.equal((await readExperiment(dir, opts))[0].exitCode, 1)
  const saved = (await loadCase(path)).find(r => r.lane === 'repeat')
  assert.equal(saved.report.tests[0].status, 'fail')
  saved.report.tests[0] = { name: saved.report.tests[0].name, status: 'pass' }
  await writeFile(join(path, 'repeat.1.json'), JSON.stringify(saved))
  await assert.rejects(readExperiment(dir, opts), /Repeat differs/)
  assert.deepEqual((await loadCase(path)).find(r => r.lane === 'repeat'), saved)
})
