import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readReports, saveCase } from '../src/evidence.mjs'
import { evaluate } from '../src/evaluate.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const raw = (status = 'pass') => ({
  source: 'round-trip-test', runtime: 'test',
  tests: [{ name: 'preserves name', status, ...(status === 'fail' ? { signature: 'label-missing' } : {}) }]
})

const cli = (...args) => {
  const p = spawnSync(process.execPath, ['memory.mjs', ...args], {
    cwd: root, encoding: 'utf8', timeout: 60000, windowsHide: true
  })
  assert.ifError(p.error)
  return p
}
async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'memory batch '))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const folder = join(dir, 'own reports')
  await mkdir(folder)
  const put = (name, data) => writeFile(join(folder, name + '.json'), JSON.stringify(data), { flag: 'wx' })
  return { dir, folder, put, args: ['compare', folder, '--from', 'v1', '--to', 'v2', '--require-repeat'] }
}

test('one directory of raw reports produces the same decision as individual receipts', async t => {
  const { dir, folder, put, args } = await setup(t)
  const saved = join(dir, 'archive', 'one')
  const html = join(dir, 'review.html')
  for (const suffix of ['', '.2']) {
    for (const lane of ['before', 'clean', 'upgrade', 'rebuild', 'repeat']) {
      const failed = ['before', 'repeat'].includes(lane)
      await put(lane + suffix, { ...raw(failed ? 'fail' : 'pass'), command: 'should never be copied' })
    }
  }
  const cmd = cli(...args, '--min-rounds=2', '--save', saved, '--format=html', '--out', html)
  assert.equal(cmd.status, 1, cmd.stderr)
  assert.match(await readFile(html, 'utf8'), /复发/)
  assert.equal((await readdir(saved)).length, 10)
  const check = cli('verify', saved, '--format=json', '--require-repeat')
  assert.equal(check.status, 1)
  const result = JSON.parse(check.stdout).cases[0]
  assert.equal(result.from, 'v1')
  assert.equal(result.to, 'v2')
  assert.equal(result.rounds, 2)
  assert.equal(result.outcome, 'recurred')
  assert.doesNotMatch(await readFile(join(saved, 'before.1.json'), 'utf8'), /never be copied/)
  assert.equal(cli(...args, '--save', saved).status, 2)
  assert.equal(cli(...args, '--out', join(folder, 'export.json')).status, 2)
  assert.equal(cli('compare', saved, '--from=v1', '--to=v2').status, 2)
})

test('raw input cannot quietly omit a repeated lane or relabel an existing receipt', async t => {
  const { dir, folder, put, args } = await setup(t)
  for (const lane of ['before', 'clean', 'upgrade']) await put(lane, raw())
  const run = () => cli(...args, '--expect=preserved', '--format=json')
  assert.equal(run().status, 2)
  await put('repeat', raw())
  assert.equal(run().status, 0)
  const strict = [...args, '--expect=preserved', '--require-check', 'preserves name']
  assert.equal(cli(...strict).status, 0)
  const missing = cli(...strict, '--require-check', 'missing signal', '--format=summary')
  assert.equal(missing.status, 2)
  assert.match(missing.stdout, /Required check absent.*missing signal/)
  assert.equal(cli(...strict, '--require-check', ' ').status, 2)
  assert.equal(cli('compare', folder, '--expect=preserved').status, 2)
  assert.equal(cli('compare', folder, '--from=old', '--to=new').status, 2)
  const rows = await readReports(folder, 'old', 'new')
  assert.equal(evaluate(rows, { expect: 'preserved', requireRepeat: true }).exitCode, 0)
  await put('before.1', raw())
  await assert.rejects(readReports(folder, 'old', 'new'), /Duplicate/)
  await assert.rejects(saveCase(dir, rows), /already exists/)
})

test('the complete batch is validated before archive creation', async t => {
  const { dir, put, args } = await setup(t)
  await put('before', raw('fail'))
  await put('clean', raw())
  await put('upgrade', raw())
  await put('typo', raw())
  const r = cli(...args, '--save', join(dir, 'new archive'))
  assert.equal(r.status, 2)
  assert.match(r.stderr, /lane.round.json/)
  assert.deepEqual(await readdir(dir), ['own reports'])
})
