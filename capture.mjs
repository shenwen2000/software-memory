// Native node:test reporter. It never launches a process, loads user modules,
// serializes assertion payloads or includes stack traces in the report.
import { createHash } from 'node:crypto'
import { readFile, lstat } from 'node:fs/promises'
import { basename } from 'node:path'
import { sanitizeReport } from './src/evidence.mjs'

const digest = value => createHash('sha256').update(value).digest('hex')
const invalid = reason => ({ status: 'error', reason })

function failure(error) {
  const cause = error?.cause
  if (cause?.code !== 'ERR_ASSERTION' || typeof cause.message !== 'string') {
    return invalid('runner-or-setup-error')
  }
  // A short custom message alone does not distinguish two different failures.
  // Accept only simple values; complex objects or unprintable data are ambiguous.
  const inputs = [cause.operator, cause.message, cause.expected, cause.actual]
  if (inputs.some(v => v !== null && !['boolean', 'undefined', 'string', 'number'].includes(typeof v))) {
    return invalid('unsupported-assertion-payload')
  }
  const signal = inputs.map(v => [typeof v, Object.is(v, -0) ? '-0' : String(v)])
  return { status: 'fail', signature: 'assert-' + digest(JSON.stringify(signal)) }
}

async function sourceId(files) {
  const parts = []
  for (const file of files) {
    const stat = await lstat(file)
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024) throw new Error('Expected a regular test file up to 2 MiB')
    parts.push(digest(await readFile(file)))
  }
  return 'node:test/' + digest(parts.sort().join(','))
}

export default async function * capture(stream) {
  const tests = []
  const parents = []
  const files = new Set()
  let summary
  for await (const { type, data } of stream) {
    if (type === 'test:summary' && !data.file) summary = data
    if (type === 'test:start') {
      parents.length = data.nesting
      if (data.nesting && parents[data.nesting - 1]) parents[data.nesting - 1].hasChild = true
      parents.push({ name: data.name })
      continue
    }
    if (type !== 'test:pass' && type !== 'test:fail') continue
    const parent = parents[data.nesting]
    const aggregate = data.details?.type === 'suite' || parent?.hasChild
    const failed = type === 'test:fail'
    if (aggregate && !data.skip && !data.todo &&
        (!failed || data.details?.error?.failureType === 'subtestsFailed')) continue

    const name = [...parents.slice(0, data.nesting).map(p => p.name),
      data.name === data.file ? basename(data.name) : data.name].join(' / ')
    if (data.file) files.add(data.file)
    let observation
    if (data.skip || data.todo) observation = { status: 'skip', reason: data.skip ? 'skipped' : 'todo' }
    else if (!data.file) observation = invalid('missing-test-source')
    else if (failed) observation = failure(data.details?.error)
    else observation = { status: 'pass' }
    tests.push({ name, ...observation })
  }
  if (summary?.success === false && !tests.some(t => ['error', 'fail'].includes(t.status))) {
    tests.push({ name: 'Node test process', ...invalid('unsuccessful-run') })
  }
  const report = sanitizeReport({
    source: await sourceId(files),
    runtime: `node ${process.versions.node} · ${process.platform}-${process.arch}`,
    tests
  })
  yield JSON.stringify(report) + '\n'
}
