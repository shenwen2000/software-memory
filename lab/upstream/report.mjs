import { parseArgs } from 'node:util'
import { readExperiment } from './assess.mjs'

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    'min-rounds': { type: 'string', default: '1' }, json: { type: 'boolean' },
    only: { type: 'string' }, mode: { type: 'string' }, 'save-repeat': { type: 'boolean' }
  } })
  if (positionals.length !== 1 || !/^(?:[1-9]|10)$/.test(values['min-rounds'])) {
    throw new Error('Expected <directory> [--min-rounds 1..10] [--only project] [--mode source|release|all] [--json] [--save-repeat]')
  }
  const rows = await readExperiment(positionals[0], { ...values, saveRepeat: values['save-repeat'], minRounds: Number(values['min-rounds']) })
  if (values.json) console.log(JSON.stringify(rows, null, 2))
  else {
    console.log(rows[0].runtime, '· rounds per case', rows[0].rounds)
    console.log('Case                       Fresh   In place   Rebuild   Repeat')
    for (const row of rows) {
      const status = flag => flag ? 'pass' : 'FAIL'
      console.log(row.id.padEnd(26), status(row.fresh), '  ', status(row.inPlace), '     ',
        status(row.rebuild), '    ', status(row.repeat))
    }
    console.log('Repeat runs the original sequence from scratch with the candidate.')
    if (rows.some(r => r.probes)) console.log('Use --json to inspect the separate one-round metadata probes.')
  }
  process.exitCode = rows.some(row => row.exitCode === 1) ? 1 : 0
} catch (error) {
  console.error('Inconclusive —', error.message)
  process.exitCode = 2
}
