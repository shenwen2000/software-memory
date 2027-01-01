#!/usr/bin/env node
import { basename, dirname, join, resolve } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { caseNames, loadCase, loadJSON, parseJSON, readReports, saveCase, saveReceipt, validateCheckName } from './src/evidence.mjs'
import { evaluate } from './src/evaluate.mjs'
import { render } from './src/render.mjs'

const examples = fileURLToPath(new URL('./examples/', import.meta.url))
const help = `Software Memory 0.2

Commands that look harmless
  node memory.mjs quiz [--answers]
  node memory.mjs scan <folder> [--format text|json]

  quiz: guess which commands run a folder's code, then watch them run on this computer.
        Uses a temporary folder and no network. --answers shows the results without asking.
  scan: list the commands that would run this folder's own code. Reads files, executes nothing.
        0 finished, 2 some files could not be read.
  --lang zh|en  Follows the system language, otherwise English

Local upgrade checks
  node memory.mjs demo [migration]
  node memory.mjs compare <reports-dir> --from <old> --to <new> [--save <new-case-dir>]
  node memory.mjs capture <case-dir> <lane> --version <id> [--from <id>] --input <report.json|->
  node memory.mjs verify <case-dir>
  node memory.mjs history <cases-dir>

Capture one result per lane and round. No command in an input file is executed.
  before    Old release with the failure or the original working behavior
  clean     New release with a fresh project
  upgrade   New release on the affected project (requires --from)
  rebuild   Optional rebuild on the affected project (requires --from)
  repeat    Optional full sequence from scratch using only the new release

  compare: read before.json, clean.json, upgrade.json and optional rebuild.json
           and repeat.json from the same directory. Use lane.2.json for round 2.
  capture: --round N  Append another observation without replacing the first
  reports: --min-rounds N  --format text|summary|markdown|json|html  --out <new-file>
  html: --lang zh|en  Chinese by default, English on request
  compare/verify/history: --require-repeat  Treat absent repeat evidence as inconclusive
                  --require-check <test name>  Require this assertion by exact name (repeatable)
                  --expect recovery|preserved  Default recovery needs a failing baseline
  compare/verify/history: 0 passed, 1 confirmed problem, 2 inconclusive or invalid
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

function caseName(dir) {
  const name = basename(resolve(dir))
  if (!name || /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(name)) throw new Error('Invalid case directory name')
  return name
}

async function looks(mode, args) {
  const { positionals, values } = parseArgs({ args, allowPositionals: true, options: mode === 'quiz'
    ? { lang: string, answers: { type: 'boolean' } } : { lang: string, format: string } })
  const chinese = Intl.DateTimeFormat().resolvedOptions().locale.startsWith('zh')
  const lang = values.lang ?? (chinese ? 'zh' : 'en')
  if (!['zh', 'en'].includes(lang)) throw new Error('Use --lang zh or --lang en')
  if (positionals.length !== (mode === 'quiz' ? 0 : 1)) throw new Error(mode === 'quiz' ? 'quiz takes no arguments. See --help.' : 'Expected one folder. See --help.')
  if (mode === 'quiz') {
    if (values.lang === undefined && lang === 'en') console.log('\n  中文：node memory.mjs quiz --lang zh')
    const { code } = await (await import('./src/quiz.mjs')).quiz({ lang, answers: values.answers })
    if (code === 0) console.log(`  ${lang === 'zh' ? '查一个真实的文件夹：node memory.mjs scan <文件夹>' : 'Check a real folder: node memory.mjs scan <folder>'}\n`)
    return code
  }
  const format = values.format ?? 'text'
  if (!['text', 'json'].includes(format)) throw new Error('Expected --format text or json')
  const { scan, renderScan } = await import('./src/scan.mjs')
  const result = scan(positionals[0])
  console.log(format === 'json' ? JSON.stringify(result, null, 2)
    : renderScan(result, lang, process.stdout.isTTY && !process.env.NO_COLOR))
  return result.unread.length ? 2 : 0
}

async function inspect(dir, options) {
  const name = caseName(dir)
  try {
    return { name, ...evaluate(await loadCase(dir), options) }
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
  if (mode === 'quiz' || mode === 'scan') return looks(mode, args)
  if (!['capture', 'compare', 'verify', 'history', 'demo'].includes(mode)) throw new Error('Unknown command. See --help.')
  const { positionals, values } = parseArgs({ args, allowPositionals: true, options: mode === 'capture'
    ? { input: string, version: string, from: string, round: string }
    : { format: string, 'min-rounds': string, out: string, lang: string,
      ...(mode === 'compare' ? { from: string, to: string, save: string } : {}),
      ...(mode === 'demo' ? {} : { 'require-repeat': { type: 'boolean' },
        'require-check': { type: 'string', multiple: true }, expect: string }) } })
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
  const migration = mode === 'demo' && positionals[0] === 'migration'
  if (positionals.length !== (mode === 'demo' && !migration ? 0 : 1)) throw new Error('Check the directory argument. See --help.')
  const format = values.format ?? (mode === 'demo' ? 'summary' : 'text')
  if (!['text', 'summary', 'json', 'markdown', 'html'].includes(format)) throw new Error('Expected text, summary, markdown, json or html')
  if (values.lang !== undefined && (format !== 'html' || !['zh', 'en'].includes(values.lang))) {
    throw new Error('Use --lang zh or --lang en with --format html')
  }
  const minRounds = positiveNumber(values['min-rounds'])
  const expect = values.expect ?? 'recovery'
  if (!['recovery', 'preserved'].includes(expect)) throw new Error('Expected --expect recovery or preserved')
  const requireChecks = (values['require-check'] ?? []).map(validateCheckName)
  const options = { minRounds, requireRepeat: values['require-repeat'], expect, requireChecks }
  const cases = []
  if (mode === 'compare') {
    const [dir] = positionals
    const name = caseName(dir)
    const records = await readReports(dir, values.from, values.to)
    if (values.out !== undefined && (!values.out || [dir, values.save].filter(Boolean).some(p =>
      resolve(p) === dirname(resolve(values.out)) && values.out.toLowerCase().endsWith('.json')))) {
      throw new Error('Choose a report file outside the input and saved JSON directories')
    }
    cases.push({ name, ...evaluate(records, options) })
    if (values.save !== undefined) await saveCase(values.save, records)
  } else if (migration) {
    const host = process.platform === 'linux' ? 'linux-x64' : 'win32-x64'
    const root = fileURLToPath(new URL('./lab/migrations/mom/recordings/' + host + '/', import.meta.url))
    for (const path of ['direct/v050-to-v070', 'direct/v050-to-fix', 'recovery/v050-via-v070-to-fix',
      'direct/v060-to-v070', 'direct/v060-to-fix']) {
      cases.push(await inspect(join(root, path), { minRounds: Math.max(3, minRounds), requireRepeat: true,
        expect: path.startsWith('direct/') ? 'preserved' : 'recovery' }))
    }
  } else {
    const root = mode === 'demo' ? examples : positionals[0]
    const dirs = mode === 'verify' ? [root] : (await caseNames(root)).map(name => join(root, name))
    for (const dir of dirs) cases.push(await inspect(dir, options))
  }
  const blocked = cases.some(r => r.exitCode === 1)
  const pending = cases.some(r => r.exitCode === 2)
  // The tutorial deliberately includes a failing candidate. Never use it as a release gate.
  const exitCode = blocked && mode !== 'demo' ? 1 : pending ? 2 : 0
  const report = { mode, ...(migration ? { example: 'migration' } : {}), cases, exitCode }
  const text = format === 'html' ? (await import('./src/html.mjs')).htmlReport({ ...report, lang: values.lang }) : render(report, format)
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
