// Plain observations only. Report content can never supply commands to run.
import { lstat, mkdir, open, readdir, readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

export const lanes = ['before', 'clean', 'upgrade', 'rebuild', 'repeat']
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

export function validateCheckName(value) {
  return label(value, 'test name', 512)
}

export function sanitizeReport(raw) {
  const source = label(raw?.source, 'source')
  const runtime = label(raw?.runtime, 'runtime')
  requireThat(Array.isArray(raw.tests) && raw.tests.length <= 5000, 'Invalid tests array')
  const names = new Set()
  const tests = raw.tests.map(item => {
    const name = validateCheckName(item?.name)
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
  requireThat(lanes.includes(lane), 'Expected before, clean, upgrade, rebuild or repeat')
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

async function* jsonInputs(path) {
  const dir = resolve(path)
  await directory(dir)
  const files = (await readdir(dir)).filter(name => name.toLowerCase().endsWith('.json')).sort()
  requireThat(files.length > 0 && files.length <= lanes.length * 100, 'Expected 1–500 JSON receipts in a case directory')
  let bytes = 0
  for (const name of files) {
    const file = join(dir, name)
    bytes += (await lstat(file)).size
    requireThat(bytes <= 16 * 1024 * 1024, 'Case exceeds 16 MiB')
    yield { name, file }
  }
}

export async function loadCase(path) {
  const records = []
  for await (const { name, file } of jsonInputs(path)) {
    requireThat(/^(before|clean|upgrade|rebuild|repeat)\.[1-9]\d{0,2}\.json$/.test(name), 'Unexpected JSON file in case directory')
    const raw = await loadJSON(file)
    requireThat(raw?.schema === 1, `Unsupported receipt in ${name}`)
    const record = receipt(raw)
    requireThat(filename(record) === name, `Receipt does not match its filename: ${name}`)
    records.push(record)
  }
  return records
}

// Batch import is for raw reporter output. A captured receipt already carries
// its own version and lane and must never be relabelled by this command.
export async function readReports(path, from, to) {
  label(from, 'source version (--from)')
  label(to, 'candidate version (--to)')
  const records = []
  const seen = new Set()
  for await (const { name, file } of jsonInputs(path)) {
    const parts = /^(before|clean|upgrade|rebuild|repeat)(?:\.([1-9]\d{0,2}))?\.json$/.exec(name)
    requireThat(parts, 'Expected lane.json or lane.round.json in the reports directory')
    const [, lane, number] = parts
    const raw = await loadJSON(file)
    requireThat(raw && !Object.hasOwn(raw, 'report') && !Object.hasOwn(raw, 'lane'),
      'Expected raw test reports. Use verify for captured receipts.')
    const record = receipt({
      lane, round: Number(number ?? 1), version: lane === 'before' ? from : to,
      ...(['upgrade', 'rebuild'].includes(lane) ? { from } : {}), report: raw
    })
    const id = filename(record)
    requireThat(!seen.has(id), 'Duplicate lane and round in reports directory')
    seen.add(id)
    records.push(record)
  }
  return records
}

export async function saveCase(path, records) {
  requireThat(path, 'Expected a new case directory for --save')
  const target = resolve(path)
  // Refuse to merge a new comparison into a previous run, even if every
  // individual filename is available. No writes until all inputs are read.
  const sizes = records.map(r => Buffer.byteLength(JSON.stringify(r, null, 2)) + 1)
  requireThat(sizes.every(size => size <= maxBytes) && sizes.reduce((a, b) => a + b, 0) <= 16 * 1024 * 1024,
    'Captured case would exceed storage limits')
  await mkdir(dirname(target), { recursive: true })
  await mkdir(target).catch(error => {
    if (error.code === 'EEXIST') throw new Error('Case directory already exists. Use a new --save path.')
    throw error
  })
  for (const record of records) await saveReceipt(target, record)
}

export async function caseNames(path) {
  await directory(path)
  const entries = await readdir(path, { withFileTypes: true })
  const names = entries.filter(e => !e.name.startsWith('.') && (e.isDirectory() || e.isSymbolicLink()))
    .map(e => label(e.name, 'case directory')).sort()
  requireThat(names.length > 0 && names.length <= 100, 'Expected 1–100 case directories')
  return names
}
