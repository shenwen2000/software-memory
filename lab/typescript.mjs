// This is an example consumer, not part of the CLI. It invokes a fixed native test suite.
import { spawnSync } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { parseJSON, saveReceipt } from '../src/evidence.mjs'

const project = fileURLToPath(new URL('../', import.meta.url))
const version = '5.9.3'

async function main() {
  const { values } = parseArgs({ options: {
    rounds: { type: 'string', default: '1' }, out: { type: 'string' }
  } })
  if (!/^(?:[1-9]|10)$/.test(values.rounds)) throw new Error('--rounds must be 1–10')
  const meta = new URL('./node_modules/typescript/package.json', import.meta.url)
  if (JSON.parse(await readFile(meta, 'utf8')).version !== version) throw new Error('Expected TypeScript ' + version)
  const dir = resolve(values.out || resolve(project, 'lab/.runs/ts-' + Date.now()))
  await mkdir(dirname(dir), { recursive: true })
  await mkdir(dir)
  console.log('TypeScript same-version recovery control · ' + dir)
  for (let round = 1; round <= Number(values.rounds); round++) {
    for (const lane of ['before', 'clean', 'upgrade', 'rebuild']) {
      const r = spawnSync(process.execPath, [
        '--test', '--test-reporter=./capture.mjs', './lab/typescript.check.mjs'
      ], { cwd: project, env: { ...process.env, MEMORY_TS_LANE: lane }, encoding: 'utf8',
        windowsHide: true, timeout: 180000, shell: false })
      if (r.error || ![0, 1].includes(r.status)) throw new Error('Test process failed')
      const report = parseJSON(r.stdout)
      if (report.tests.length !== 2 || report.tests.some(t => ['error', 'skip'].includes(t.status)) ||
          report.tests.some(t => t.status === 'fail') !== (r.status === 1)) {
        throw new Error('Review the compiler and test harness before collecting evidence')
      }
      await saveReceipt(dir, {
        lane, round, version,
        ...(['upgrade', 'rebuild'].includes(lane) ? { from: version } : {}), report
      })
      console.log(`Round ${round}  ${lane.padEnd(8)}  node --test exit ${r.status}`)
    }
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 2 })
