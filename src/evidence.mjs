// Plain observations only. Report content can never supply commands to run.
import { lstat, mkdir, open, readdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

export const lanes = ['before', 'clean', 'upgrade', 'rebuild']
const maxBytes = 2 * 1024 * 1024

function requireThat(ok, message) {
  if (!ok) throw new Error(message)
}

function label(value, field, max = 180) {
  requireThat(typeof value === 'string' && value.length > 0 && value.length <= max &&
    value === value.trim() && !/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(value), `Invalid ${field}`)
  return value
}

export function parseJSON(text) {
  requireThat(Buffer.byteLength(text) <= maxBytes, 'Report exceeds 2 MiB')
  try { return JSON.parse(text.replace(/^\uFEFF/, '')) }
  catch { throw new Error('Invalid JSON. Use a single reporter and write its output as UTF-8.') }
}

export function sanitizeReport(raw) {
  const source = label(raw?.source, 'source')
  const runtime = label(raw?.runtime, 'runtime')
  requireThat(Array.isArray(raw.tests) && raw.tests.length <= 5000, 'Invalid tests array')
  const names = new Set()
  const tests = raw.tests.map(item => {
    const name = label(item?.name, 'test name', 512)
    requireThat(!names.has(name), `Duplicate test name: ${name}`)
    names.add(name)
    const { status } = item
    requireThat(['pass', 'fail', 'skip', 'error'].includes(status), 'Invalid test status')
    const test = { name, status }
    if (status === 'fail') test.signature = label(item.signature, 'failure signature', 160)
    if (status === 'error' || status === 'skip') test.reason = label(item.reason ?? status, 'reason', 100)
    return test
  })
  const report = { source, runtime, tests }
  if (raw.metrics !== undefined) {
    requireThat(raw.metrics !== null && typeof raw.metrics === 'object' &&
      !Array.isArray(raw.metrics), 'Invalid metrics')
    const fields = Object.entries(raw.metrics)
    requireThat(fields.length <= 32 && fields.every(([k, v]) =>
      /^[a-z][a-zA-Z0-9_]{0,47}$/.test(k) && (Number.isFinite(v) || typeof v === 'boolean')
    ), 'Metrics must use short keys and numbers or booleans')
    report.metrics = Object.fromEntries(fields)
  }
  return report
}

export function receipt({ lane, version, from, round = 1, report }) {
  requireThat(lanes.includes(lane), 'Expected before, clean, upgrade or rebuild')
  requireThat(Number.isInteger(round) && round >= 1 && round <= 100, 'Round must be 1–100')
  const value = { schema: 1, lane, round, version: label(version, 'version') }
  if (lane === 'upgrade' || lane === 'rebuild') value.from = label(from, 'source version (--from)')
  else requireThat(from === undefined, 'Only upgrade and rebuild take --from')
  value.report = sanitizeReport(report)
  return value
}

async function directory(path) {
  const stat = await lstat(path)
  requireThat(stat.isDirectory() && !stat.isSymbolicLink(), 'Expected a directory, not a link')
}

export async function loadJSON(path) {
  const stat = await lstat(path)
  requireThat(stat.isFile() && !stat.isSymbolicLink(), 'Expected a regular JSON file')
  requireThat(stat.size <= maxBytes, 'Report exceeds 2 MiB')
  return parseJSON(await readFile(path, 'utf8'))
}

export function filename(record) {
  return `${record.lane}.${record.round}.json`
}

export async function saveReceipt(path, data) {
  const value = receipt(data)
  const text = JSON.stringify(value, null, 2) + '\n'
  requireThat(Buffer.byteLength(text) <= maxBytes, 'Report exceeds 2 MiB')
  const dir = resolve(path)
  await mkdir(dir, { recursive: true })
  await directory(dir)
  const name = filename(value)
  const handle = await open(join(dir, name), 'wx', 0o600)
    .catch(error => {
      if (error.code === 'EEXIST') throw new Error(`${name} exists. Use a new directory or --round.`)
      throw error
    })
  try { await handle.writeFile(text) } finally { await handle.close() }
  return name
}

export async function loadCase(path) {
  const dir = resolve(path)
  await directory(dir)
  const files = (await readdir(dir)).filter(name => name.endsWith('.json')).sort()
  requireThat(files.length > 0 && files.length <= 400, 'Expected 1–400 JSON receipts in a case directory')
  const records = []
  let bytes = 0
  for (const name of files) {
    requireThat(/^(before|clean|upgrade|rebuild)\.[1-9]\d{0,2}\.json$/.test(name), 'Unexpected JSON file in case directory')
    const file = join(dir, name)
    bytes += (await lstat(file)).size
    requireThat(bytes <= 16 * 1024 * 1024, 'Case exceeds 16 MiB')
    const raw = await loadJSON(file)
    requireThat(raw?.schema === 1, `Unsupported receipt in ${name}`)
    const record = receipt(raw)
    requireThat(filename(record) === name, `Receipt does not match its filename: ${name}`)
    records.push(record)
  }
  return records
}

export async function caseNames(path) {
  await directory(path)
  const entries = await readdir(path, { withFileTypes: true })
  const names = entries.filter(e => !e.name.startsWith('.') && (e.isDirectory() || e.isSymbolicLink()))
    .map(e => label(e.name, 'case directory')).sort()
  requireThat(names.length > 0 && names.length <= 100, 'Expected 1–100 case directories')
  return names
}
