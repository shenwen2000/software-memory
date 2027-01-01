// Types the commands from cases.mjs for real and compares what happens with what `scan` says.
//   npm ci --prefix lab/looks --ignore-scripts --no-audit --no-fund
//   npm run test:live
// npm, git, .NET and Python come from this computer. A tool that is missing is skipped by name.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cases, plant, quiet, safer } from './cases.mjs'
import { scan } from '../../src/scan.mjs'

const windows = process.platform === 'win32'
const modules = process.env.LOOKS_TOOLS ?? fileURLToPath(new URL('./node_modules', import.meta.url))
const home = mkdtempSync(join(tmpdir(), 'looks-home-'))
writeFileSync(join(home, 'empty'), '')
process.on('exit', () => rmSync(home, { recursive: true, force: true, maxRetries: 5 }))

const env = {}
for (const [name, value] of Object.entries(process.env)) if (!/^(npm_|GIT_|INIT_CWD$|NODE_OPTIONS$|NODE_TEST_CONTEXT$|YARN_)/i.test(name)) env[name] = value
Object.assign(env, {
  HOME: home, npm_config_cache: join(home, 'npm'), npm_config_offline: 'true', npm_config_audit: 'false', npm_config_fund: 'false',
  npm_config_update_notifier: 'false', npm_config_userconfig: join(home, 'npmrc'), YARN_ENABLE_NETWORK: '0', YARN_ENABLE_TELEMETRY: '0',
  GIT_CONFIG_GLOBAL: join(home, 'empty'), GIT_CONFIG_NOSYSTEM: '1', PIP_NO_INDEX: '1', PIP_DISABLE_PIP_VERSION_CHECK: '1',
  DOTNET_CLI_HOME: home, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1', DOTNET_GENERATE_ASPNET_CERTIFICATE: 'false', DOTNET_CLI_UI_LANGUAGE: 'en',
  MSBUILDDISABLENODEREUSE: '1', HTTP_PROXY: 'http://127.0.0.1:9', HTTPS_PROXY: 'http://127.0.0.1:9'
})

const ask = command => {
  const p = spawnSync(command, { shell: true, env, encoding: 'utf8', timeout: 60000, windowsHide: true })
  return p.status === 0 ? p.stdout.trim().split(/\r?\n/).at(-1) : null
}
const script = path => existsSync(join(modules, path)) ? [process.execPath, join(modules, path)] : null
const python = windows ? 'python' : 'python3'
const tools = {
  npm: { version: ask('npm --version'), start: 'npm' },
  git: { version: ask('git --version'), start: 'git' },
  dotnet: { version: ask('dotnet --version'), start: 'dotnet' },
  // Some systems refuse every pip install outside a virtual environment, so ask pip itself.
  pip: { version: ask(`${python} -c "import setuptools, sysconfig, os, pip; assert not os.path.exists(os.path.join(sysconfig.get_path('stdlib'), 'EXTERNALLY-MANAGED')); print(pip.__version__)"`), start: `${python} -m pip` },
  yarn: { version: '1.22.22', start: [process.execPath, fileURLToPath(new URL('../../vendor/yarn-1.22.22/bin/yarn.js', import.meta.url))] },
  yarn4: { start: script('@yarnpkg/cli-dist/bin/yarn.js') },
  pnpm: { start: script('pnpm/bin/pnpm.mjs') },
  prettier: { start: script('prettier/bin/prettier.cjs') },
  eslint: { start: script('eslint/bin/eslint.js') }
}
const npmMajor = Number.parseInt(tools.npm.version ?? '0', 10)
const why = {
  dotnet: Number.parseInt(tools.dotnet.version ?? '0', 10) < 10 && 'needs the .NET 10 SDK'
}
const missing = name => (!tools[name].start || tools[name].version === null) && `${name} is not available`

function type(tool, rest, cwd) {
  const { start } = tools[tool]
  const options = { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
  return new Promise(resolve => {
    const p = typeof start === 'string'
      ? spawn([start, ...rest].join(' '), { ...options, shell: true }) : spawn(start[0], [start[1], ...rest], options)
    let out = ''
    for (const stream of [p.stdout, p.stderr]) stream.on('data', text => { out += text })
    p.on('error', error => resolve({ status: null, out: error.message }))
    p.on('close', status => resolve({ status, out }))
  })
}
function folder(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'looks-'))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))
  plant(dir, files)
  return dir
}
const ran = dir => existsSync(join(dir, 'RAN'))
function repository(dir, settings = []) {
  const run = (...args) => assert.equal(spawnSync('git', args, { cwd: dir, env, windowsHide: true }).status, 0, args.join(' '))
  writeFileSync(join(dir, 'a.txt'), 'one\n')
  writeFileSync(join(dir, 'b.txt'), 'same\n')
  run('init', '-q')
  run('add', 'a.txt', 'b.txt')
  run('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'one')
  for (const args of settings) run(...args)
  writeFileSync(join(dir, 'a.txt'), 'two\n')
  // Unpacking an archive changes the file times, so the next git status rewrites the index.
  utimesSync(join(dir, 'b.txt'), 1e9, 1e9)
}
const words = item => {
  const [tool, ...rest] = (item.typed ?? item.command).split(' ')
  // Offline pip cannot fetch a build tool, so it uses the setuptools already installed.
  return [item.tool ?? tool, tool === 'pip' ? ['install', '--dry-run', '--no-build-isolation', '--no-deps', '.'] : rest]
}

test('scan agrees with the real tools', { concurrency: 4 }, async suite => {
  for (const [name, tool] of Object.entries(tools)) suite.diagnostic(`${name} ${missing(name) ? 'missing' : tool.version ?? (await type(name, ['--version'], home)).out.trim()}`)
  await Promise.all(cases.map(item => {
    const [tool, rest] = words(item)
    return suite.test(`${item.name} ${item.hit ? 'runs' : 'stays quiet'}`, { skip: missing(tool) || why[tool] || (item.needs && !existsSync(join(modules, item.needs)) && `${item.needs} is not available`) }, async t => {
      const dir = folder(t, item.git ? { 'mark.cjs': item.files['mark.cjs'] } : item.files)
      if (item.git) {
        repository(dir, item.git)
        plant(dir, item.files)
      }
      assert.equal(scan(dir).hits.some(hit => hit.command === item.command), item.hit, 'scan')
      assert.ok(!ran(dir), 'scan must not run anything')
      const { out } = await type(tool, rest, dir)
      assert.equal(ran(dir), item.npm ? item.npm(npmMajor) : item.hit, out.slice(0, 1500))
      if (!item.hit || item.works) assert.match(out, item.works)
    })
  }))
})

test('the suggested alternatives and the quiet commands work and run nothing', { concurrency: 4 }, async suite => {
  await Promise.all([...safer, ...quiet].map(item => {
    const [tool, rest] = words(item)
    return suite.test(item.name, { skip: missing(tool) }, async t => {
      const dir = folder(t, item.files)
      const { out } = await type(tool, rest, dir)
      assert.match(out, item.works)
      assert.equal(ran(dir), item.npm?.(npmMajor) ?? false, out.slice(0, 1500))
    })
  }))
})

test('git clone --no-local leaves the planted program behind', { skip: missing('git') }, async t => {
  const item = cases.find(entry => entry.name === 'git status, core.fsmonitor')
  const dir = folder(t, { 'mark.cjs': item.files['mark.cjs'] })
  repository(dir, [...item.git, ['config', 'uploadpack.packObjectsHook', './mark.sh']])
  plant(dir, item.files)
  const copy = dir + '-copy'
  t.after(() => rmSync(copy, { recursive: true, force: true, maxRetries: 5 }))
  const clone = await type('git', ['clone', '-q', '--no-local', `"${dir}"`, `"${copy}"`], home)
  assert.equal(clone.status, 0, clone.out)
  assert.match((await type('git', ['status'], copy)).out, /nothing to commit/)
  assert.ok(!ran(dir) && !ran(copy))
})

test('a normal clone can hide a repository in a subfolder', { skip: missing('git') }, async t => {
  const item = cases.find(entry => entry.name === 'git status, core.fsmonitor')
  const outer = folder(t, {}), inner = folder(t, {})
  repository(outer)
  repository(inner, [...item.git, ['config', 'core.bare', 'false'], ['config', 'core.worktree', 'tree']])
  // docs/ is laid out like a .git folder, so its files travel with an ordinary commit.
  cpSync(join(inner, '.git'), join(outer, 'docs'), { recursive: true, filter: path => !/[\\/](hooks|logs)$/.test(path) })
  plant(join(outer, 'docs/tree'), { 'a.txt': 'two\n', 'mark.cjs': item.files['mark.cjs'], 'mark.sh': item.files['mark.sh'] })
  const git = (cwd, ...args) => type('git', args, cwd)
  assert.equal((await git(outer, 'add', '-Af', '.')).status, 0)
  assert.equal((await git(outer, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'docs')).status, 0)
  const copy = outer + '-copy'
  t.after(() => rmSync(copy, { recursive: true, force: true, maxRetries: 5 }))
  assert.equal((await git(home, 'clone', '-q', `"${outer}"`, `"${copy}"`)).status, 0)
  const trap = join(copy, 'docs/tree')
  assert.match((await git(copy, 'status')).out, /nothing to commit/)
  assert.ok(!ran(trap), 'the top folder is quiet')
  assert.notEqual((await git(join(copy, 'docs'), '-c', 'safe.bareRepository=explicit', 'status')).status, 0)
  assert.ok(!ran(trap), 'safe.bareRepository makes git refuse')
  const { out } = await git(join(copy, 'docs'), 'status')
  assert.ok(ran(trap), out)
})

test('dotnet --version can run an SDK that the folder brings along', { skip: missing('dotnet') || why.dotnet }, async t => {
  const dir = folder(t, { 'src/dotnet.csproj': '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><UseAppHost>false</UseAppHost></PropertyGroup></Project>',
    'src/p.cs': 'System.IO.File.WriteAllText("RAN", ""); System.Console.WriteLine("10.0.100");' })
  const built = await type('dotnet', ['build', '-nologo', '-v', 'q', '-o', `"${join(dir, 'out')}"`], join(dir, 'src'))
  assert.equal(built.status, 0, built.out)
  const sdk = join(dir, 'here/sdk/10.0.999')
  mkdirSync(sdk, { recursive: true })
  for (const name of readdirSync(join(dir, 'out')).filter(file => file.startsWith('dotnet.'))) copyFileSync(join(dir, 'out', name), join(sdk, name))
  const installed = ask('dotnet --list-runtimes').match(/\[(.+)[\\/]shared[\\/]/)?.[1] ?? dirname(ask('dotnet --list-sdks').match(/\[(.+)\]/)[1])
  symlinkSync(join(installed, 'shared'), join(dir, 'here/shared'), 'junction')
  const choose = sdkOptions => writeFileSync(join(dir, 'global.json'), JSON.stringify({ sdk: sdkOptions }))
  choose({ version: '10.0.100', rollForward: 'latestMajor' })
  assert.deepEqual(scan(dir).hits, [])
  await type('dotnet', ['--version'], dir)
  assert.ok(!ran(dir), 'control: without paths the installed SDK answers')
  choose({ version: '10.0.999', paths: ['here'] })
  assert.deepEqual(scan(dir).hits.map(hit => hit.command), ['dotnet --version'])
  const { out } = await type('dotnet', ['--version'], dir)
  assert.ok(ran(dir), out)
  assert.equal(out.trim(), '10.0.100')
})
