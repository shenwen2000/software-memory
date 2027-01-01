import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cases, plant } from '../lab/looks/cases.mjs'
import { renderScan, scan, scanFiles } from '../src/scan.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const cli = (...args) => {
  const p = spawnSync(process.execPath, ['memory.mjs', ...args], { cwd: root, encoding: 'utf8', timeout: 60000, windowsHide: true })
  assert.ifError(p.error)
  return p
}
function folder(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'memory scan '))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))
  plant(dir, files)
  return dir
}
// What `git config` writes, by hand, so this test needs no git.
const gitConfig = item => item.git && Object.hasOwn(item, 'git') ? {
  '.git/config': '[core]\n\tbare = false\n' + item.git.map(([, key, value]) => {
    const [section, ...rest] = key.split('.')
    const name = rest.pop()
    return `[${section}${rest.length ? ` "${rest.join('.')}"` : ''}]\n\t${name} = ${value}\n`
  }).join('')
} : {}

test('every measured trigger is reported and every look-alike is left alone', t => {
  for (const item of cases) {
    const dir = folder(t, { ...item.files, ...gitConfig(item) })
    const { hits, unread } = scan(dir)
    assert.equal(hits.some(hit => hit.command === item.command), item.hit, item.name)
    assert.deepEqual(unread, [], item.name)
    assert.ok(!existsSync(join(dir, 'RAN')), 'scan must not run anything: ' + item.name)
  }
})

test('files that were never written to disk give the same answer as the folder', t => {
  const inMemory = files => {
    const key = path => posix.join('.', path.replaceAll('\\', '/'))
    const all = new Map(Object.entries(files).map(([name, text]) => [key(name), text]))
    return {
      names: [...new Set([...all.keys()].map(name => name.split('/')[0]))],
      text: path => all.get(key(path)) ?? null,
      has: path => [...all.keys()].some(name => name === key(path) || name.startsWith(key(path) + '/')),
      runnable: path => all.has(key(path))
    }
  }
  const order = hits => hits.map(hit => JSON.stringify(hit)).sort()
  for (const item of cases) {
    const files = { ...item.files, ...gitConfig(item) }
    const view = scanFiles(inMemory(files))
    assert.deepEqual(order(view.hits), order(scan(folder(t, files)).hits), item.name)
    assert.deepEqual(view.unread, [], item.name)
  }
  // Two long scripts that differ only at the end must not look the same to a program that compares them.
  const long = end => inMemory({ 'package.json': JSON.stringify({ scripts: { prepare: 'node a.js ' + '-'.repeat(100) + end } }) })
  assert.notDeepEqual(scanFiles(long('x')).hits, scanFiles(long('y')).hits)
  const broken = { ...inMemory({ 'package.json': '' }), text: () => { throw new Error('unreadable') } }
  assert.ok(scanFiles(broken).unread.includes('package.json'))
})

test('the report names the script, the file and the line', t => {
  const dir = folder(t, {
    'package.json': '{\n  "name": "x",\n  "config": { "prepare": "not this one" },\n  "scripts": {\n    "test": "node t.js",\n    "prepare": "husky"\n  }\n}\n',
    '.npmrc': 'ignore-scripts=true\n'
  })
  assert.deepEqual(scan(dir).hits, [{ command: 'npm pack --dry-run', via: 'prepare', runs: 'husky', file: 'package.json', line: 6, note: 'npm-10' }])
  const zh = cli('scan', dir, '--lang', 'zh')
  assert.equal(zh.status, 0, zh.stderr)
  assert.match(zh.stdout, /prepare {3}husky {3}package\.json:6 {3}（npm 10 会，npm 11 起不会）/)
  const en = cli('scan', dir, '--lang=en')
  assert.match(en.stdout, /runs its own code/)
  assert.match(en.stdout, /npm 11 and later; npm 10 still runs prepare/)
  const json = JSON.parse(cli('scan', dir, '--format', 'json').stdout)
  assert.equal(json.hits[0].runs, 'husky')
})

test('an empty result never claims the folder is safe', t => {
  const result = cli('scan', folder(t, { 'readme.txt': '' }), '--lang=en')
  assert.equal(result.status, 0)
  assert.match(result.stdout, /Nothing found/)
  assert.match(result.stdout, /does not mean safe/)
})

test('a hostile folder cannot hide, hang or paint on the terminal', t => {
  const dir = folder(t, {
    'package.json': JSON.stringify({ scripts: { preinstall: '\x1b[2J\x1b[31mnode\u202e x.js\n' + 'a'.repeat(500), prepare: 7, install: ['x'], postinstall: '  ' }, devEngines: null, prettier: { plugins: 'x' } }),
    '.yarnrc': 'yarn-path "./gone.js"\n', 'global.json': '{"sdk":{"paths":[7,null,"$host$","missing"]}}'
  })
  const { hits } = scan(dir)
  assert.equal(hits.length, 1)
  assert.ok(hits[0].runs.length <= 72)
  assert.doesNotMatch(renderScan(scan(dir), 'en'), /[\x1b\u202e]/)
  for (const content of ['null', '[]', '7', '{"scripts":null}', '{"scripts":"x"}', '{"scripts":{"__proto__":{"preinstall":"x"}}}']) {
    writeFileSync(join(dir, 'package.json'), content)
    assert.deepEqual(scan(dir).hits, [], content)
  }
})

test('no settings file can make the scan hang or flood the terminal', t => {
  const size = 2 * 1024 * 1024 - 100
  const fill = (piece, head = '', tail = '') => head + piece.repeat(Math.floor((size - head.length - tail.length) / piece.length)) + tail
  const files = {
    '.npmrc': ['\n', ' ', 'ignore-scripts '].map(piece => fill(piece)),
    '.yarnrc': [fill(' '), fill('yarn-path "')],
    '.yarnrc.yml': [fill('  - path: aaaaaaaa\n', 'plugins:\n'), fill('a', 'plugins:\n  - '), fill('  - a.js\n', 'plugins:\n')],
    '.prettierrc': [fill('plugins:[\n'), fill('"./b",', '{"plugins":[', '"./b"]}')],
    'pyproject.toml': [fill('backend-path=[\n'), fill('build-backend="')],
    'global.json': [fill('"b",', '{"sdk":{"paths":[', '"b"]}}')],
    'package.json': [fill('['), fill('{"scripts":')],
    'app.csproj': [...['<!--', '<Target ', '<Target Name="a">', '<Project ', '<UsingTask ', '<Target Name="', 'a'].map(piece => fill(piece, '<')),
      fill('<Target Name="a" BeforeTargets="Restore" DependsOnTargets="a"><Exec Command="x"/></Target>\n')],
    '.git/config': [fill('\tfsmonitor = ./x\n', '[core]\n'), fill(' ', '[core'), fill('[a "'), fill('path = ../.git/config\n', '[include]\n')]
  }
  for (const [name, contents] of Object.entries(files)) {
    for (const content of contents) {
      const dir = folder(t, { [name]: content })
      const p = spawnSync(process.execPath, ['memory.mjs', 'scan', dir, '--lang=en'], { cwd: root, encoding: 'utf8', timeout: 20000, windowsHide: true })
      const label = `${name} filled with ${JSON.stringify(content.slice(0, 40))}`
      assert.notEqual(p.status, null, 'took too long: ' + label)
      assert.ok(p.stdout.length < 4000, label)
    }
  }
})

test('files it cannot read are named and make the result inconclusive', t => {
  const dir = folder(t, { 'package.json': '{ broken', '.yarnrc': 'x'.repeat(2 * 1024 * 1024 + 1) })
  mkdirSync(join(dir, '.npmrc'))
  if (process.platform !== 'win32') {
    // Opening a pipe that nobody writes to would block forever.
    assert.equal(spawnSync('mkfifo', [join(dir, '.yarnrc.yml')]).status, 0)
  }
  const result = cli('scan', dir, '--lang=en')
  assert.equal(result.status, 2)
  assert.match(result.stdout, /Could not read or finish these.*package\.json.*\.yarnrc/)
})

test('a missing folder, a file or a wrong option is an error', t => {
  const dir = folder(t, { 'a.txt': '' })
  for (const args of [[join(dir, 'missing')], [join(dir, 'a.txt')], [], [dir, dir], [dir, '--lang=fr'], [dir, '--format=html'], [dir, '--answers']]) {
    const result = cli('scan', ...args)
    assert.equal(result.status, 2, args.join(' '))
    assert.match(result.stderr, /^memory: /)
    assert.equal(result.stdout, '')
  }
  assert.deepEqual(readdirSync(dir), ['a.txt'])
})
