// Optional network/build step. The main CLI never downloads or builds a package.
import { spawnSync } from 'node:child_process'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { binary, hash, here, versions } from './pins.mjs'

const { positionals, values } = parseArgs({ allowPositionals: true, options: { sources: { type: 'string' } } })
if (positionals.length !== 1) throw new Error('Expected <new store> [--sources <offline directory>]')
const store = resolve(positionals[0])
const env = { ...process.env, GOENV: 'off', GOFLAGS: '', GOWORK: 'off', GOTOOLCHAIN: 'local', CGO_ENABLED: '0' }
function go(args, network = false) {
  const r = spawnSync('go', args, { cwd: store, encoding: 'utf8', timeout: 300000, windowsHide: true,
    env: { ...env, GOPROXY: network ? 'https://proxy.golang.org' : 'off' } })
  if (r.error) throw r.error
  if (r.status !== 0) throw new Error(r.stderr || 'Go failed')
  return r.stdout.trim()
}

await mkdir(dirname(store), { recursive: true })
await mkdir(store)
const template = await readFile(join(here, 'driver.go.txt'), 'utf8')
for (const name of ['go.mod', 'go.sum']) await writeFile(join(store, name), await readFile(join(here, name)), { flag: 'wx' })
const manifest = { go: go(['version']), driver: hash(template), bins: {} }
async function upstream(ref, file, local, digest) {
  let bytes
  if (values.sources) bytes = await readFile(join(values.sources, local))
  else {
    const url = 'https://raw.githubusercontent.com/momhq/mom/' + ref + '/cli/internal/config/' + file
    const res = await fetch(url, { signal: AbortSignal.timeout(60000), redirect: 'error' })
    if (!res.ok) throw new Error('Source download failed for ' + ref + ' HTTP ' + res.status)
    bytes = Buffer.from(await res.arrayBuffer())
  }
  if (hash(bytes) !== digest) throw new Error('Unexpected source for ' + local)
  return bytes
}
if (!values.sources) go(['mod', 'download', 'all'], true)
go(['mod', 'verify'])
for (const [key, [label, ref, digest]] of Object.entries(versions)) {
  const bytes = await upstream(ref, 'config.go', key + '.go', digest)
  await mkdir(join(store, key))
  await writeFile(join(store, key, 'config.go'), bytes, { flag: 'wx' })
  const cmd = join(store, 'cmd', key)
  await mkdir(cmd, { recursive: true })
  const driver = template.replaceAll('UPSTREAM', key).replaceAll('PREFERENCES', key === 'v050' ? 'Owner' : 'User')
  await writeFile(join(cmd, 'main.go'), driver, { flag: 'wx' })
  go(['build', '-p=2', '-trimpath', '-buildvcs=false', '-mod=readonly', '-o', binary(key), './cmd/' + key])
  manifest.bins[key] = hash(await readFile(join(store, binary(key))))
  console.log('Built', label)
}
const tests = await upstream(versions.v070[1], 'config_test.go', 'config_test.go',
  'a3fcb6e0707f21e669eac5225cc4aa4917474930f6474451cf5bf824f27868fc')
await writeFile(join(store, 'v070/config_test.go'), tests, { flag: 'wx' })
await copyFile(join(here, 'contract_test.go.txt'), join(store, 'contract_test.go'))
for (const name of ['v050', 'v060', 'v050-v070']) {
  const folder = join(store, 'testdata', name)
  await mkdir(folder, { recursive: true })
  const group = name === 'v050-v070' ? 'recovery' : 'direct'
  await copyFile(join(here, 'recordings/win32-x64', group, '.inputs', name + '.yaml'), join(folder, 'config.yaml'))
}
await writeFile(join(store, 'built.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' })
