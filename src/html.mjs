import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('./report.css', import.meta.url), 'utf8')
const pathNames = { before: '原始现场', clean: '全新项目', upgrade: '原地恢复', rebuild: '重建后' }
const meanings = {
  recovered: ['已恢复', '新项目和原有项目均通过检查。'],
  'still-broken': ['未恢复', '新项目可以使用，原有项目仍出现相同故障。'],
  'not-fixed': ['故障仍在', '新项目也出现了原有故障。'],
  regression: ['出现回归', '原本通过的检查在候选版本中失败。'],
  inconclusive: ['待确认', '现有记录不足以确认是否恢复。']
}
const state = { pass: '通过', fail: '失败', skip: '跳过', missing: '缺记录', mixed: '不稳定', error: '异常' }
const labels = {
  platformEntries: '平台包条目', hasHostPackage: '包含本机包', installExit: '安装退出码',
  ciExit: 'npm ci 退出码', launchExit: '启动退出码', entriesBefore: '升级前条目'
}
const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')

function details(c) {
  if (c.outcome === 'still-broken') {
    const failed = c.checks.filter(t => t.outcome === 'still-broken')
    if (failed.every(t => t.rebuildOnly)) return ['仅重建有效', '原地恢复仍然失败，重建后同一项检查可以通过。']
    if (failed.every(t => t.rebuildFailed)) return ['重建失败', '原地恢复成功，但重建后再次出现了原有故障。']
    if (failed.some(t => t.rebuildFailed)) return ['部分路径失败', '已有项目在部分操作下仍会出现相同故障。']
  }
  return meanings[c.outcome]
}

const tone = c => c.exitCode === 0 ? 'pass' : c.exitCode === 1 ? 'fail' : 'unknown'
function checks(c) {
  if (!c.checks.length) return ''
  const heads = c.lanes.map(l => `<th scope="col">${pathNames[l]}</th>`).join('')
  const rows = c.checks.map(t => {
    const cells = c.lanes.map(l => {
      const value = t.states[l].status
      if (l === 'before' && value === 'fail') {
        return '<td data-label="原始现场"><span class="badge repro">已复现</span></td>'
      }
      return `<td data-label="${pathNames[l]}"><span class="badge ${value}">${state[value]}</span></td>`
    }).join('')
    const type = t.outcome === 'guard-ok' ? '对照通过' : t.outcome === 'inconclusive' ? '待确认' :
      t.outcome === 'regression' ? '原有行为改变' : '目标行为'
    return `<tr><th scope="row"><code>${escape(t.name)}</code><small>${type}</small></th>${cells}</tr>`
  }).join('')
  return `<table data-lanes="${c.lanes.length}"><thead><tr><th scope="col">检查项</th>${heads}</tr></thead><tbody>${rows}</tbody></table>`
}

function observations(c) {
  const metrics = c.measurements || []
  const signals = c.checks.flatMap(t => c.lanes.map(l => {
    const v = t.states[l]
    const message = v.signature ?? v.reason ?? (v.status === 'pass' ? null : state[v.status])
    return message ? `<li><b>${pathNames[l]}</b> · ${escape(t.name)} <code>${escape(message)}</code></li>` : ''
  })).join('')
  const body = metrics.map(({ lane, round, metrics: values }) => {
    const fields = Object.entries(values).map(([k, v]) =>
      `<span>${escape(labels[k] ?? k)} <b>${v === true ? '是' : v === false ? '否' : escape(v)}</b></span>`
    ).join('')
    return `<li><b>${pathNames[lane]} · 第 ${round} 轮</b><div class="metrics">${fields}</div></li>`
  }).join('')
  if (!c.source && !signals && !body) return ''
  return `<details><summary>查看运行记录</summary><div class="inside">
    <p>${escape(c.source)} · ${escape(c.runtime)}</p>
    ${signals ? `<ul>${signals}</ul>` : ''}
    ${body ? `<ol>${body}</ol>` : ''}
    </div></details>`
}

function block(c, i) {
  const [title, sentence] = details(c)
  const description = c.from && c.to ? (c.from === c.to ? `同版对照 · ${escape(c.to)}` :
    `${escape(c.from)} → ${escape(c.to)}`) : '记录不完整'
  const issues = [...c.reasons, ...c.checks.filter(x => x.reason).map(x => x.name + ' · ' + x.reason)]
  return `<article id="case-${i + 1}" class="${tone(c)}">
    <header>
      <div><h2>${escape(c.name)}</h2><p>${description}${c.rounds ? ' · ' + c.rounds + ' 轮' : ''}</p></div>
      <strong>${title}</strong>
    </header>
    <p class="conclusion">${sentence}</p>
    ${issues.map(s => `<p class="note">${escape(s)}</p>`).join('')}
    ${checks(c)}
    ${observations(c)}
  </article>`
}

export function htmlReport({ mode, cases }) {
  const counts = [0, 1, 2].map(code => cases.filter(c => c.exitCode === code).length)
  const nav = cases.map((c, i) => `<a class="${tone(c)}" href="#case-${i + 1}">
    <span>${escape(c.name)}</span><b>${details(c)[0]}</b></a>`).join('')
  return `<!doctype html>
<html lang="zh-Hans">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>恢复验收报告 · Software Memory</title>
  <style>${css}</style>
</head>
<body>
<div class="page">
  <div class="brand"><svg viewBox="0 0 32 32" width="29" height="29" fill="none" aria-hidden="true">
    <path d="M6 8h20M6 16h20M6 24h20" stroke="currentColor" stroke-width="2.6"/>
    <circle cx="12" cy="8" r="4"/><circle cx="21" cy="16" r="4"/><circle cx="12" cy="24" r="4"/>
  </svg> Software Memory <span>${mode === 'demo' ? '演示记录' : '本地记录'}</span></div>
  <div class="heading">
    <h1>恢复验收报告</h1>
    <div class="totals"><span>已恢复 <b>${counts[0]}</b></span><span>有问题 <b>${counts[1]}</b></span><span>待确认 <b>${counts[2]}</b></span></div>
  </div>
  <div class="layout">
    <nav aria-label="案例目录"><h2>案例目录</h2>${nav}</nav>
    <main>${cases.map(block).join('')}</main>
  </div>
  <footer>报告根据已保存的测试记录生成。结论只覆盖所列版本、环境和检查项。</footer>
</div>
</body>
</html>`.replace(/[ \t]+$/gm, '')
}
