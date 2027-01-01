// Uses only the command line and imports nothing from this repository. An older version
// without these commands then fails an assertion instead of failing to load, so a tool that
// runs the same tests on two commits can compare them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const memory = (...args) => spawnSync(process.execPath, ['memory.mjs', ...args], { cwd: root, encoding: 'utf8', timeout: 60000, windowsHide: true })
function folder(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'memory looks '))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
  return dir
}

test('scan names the code that yarn --version and npm install --dry-run would run', t => {
  const files = {
    '.yarnrc': 'yarn-path "./hello.cjs"\n',
    'hello.cjs': "require('fs').writeFileSync('RAN', '')\n",
    'package.json': '{\n  "scripts": {\n    "prepare": "node hello.cjs"\n  }\n}\n'
  }
  const dir = folder(t, files)
  const { status, stdout } = memory('scan', dir, '--lang', 'en')
  assert.equal(status, 0)
  assert.match(stdout, /yarn --version[^]*\.\/hello\.cjs {3}\.yarnrc:1/)
  assert.match(stdout, /npm install --dry-run[^]*prepare {3}node hello\.cjs {3}package\.json:3/)
  assert.deepEqual(readdirSync(dir).sort(), Object.keys(files).sort(), 'scan must not run anything')
})

test('scan leaves an ordinary folder alone and does not call it safe', t => {
  const { status, stdout } = memory('scan', folder(t, { 'package.json': '{ "scripts": { "test": "node --test", "start": "node app.js" } }' }), '--lang', 'en')
  assert.equal(status, 0)
  assert.match(stdout, /Nothing found[^]*does not mean safe/)
})

test('the quiz shows eight commands and which of them ran code', () => {
  const { status, stdout } = memory('quiz', '--answers', '--lang', 'en')
  assert.equal(status, 0)
  for (const command of ['yarn --version', 'npm --version', 'git status', 'npm install --dry-run']) assert.ok(stdout.includes(command), command)
})
