import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { evaluate } from '../src/evaluate.mjs'
import { loadCase } from '../src/evidence.mjs'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const node = (args, options = {}) => {
  const result = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', timeout: 60000, windowsHide: true, ...options })
  assert.ifError(result.error)
  return result
}
const cli = (...args) => node(['memory.mjs', ...args])
function report(state) {
  // The child is a separate test invocation, not a worker of this test runner.
  const env = { ...process.env, SAMPLE_STATE: state }
  delete env.NODE_TEST_CONTEXT
  return node(['--test', '--test-reporter=./capture.mjs', './fixtures/native-check.mjs'], { env })
}

test('recorded lab evidence agrees across all three rounds', async () => {
  const result = cli('demo', '--format=json', '--min-rounds', '3')
  assert.equal(result.status, 0, result.stderr)
  const { cases } = JSON.parse(result.stdout)
  assert.deepEqual(cases.map(c => [c.name, c.rounds, c.exitCode]), [
    ['npm-11.3.0', 3, 1], ['npm-11.9.0', 3, 0], ['tsc-5.9.3', 3, 1]
  ])
  for (const c of cases.slice(0, 2)) {
    assert.equal(c.measurements.length, 12)
    for (const { lane, metrics } of c.measurements) {
      const ok = lane === 'clean' || (lane !== 'before' && c.to === '11.9.0')
      assert.equal(metrics.ciExit, 0)
      assert.equal(metrics.platformEntries, ok ? 19 : 1)
      assert.equal(metrics.hasHostPackage, ok)
      assert.equal(metrics.launchExit, ok ? 0 : 1)
    }
  }
  assert.ok(cases[2].checks.some(c => c.rebuildOnly))
  assert.equal(evaluate(await loadCase(join(cwd, 'examples/npm-11.3.0'))).outcome, 'still-broken')
})

test('verification exit codes and markdown output', () => {
  assert.equal(cli('verify', 'examples/npm-11.9.0').status, 0)
  assert.equal(cli('verify', 'examples/npm-11.3.0').status, 1)
  const result = cli('history', 'examples', '--format', 'markdown')
  assert.equal(result.status, 1)
  assert.match(result.stdout, /Only rebuilding worked/)
  assert.match(result.stdout, /npm-11.9.0 · Recovered/)
  assert.equal(cli('verify', 'examples/npm-11.9.0', '--min-rounds', '4').status, 2)
  assert.equal(cli('verify', 'examples/missing').status, 2)
  assert.equal(cli('verify', 'examples/npm-11.9.0', '--unknown').status, 2)
})

test('native test runner → capture → verify, including a path with spaces', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'memory native cli '))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const broken = report('broken')
  const repaired = report('healthy')
  assert.equal(broken.status, 1, broken.stderr)
  assert.equal(repaired.status, 0, repaired.stderr)
  assert.equal(JSON.parse(broken.stdout).tests[0].status, 'fail')
  assert.doesNotMatch(broken.stdout, /private-assertion|no-entry|\.mjs|stack/)
  const path = join(dir, 'observations')
  const raw = join(dir, 'from-reporter.json')
  await writeFile(raw, repaired.stdout)
  const baseline = ['memory.mjs', 'capture', path, 'before', '--version', 'v0', '--input', '-']
  assert.equal(node(baseline, { input: broken.stdout }).status, 0)
  assert.equal(node(baseline, { input: broken.stdout }).status, 2)
  assert.equal(cli('capture', path, 'clean', '--version', 'v1', '--input', raw).status, 0)
  assert.equal(cli('verify', path).status, 2)
  assert.equal(cli('capture', path, 'upgrade', '--version', 'v1', '--from', 'v0', '--input', raw).status, 0)
  const result = cli('verify', path, '--format', 'json')
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).cases[0].outcome, 'recovered')
  assert.doesNotMatch(await readFile(join(path, 'before.1.json'), 'utf8'), /private-assertion|no-entry/)
})

test('different failures, skips and process errors do not match the original assertion', () => {
  const first = JSON.parse(report('broken').stdout)
  const second = JSON.parse(report('other').stdout)
  assert.equal(first.source, second.source)
  assert.notEqual(first.tests[0].signature, second.tests[0].signature)
  assert.equal(JSON.parse(report('skip').stdout).tests[0].status, 'skip')
  const crashed = report('crash')
  assert.equal(JSON.parse(crashed.stdout).tests[0].status, 'error')
  assert.doesNotMatch(crashed.stdout, /private-path/)
})

test('HTML export is offline, preserves exit codes and refuses to overwrite a file', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'memory export '))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const target = join(dir, 'report.html')
  const args = ['verify', 'examples/npm-11.3.0', '--format=html', '--out', target]
  assert.equal(cli(...args).status, 1)
  const text = await readFile(target, 'utf8')
  assert.match(text, /未恢复/)
  assert.match(text, /<details>/)
  assert.match(text, /default-src 'none'/)
  assert.doesNotMatch(text, /<script|https?:\/\//i)
  assert.equal(cli(...args).status, 2)
  assert.equal(await readFile(target, 'utf8'), text)
})

test('no success on invalid or empty input', () => {
  const result = node(['memory.mjs', 'capture', 'unused', 'before', '--version', 'old', '--input', '-'], {
    input: '{not-json'
  })
  assert.equal(result.status, 2)
  assert.doesNotMatch(result.stderr, /not-json/)
  assert.equal(cli('history', 'missing-directory-for-testing').status, 2)
})
