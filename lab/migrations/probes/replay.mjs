// Runs the reviewed TS modules and Python probe on synthetic inputs. These
// probes do not start Electron, Ansible, containers or the upstream apps.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { saveReceipt } from '../../../src/evidence.mjs'
import { refs, sources, digest } from './sources.mjs'

const { values } = parseArgs({ options: { sources: { type: 'string' }, out: { type: 'string' },
  python: { type: 'string', default: 'python3' } } })
if (!values.sources || !values.out) throw new Error('Expected --sources <dir> --out <new dir> [--python <executable>]')
const raw = sources(values.sources)
const out = resolve(values.out)
const suite = digest(Buffer.concat([readFileSync(new URL('./sources.mjs', import.meta.url)),
  readFileSync(new URL(import.meta.url))]))
const check = (name, passed, signature) => ({ name, ...(passed ? { status: 'pass' } : { status: 'fail', signature }) })
const root = mkdtempSync(join(tmpdir(), 'memory-probes-'))
const put = (path, data) => writeFileSync(path, data, { flag: 'wx' })
const get = path => readFileSync(path, 'utf8')

function python(args) {
  const p = spawnSync(values.python, ['-I', '-B', ...args], { encoding: 'utf8', timeout: 30000,
    cwd: root, windowsHide: true, maxBuffer: 32768, env: { SystemRoot: process.env.SystemRoot,
      PATH: process.env.PATH, HOME: root, USERPROFILE: root, TMP: root, TEMP: root, TMPDIR: root } })
  if (p.error) throw p.error
  if (p.status !== 0) throw new Error('Python migration probe failed')
  return p.stdout.trim()
}

async function collect(id, source, runtime, round, lane, result) {
  const [from, to] = refs[id]
  await saveReceipt(join(out, id), {
    lane, round, version: lane === 'before' ? from : to, ...(lane === 'upgrade' ? { from } : {}),
    report: { source: source + ' · ' + suite, runtime, ...result }
  })
  console.log(id, round, lane, result.tests.filter(t => t.status === 'fail').map(t => t.signature).join(', ') || 'pass')
}

async function wmux() {
  // Node ESM needs the extension on a relative import. The type-only import
  // is removed by Node. The palette implementation is identical in both trees.
  for (const key of ['tailwindPalette', 'wmux-before', 'wmux-after']) {
    const js = stripTypeScriptTypes(raw[key + '.ts'].toString('utf8'))
    put(join(root, key + '.mjs'), js.replaceAll("from './tailwindPalette'", "from './tailwindPalette.mjs'"))
  }
  const old = await import(pathToFileURL(join(root, 'wmux-before.mjs')))
  const fixed = await import(pathToFileURL(join(root, 'wmux-after.mjs')))
  const choices = { background: '#152130', foreground: '#E8DDBC', cursor: '#FFA944' }
  function write(mod) {
    const data = { ...mod.builtinToCustom('catppuccin-mocha'), xtermOverrides: choices }
    const visible = mod.extractXtermColors(data)
    for (const key of Object.keys(choices)) assert.equal(visible[key], choices[key])
    return JSON.stringify(data)
  }
  function probe(mod, bytes, reload) {
    const original = JSON.parse(bytes)
    let loaded = mod.migrateCustomThemeColors(JSON.parse(bytes))
    if (reload) loaded = mod.migrateCustomThemeColors(JSON.parse(JSON.stringify(loaded)))
    const rendered = mod.extractXtermColors(loaded)
    const kept = Object.keys(choices).filter(key => rendered[key] === choices[key]).length
    return {
      tests: [check('terminal colors retained', kept === 3, 'palette-overrides-dropped'),
        check('base palette retained', loaded.xtermPaletteId === original.xtermPaletteId, 'palette-changed')],
      metrics: { colorsKept: kept, loads: reload ? 2 : 1 }
    }
  }
  for (let round = 1; round <= 3; round++) {
    const file = join(root, 'theme-' + round + '.json')
    const bytes = write(old)
    put(file, bytes)
    const results = { before: probe(old, get(file)), clean: probe(fixed, write(fixed)),
      upgrade: probe(fixed, get(file)), repeat: probe(fixed, write(fixed), true) }
    assert.equal(get(file), bytes)
    for (const [lane, result] of Object.entries(results)) await collect('wmux', 'openwong2kim/wmux#981',
      'node ' + process.versions.node + ' · ' + process.platform + '-' + process.arch, round, lane, result)
  }
}

async function canasta() {
  for (const key of ['before', 'after']) put(join(root, key + '.py'), raw['canasta-' + key + '.py'])
  const runtime = python(['-c', 'import platform; print("Python",platform.python_version(),platform.system(),platform.machine())'])
  function fixture(name, extra) {
    const base = join(root, name)
    const dir = join(base, 'config')
    mkdirSync(join(dir, 'main'), { recursive: true })
    mkdirSync(join(dir, 'settings'))
    if (extra) mkdirSync(join(dir, 'crowdsec'))
    put(join(dir, 'wikis.yaml'), 'wikis:\n  - id: main\n')
    return base
  }
  function probe(key, base) {
    const result = JSON.parse(python([join(root, key + '.py'), base]))
    const selected = result.old_wiki_dirs
    assert.ok(Array.isArray(selected) && selected.every(s => ['main', 'crowdsec'].includes(s)))
    return { tests: [check('unrelated directory left alone', !selected.includes('crowdsec'), 'unrelated-directory-selected'),
      check('declared wiki selected', selected.includes('main'), 'missing-wiki')], metrics: { selected: selected.length } }
  }
  for (let round = 1; round <= 3; round++) {
    const old = fixture('mixed-' + round, true)
    const data = { before: probe('before', old), clean: probe('after', fixture('clean-' + round, false)),
      upgrade: probe('after', old), repeat: probe('after', fixture('repeat-' + round, true)) }
    for (const [lane, result] of Object.entries(data)) await collect('canasta', 'CanastaWiki/Canasta-CLI#938',
      runtime, round, lane, result)
  }
}

try {
  const major = Number(process.versions.node.split('.')[0])
  if (major < 22) throw new Error('Use Node >=22.13 with stripTypeScriptTypes')
  mkdirSync(dirname(out), { recursive: true })
  mkdirSync(out)
  await wmux()
  await canasta()
} finally {
  rmSync(root, { recursive: true, maxRetries: 3, force: true })
}
