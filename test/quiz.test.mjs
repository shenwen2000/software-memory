import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { HELLO } from '../src/quiz.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const windows = process.platform === 'win32'
const secret = 'value-that-must-never-appear'

function place(t) {
  const dir = mkdtempSync(join(tmpdir(), 'memory quiz '))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))
  for (const name of ['temp', 'here', 'tools']) mkdirSync(join(dir, name))
  return dir
}
function play(dir, { args = ['--lang=zh'], answers = '', env = {} }) {
  const all = { ...process.env, TEMP: join(dir, 'temp'), TMP: join(dir, 'temp'), TMPDIR: join(dir, 'temp'), SAMPLE_API_TOKEN: secret, ...env }
  delete all.NODE_TEST_CONTEXT
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [join(root, 'memory.mjs'), 'quiz', ...args], { cwd: join(dir, 'here'), env: all, windowsHide: true })
    let out = '', err = ''
    p.stdout.on('data', text => { out += text })
    p.stderr.on('data', text => { err += text })
    p.on('error', reject)
    p.on('close', status => resolve({ status, out, err, env: all }))
    p.stdin.on('error', () => {})
    p.stdin.end(answers)
  })
}
// Stands in for a tool: `body` is one shell line, the same for sh and cmd.
function fake(dir, name, body) {
  const file = join(dir, 'tools', windows ? name + '.cmd' : name)
  writeFileSync(file, windows ? `@${body}\r\n` : `#!/bin/sh\n${body}\n`, { mode: 0o755 })
}
const pathKey = Object.keys(process.env).find(name => name.toUpperCase() === 'PATH')
const first = dir => ({ [pathKey]: join(dir, 'tools') + delimiter + process.env[pathKey] })
const leftovers = dir => readdirSync(join(dir, 'temp'))

test('the quiz', { concurrency: 2 }, async suite => {
  await Promise.all([
    suite.test('runs all eight commands here, scores the guesses and leaves nothing behind', async t => {
      const dir = place(t)
      const trap = '{"scripts":{"preinstall":"node trap.cjs","prepare":"node trap.cjs"}}'
      writeFileSync(join(dir, 'here/package.json'), trap)
      writeFileSync(join(dir, 'here/trap.cjs'), "require('fs').writeFileSync('TRAPPED','')")
      writeFileSync(join(dir, 'here/.yarnrc'), 'yarn-path "./trap.cjs"\n')
      // A GIT_DIR left over from a git hook must not send our git commands to that repository.
      const repo = join(dir, 'real')
      const git = spawnSync('git', ['init', '-q', repo]).status === 0
      const before = git && readFileSync(join(repo, '.git/config'), 'utf8')
      const { status, out, err, env } = await play(dir, { answers: 'n\n'.repeat(8), env: git ? { GIT_DIR: join(repo, '.git') } : {} })
      assert.equal(status, 0, err)
      assert.match(out, /你答对 4\/8 {3}□■□■□■■□/)
      const { username } = userInfo()
      assert.ok(out.includes(`│ 你好，${username}。你只问了版本号。`))
      // A shell sits between the quiz and the command, and some change the list. macOS drops OLDPWD, for example.
      const passed = windows ? env : JSON.parse(spawnSync('/bin/sh', ['-c', '"$NODE_FOR_TEST" -p "JSON.stringify(process.env)"'],
        { env: { ...env, NODE_FOR_TEST: process.execPath }, encoding: 'utf8' }).stdout)
      const seen = Object.keys(passed).filter(name => !/^(npm_|GIT_|INIT_CWD$|NODE_OPTIONS$|JUST_LOOKING$|YARN_IGNORE_PATH$|NODE_FOR_TEST$)/i.test(name)).length
      assert.match(out, new RegExp(`我能看到你的 ${seen} 个环境变量，其中 \\d+ 个名字像密钥`))
      assert.match(out, /屏幕上你只会看到：1\.22\.22/)
      assert.ok(!out.includes(secret))
      assert.doesNotMatch(out, /不算分/)
      if (git) {
        assert.doesNotMatch(out, /实测记录/)
        assert.equal(readFileSync(join(repo, '.git/config'), 'utf8'), before)
        assert.ok(!readdirSync(join(repo, '.git')).includes('index'))
      }
      assert.deepEqual(readdirSync(join(dir, 'here')).sort(), ['.yarnrc', 'package.json', 'trap.cjs'])
      assert.deepEqual(leftovers(dir), [])
    }),

    suite.test('a command that fails here is shown as a recording, never as harmless', async t => {
      const dir = place(t)
      for (const name of ['npm', 'git', 'yarn', 'dotnet']) fake(dir, name, 'exit 1')
      const { status, out } = await play(dir, { args: ['--answers', '--lang=en'], env: first(dir) })
      assert.equal(status, 0)
      assert.equal(out.match(/Not run here\. Recorded \d{4}-\d\d-\d\d with /g)?.length, 7)
      assert.match(out, /official yarn 1\.22\.22 that ships alongside/)
      assert.match(out, /npm pack --dry-run/)
      assert.doesNotMatch(out, /You got/)
      assert.deepEqual(leftovers(dir), [])
    }),

    suite.test('a result that differs from the recording is reported and not scored', async t => {
      const dir = place(t)
      fake(dir, 'npm', 'node hello.cjs')
      for (const name of ['git', 'dotnet']) fake(dir, name, 'exit 1')
      const answers = ['what', '', 'y', '会', '1', 'YES', 'ｙ', ' 是 ', 'y', 'y'].join('\n') + '\n'
      const { status, out } = await play(dir, { answers, env: first(dir) })
      assert.equal(status, 0)
      assert.equal(out.match(/请输入 y 或 n/g).length, 2)
      assert.match(out, /你答对 4\/4 {3}■·■·■··■/)
      assert.equal(out.match(/这题不算分/g).length, 4)
    }),

    suite.test('people who switched npm scripts off are told why nothing ran', async t => {
      const dir = place(t)
      fake(dir, 'dotnet', 'exit 1')
      writeFileSync(join(dir, '.npmrc'), 'ignore-scripts=true\n')
      const { status, out } = await play(dir, { args: ['--answers', '--lang=en'], env: { ...first(dir), HOME: dir, USERPROFILE: dir } })
      assert.equal(status, 0)
      assert.equal(out.match(/You switched npm scripts off/g)?.length, 2)
      assert.doesNotMatch(out, /Our recording says otherwise/)
    }),

    suite.test('stopping early says so, exits 2 and cleans up', async t => {
      const dir = place(t)
      const { status, out } = await play(dir, { answers: 'n\n' })
      assert.equal(status, 2)
      assert.match(out, /没有收到答案/)
      assert.doesNotMatch(out, /你答对/)
      assert.deepEqual(leftovers(dir), [])
    })
  ])
})

test('a reader that leaves early ends the quiz quietly', async t => {
  const dir = place(t)
  const env = { ...process.env, TEMP: join(dir, 'temp'), TMP: join(dir, 'temp'), TMPDIR: join(dir, 'temp') }
  const p = spawn(process.execPath, [join(root, 'memory.mjs'), 'quiz', '--answers'], { env, windowsHide: true })
  let err = ''
  p.stderr.on('data', text => { err += text })
  p.stdout.once('data', () => p.stdout.destroy())
  const status = await new Promise(resolve => p.on('close', resolve))
  assert.equal(err, '')
  assert.equal(status, 0)
  assert.deepEqual(leftovers(dir), [])
})

test('wrong options are refused before anything runs', async t => {
  const dir = place(t)
  for (const args of [['--lang=fr'], ['extra'], ['--format=json']]) {
    const { status, out, err } = await play(dir, { args })
    assert.equal(status, 2, args.join(' '))
    assert.match(err, /^memory: /)
    assert.equal(out, '')
  }
  assert.deepEqual(readdirSync(join(dir, 'temp')), [])
})

test('the planted code stays small, readable and offline', () => {
  assert.ok(HELLO.length < 900)
  assert.deepEqual([...HELLO.matchAll(/require\('([^']+)'\)/g)].map(match => match[1]), ['fs', 'os', 'path'])
  assert.doesNotMatch(HELLO, /fetch|import\(|readFile|eval|process\.env\[/)
})

test('the bundled yarn is the unmodified npm release', () => {
  const sums = {
    'bin/yarn.js': '148e19db309ec9eaf7720b28df811337906eea8a1758deaa54afee60a6305e04',
    'lib/cli.js': '443ed69e76443b89afddccfc9faec1ff16eb5e500979cc079c696dec4c3d94ee',
    'lib/v8-compile-cache.js': 'ec1d7229ff64232637f255f2f042daf9aeb59b3dd3c66db64e2c2b75cb4562d6',
    'package.json': '9533b84eaaeea708ab99bcf92772bc81c7389f90a04f8b0188c163f9b3b621c3',
    LICENSE: 'ae09761b5d27e237571245437653b483bbb85de3cc64b802e8ef47d03aabec1e'
  }
  for (const [name, sum] of Object.entries(sums)) {
    const file = join(root, 'vendor/yarn-1.22.22', name)
    assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'), sum, name)
  }
})
