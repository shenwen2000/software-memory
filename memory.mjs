#!/usr/bin/env node
import { basename, join, resolve } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { caseNames, loadCase, loadJSON, parseJSON, saveReceipt } from './src/evidence.mjs'
import { evaluate } from './src/evaluate.mjs'
import { render } from './src/render.mjs'

const examples = fileURLToPath(new URL('./examples/', import.meta.url))
const help = `Software Memory 0.1 · local recovery checks

  node memory.mjs demo
  node memory.mjs capture <case-dir> <lane> --version <id> [--from <id>] --input <report.json|->
  node memory.mjs verify <case-dir>
  node memory.mjs history <cases-dir>

Capture one result per lane and round. No command in an input file is executed.
  before    Old release with the original failure
  clean     New release with a fresh project
  upgrade   New release on the affected project (requires --from)
  rebuild   Optional rebuild on the affected project (requires --from)

  capture: --round N  Append another observation without replacing the first
  reports: --min-rounds N  --format text|markdown|json|html  --out <new-file>
  verify/history: 0 recovered, 1 confirmed problem, 2 inconclusive or invalid
  demo: built-in observations only, no installations or live tests`

const string = { type: 'string' }

async function input(path) {
  if (!path) throw new Error('Provide --input <report.json> or --input - for stdin')
  if (path !== '-') return loadJSON(path)
  if (process.stdin.isTTY) throw new Error('Expected a piped JSON report')
  const buffers = []
  let length = 0
  for await (const chunk of process.stdin) {
    length += chunk.length
    if (length > 2 * 1024 * 1024) throw new Error('Report exceeds 2 MiB')
    buffers.push(chunk)
  }
  return parseJSON(Buffer.concat(buffers).toString('utf8'))
}

function positiveNumber(s = '1') {
  if (!/^(?:[1-9]\d?|100)$/.test(s)) throw new Error('Round count must be 1–100')
  return Number(s)
}

async function inspect(dir, minRounds) {
  const name = basename(resolve(dir))
  if (!name || /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(name)) throw new Error('Invalid case directory name')
  try {
    return { name, ...evaluate(await loadCase(dir), { minRounds }) }
  } catch (error) {
    const message = error.code ? 'Cannot read case (' + error.code + ')' : error.message
    return { name, exitCode: 2, outcome: 'inconclusive', checks: [], reasons: [message] }
  }
}

async function main([mode, ...args]) {
  if (!mode || mode === 'help' || mode === '--help' || mode === '-h') {
    console.log(help)
    return 0
  }
  if (!['capture', 'verify', 'history', 'demo'].includes(mode)) throw new Error('Unknown command. See --help.')
  const { positionals, values } = parseArgs({ args, allowPositionals: true, options: mode === 'capture'
    ? { input: string, version: string, from: string, round: string }
    : { format: string, 'min-rounds': string, out: string } })
  if (mode === 'capture') {
    if (positionals.length !== 2) throw new Error('Expected a case directory and lane. See --help.')
    const [dir, lane] = positionals
    const name = await saveReceipt(dir, {
      lane, version: values.version, from: values.from, round: positiveNumber(values.round),
      report: await input(values.input)
    })
    console.log('Saved ' + name)
    return 0
  }
  if (positionals.length !== (mode === 'demo' ? 0 : 1)) throw new Error('Check the directory argument. See --help.')
  const format = values.format ?? 'text'
  if (!['text', 'json', 'markdown', 'html'].includes(format)) throw new Error('Format must be text, markdown, json or html')
  const minRounds = positiveNumber(values['min-rounds'])
  const root = mode === 'demo' ? examples : positionals[0]
  const dirs = mode === 'verify' ? [root] : (await caseNames(root)).map(name => join(root, name))
  const cases = []
  for (const dir of dirs) cases.push(await inspect(dir, minRounds))
  const blocked = cases.some(r => r.exitCode === 1)
  const pending = cases.some(r => r.exitCode === 2)
  // The tutorial deliberately includes a failing candidate. Never use it as a release gate.
  const exitCode = blocked && mode !== 'demo' ? 1 : pending ? 2 : 0
  const report = { mode, cases, exitCode }
  const text = format === 'html' ? (await import('./src/html.mjs')).htmlReport(report) : render(report, format)
  if (values.out !== undefined) {
    if (!values.out) throw new Error('Expected a new output file')
    await writeFile(values.out, text + '\n', { flag: 'wx', mode: 0o600 })
    console.error('Saved ' + format + ' report.')
  } else console.log(text)
  return exitCode
}

main(process.argv.slice(2)).then(code => { process.exitCode = code }).catch(error => {
  console.error('memory: ' + error.message.replace(/[\p{Cc}\p{Cf}]/gu, ' '))
  process.exitCode = 2
})
