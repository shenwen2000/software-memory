import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { receipt } from '../src/evidence.mjs'
import { evaluate } from '../src/evaluate.mjs'
import { htmlReport } from '../src/html.mjs'
import { render } from '../src/render.mjs'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const run = (...args) => {
  const r = spawnSync(process.execPath, ['memory.mjs', ...args], { cwd, encoding: 'utf8', timeout: 60000, windowsHide: true })
  assert.ifError(r.error)
  return r
}

test('the short view exposes the two verdicts and never promotes an unresolved check', () => {
  const recheck = run('compare', 'fixtures/prettier-sequence', '--from=3.8.4', '--to=3.8.5', '--format=summary')
  assert.equal(recheck.status, 1, recheck.stderr)
  assert.match(recheck.stdout, /pass\s+pass\s+pass\s+FAIL\s+Original failure recurred/)
  const unknown = run('verify', 'examples/npm-11.9.0', '--require-repeat', '--format=summary')
  assert.equal(unknown.status, 2)
  assert.match(unknown.stdout, /Inconclusive/)
  const demo = run('demo')
  assert.equal(demo.status, 0)
  assert.ok(demo.stdout.split('\n').length <= 16)
  assert.match(demo.stdout, /Rebuild required/)
  assert.match(demo.stdout, /1 passed\s+·\s+2 failed/)
})

test('HTML is self-contained, includes the entire comparison for print, and supports both languages', () => {
  const p = run('demo', '--format=html', '--lang=en')
  assert.equal(p.status, 0, p.stderr)
  assert.match(p.stdout, /<html lang="en">/)
  assert.match(p.stdout, /Upgrade checks/)
  assert.match(p.stdout, /@media print/)
  assert.match(p.stdout, /name="path" id="path-1"[^>]*checked/)
  assert.equal((p.stdout.match(/<article /g) ?? []).length, 3)
  assert.equal((p.stdout.match(/class="matrix"/g) ?? []).length, 3)
  assert.equal((p.stdout.match(/id="path-\d+"/g) ?? []).length, 3)
  assert.doesNotMatch(p.stdout, /<script|https?:\/\/|<iframe|<link|<form|\s(?:onload|onerror)=|undefined/i)
  assert.equal(run('demo', '--lang=en').status, 2)
  assert.equal(run('demo', '--lang=unknown', '--format=html').status, 2)
})

test('UI and summary tolerate missing cases, prototype keys and markup in raw names', () => {
  const payload = '"><img src=x onerror=alert(1)>'
  const records = ['before', 'clean', 'upgrade'].map(lane => receipt({
    lane, version: lane === 'before' ? payload : 'v2', from: lane === 'upgrade' ? payload : undefined,
    report: { source: payload, runtime: payload, tests: [{ name: 'constructor', status: 'pass' },
      { name: payload, status: 'pass' }], metrics: { valueOf: true } }
  }))
  const report = { cases: [{ name: payload, ...evaluate(records, { expect: 'preserved' }) },
    { name: 'missing', exitCode: 2, outcome: 'inconclusive', checks: [], reasons: [payload] }] }
  const doc = htmlReport(report)
  assert.doesNotMatch(doc, /<img|function Object|undefined/)
  assert.match(doc, /&lt;img/)
  assert.match(doc, /constructor/)
  assert.match(render(report, 'summary'), /1 inconclusive/)
})
