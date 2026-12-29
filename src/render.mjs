const titles = {
  'recovered': 'Recovered',
  'not-fixed': 'Still fails on a new project',
  'still-broken': 'Still broken on existing projects',
  'regression': 'Regression',
  'inconclusive': 'Inconclusive',
  'guard-ok': 'Preserved'
}
const names = { before: 'Old state', clean: 'New project', upgrade: 'In place', rebuild: 'Rebuilt' }

export function summary(result) {
  const unknown = result.checks.filter(c => c.outcome === 'inconclusive').length
  const note = unknown && result.outcome !== 'inconclusive' ? ` · ${unknown} unresolved` : ''
  return titles[result.outcome] + note
}

export function explain(c) {
  if (c.reason) return c.reason
  if (c.rebuildOnly) return 'Only rebuilding worked. In-place recovery failed.'
  if (c.rebuildFailed) return 'In-place recovery worked. Rebuilding failed.'
  return titles[c.outcome]
}

function status(state) {
  const info = state.signature || state.reason
  return info ? `${state.status} (${info})` : state.status
}

function markdownCell(value) {
  return String(value).replace(/[&<>|*_[\]`\\@]/g, char => '&#' + char.codePointAt(0) + ';')
}

function grid(rows, markdown) {
  if (markdown) {
    const cells = rows.map(row => '| ' + row.map(markdownCell).join(' | ') + ' |')
    cells.splice(1, 0, '|' + ' --- |'.repeat(rows[0].length))
    return cells.join('\n')
  }
  const widths = rows[0].map((_, i) => Math.max(...rows.map(row => String(row[i]).length)))
  return rows.map(row => '  ' + row.map((v, i) => String(v).padEnd(widths[i])).join('  ').trimEnd()).join('\n')
}

function human(result, markdown) {
  const escape = markdown ? markdownCell : String
  const lines = [`${markdown ? '## ' : ''}${escape(result.name)} · ${summary(result)}`]
  if (result.source) lines.push(`${escape(result.source.replace(/^(node:test\/[a-f0-9]{12})[a-f0-9]{52}$/, '$1…'))} · ${escape(result.runtime)}`)
  if (result.from && result.to) {
    lines.push(`${escape(result.from)} → ${escape(result.to)} · ${result.rounds} ${result.rounds === 1 ? 'round' : 'rounds'}`)
  }
  for (const reason of result.reasons) lines.push('- ' + escape(reason))
  if (result.checks.length) {
    const rows = [['Check', ...result.lanes.map(l => names[l]), 'Result']]
    const signatures = new Set()
    for (const c of result.checks) {
      rows.push([c.name, ...result.lanes.map(l => c.states[l].status), explain(c)])
      for (const [lane, state] of Object.entries(c.states)) {
        if (state.signature && (lane === 'before' || state.signature !== c.states.before.signature)) {
          signatures.add(`${names[lane]} · ${c.name} · ${status(state).replace(/(assert-[a-f0-9]{12})[a-f0-9]{52}/g, '$1…')}`)
        }
      }
    }
    lines.push(grid(rows, markdown))
    for (const line of signatures) lines.push(escape(line))
  }
  if (result.measurements?.length) {
    const fields = [...new Set(result.measurements.flatMap(m => Object.keys(m.metrics)))]
    if (fields.length) {
      const rows = [['Path', ...fields]]
      for (const lane of result.lanes) {
        const data = result.measurements.filter(m => m.lane === lane)
        rows.push([names[lane], ...fields.map(k =>
          [...new Set(data.map(m => String(m.metrics[k] ?? '—')))].join(', ') || '—')])
      }
      lines.push(grid(rows, markdown))
    }
  }
  return lines.join(markdown ? '\n\n' : '\n')
}

export function render(report, format) {
  if (format === 'json') return JSON.stringify(report, null, 2)
  const markdown = format === 'markdown'
  const heading = report.mode === 'demo'
    ? 'Software Memory · recorded example (no commands executed)'
    : 'Software Memory · saved evidence'
  const intro = [markdown ? '# ' + heading : heading]
  return [...intro, ...report.cases.map(result => human(result, markdown))].join('\n\n')
}
