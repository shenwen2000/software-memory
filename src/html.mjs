import { readFileSync } from 'node:fs'
import { kept, knownMigration, laneVerdict, language, overall, pathTitle, tone } from './report-view.mjs'

const css = readFileSync(new URL('./report.css', import.meta.url), 'utf8')
const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
const icon = (shape, size = 17) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shape}</svg>`
const path = (d, size) => icon(`<path d="${d}"/>`, size)
const icons = {
  pass: path('m5 12 4.5 4.5L19 7'), fail: path('m6 6 12 12M18 6 6 18'), unknown: path('M5 12h14'),
  branch: icon('<circle cx="6" cy="5" r="2.5"/><circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M6 7.5v9M18 9v1a4 4 0 0 1-4 4H9a3 3 0 0 0-3 3"/>'),
  document: path('M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8ZM14 2v6h6M8 13h8M8 17h5', 20),
  moon: path('M20.6 14A9 9 0 0 1 10 3.4a9 9 0 1 0 10.6 10.6Z', 18),
  sun: icon('<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>', 19),
  info: icon('<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.1"/>', 18),
  monitor: path('M4 4h16q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM8 21h8m-4-4v4', 15),
  rounds: path('M3 10a9 9 0 0 1 15-4l2 2m0-5v5h-5M21 14a9 9 0 0 1-15 4l-2-2m0 5v-5h5', 15),
  next: path('m9 6 6 6-6 6', 15), table: path('M3 4h18v16H3zM3 10h18M3 15h18M10 10v10', 15),
  log: path('m4 6 6 6-6 6m9-1h7', 16), help: path('M12 5v14M5 12h14', 16)
}
const mark = `<svg class="mark" viewBox="0 0 34 34" width="32" height="32" fill="none" aria-hidden="true">
 <rect x="1" y="1" width="32" height="32" rx="9" fill="currentColor"/>
 <path d="m8 13 9-5 9 5-9 5-9-5Z" fill="var(--brand)"/><path d="m8 17 9 5 9-5m-18 4 9 5 9-5" stroke="var(--brand)" stroke-width="1.8" stroke-linejoin="round"/></svg>`

function statusChip(c, words) {
  return `<span class="chip ${tone(c)}">${icons[tone(c)]}${words.meaning(overall(c))}</span>`
}

function topBar(demo, words) {
  const { say } = words
  return `<header class="mast"><div class="wrap mast-inner">
    <div class="wordmark">${mark}Software Memory</div>
    <div class="tools">
      <span class="origin"><i></i>${demo ? say('离线示例', 'Offline demo') : say('本地报告', 'Local report')}</span>
      <label class="appearance" title="${say('切换明暗主题', 'Switch theme')}"><input type="checkbox" id="dark" class="sr" aria-label="${say('深色模式', 'Dark theme')}">${icons.moon}${icons.sun}</label>
      <details class="manual"><summary aria-label="${say('如何读这份报告', 'How to read this report')}">${icons.info}<span>${say('说明', 'Guide')}</span></summary>
        <section><h2>${say('如何看这份报告', 'Reading the report')}</h2>
        <p>${say('选择对比路径，再看每项检查在哪一步改变。原地升级使用旧现场，重建从备份或清理后的现场开始，新版重走则再次执行触发问题的操作。', 'Select a path to inspect its checks. Upgrade uses existing state, rebuild uses the recorded repair, and repeat runs the trigger sequence on the candidate.')}</p>
        <p>${say('勾号表示达到了预期。原有故障会在旧版列中显示为失败。未测试和待确认的结果不能证明通过。', 'A check mark means the expected behavior was observed. The old failure appears as a cross. Unknown or untested paths cannot establish a pass.')}</p>
        <p>${say('这是离线快照，切换视图不会运行测试。可用浏览器打印全部路径。', 'This is an offline snapshot. Switching views never runs tests. Print to see all paths.')}</p></section>
      </details>
    </div>
  </div></header>`
}

function routes(root, sub, rows, words) {
  const { say } = words
  const boxes = rows.map(([title, n, d, status, states, pick]) => `<${pick ? `label for="path-${pick}"` : 'div'} class="end ${status}">
    <span class="end-title">${esc(title)}${pick ? icons.next : ''}</span>
    <span class="end-count">${d ? `<b>${n}<small> / ${d}</small></b>` : `<small>${say('未测试', 'Untested')}</small>`}
      <span class="segments" aria-hidden="true">${states.map(s => `<i class="${s}"></i>`).join('')}</span>
    </span>
  </${pick ? 'label' : 'div'}>`).join('')
  return `<div class="diagram">
    <div class="source">${icons.document}<b>${esc(root)}</b><small>${esc(sub)}</small></div>
    <svg class="fork" viewBox="0 0 150 160" preserveAspectRatio="none" fill="none" aria-hidden="true">
      <path d="M0 80H20C70 80 52 36 105 36H150" stroke="var(--${rows[0][3]})"/>
      <path d="M0 80H20C70 80 52 124 105 124H150" stroke="var(--${rows[1][3]})"/>
      <circle cx="22" cy="80" r="4.2" fill="#d6e0e2"/><circle cx="140" cy="36" r="3" fill="var(--${rows[0][3]})"/><circle cx="140" cy="124" r="3" fill="var(--${rows[1][3]})"/>
    </svg>
    <div class="ends">${boxes}</div>
  </div>`
}

function banner(cases, migration, words) {
  const { say } = words
  if (migration && knownMigration(cases)) {
    const bars = c => ['knowledge base expiry', 'language', 'mode', 'autonomy'].map(key =>
      c.checks.find(t => t.name === key + ' retained').states.upgrade.status)
    const plot = routes('config.yaml', say('v0.5.0 原件', 'v0.5.0 original'), [
      [say('直接交给修复版', 'Direct to patch'), kept(cases[1]), 4, 'pass', bars(cases[1]), 2],
      [say('经 v0.7.0 保存', 'Saved by v0.7.0'), kept(cases[2]), 4, 'fail', bars(cases[2]), 3]
    ], words)
    return [say('同一份配置，两条升级路径', 'One file, two upgrade paths'),
      say('中间版本保存后，<br>补丁只读回了 <em>1 项</em>设置', 'After one save, the patch<br>keeps <em>1 of 4</em> settings'),
      say('存盘时丢失了语言、模式和自动化偏好。原始备份仍保留全部四项。', 'Language, mode and autonomy were lost on save. Patching the original backup kept all four values.'), plot]
  }
  const bad = cases.filter(c => c.exitCode === 1)
  const unsure = cases.filter(c => c.exitCode === 2)
  const paths = ['upgrade', cases.some(c => c.lanes?.includes('repeat')) ? 'repeat' :
    cases.some(c => c.lanes?.includes('rebuild')) ? 'rebuild' : 'clean']
  const rows = paths.map(l => {
    const results = cases.map(c => laneVerdict(c, l))
    const success = results.filter(s => s === 'pass').length
    const label = { upgrade: say('原地升级通过', 'Upgrade passed'), repeat: say('新版重走通过', 'Repeat passed'),
      rebuild: say('重建后通过', 'Rebuild passed'), clean: say('全新项目通过', 'Clean passed') }[l]
    return [label, success, results.every(s => s === 'unknown') ? 0 : results.length, results.includes('fail') ? 'fail' :
      results.includes('unknown') ? 'unknown' : 'pass', results.length > 12 ? [] : results]
  })
  const total = cases.length
  const plot = routes(say('测试路径', 'Paths'), say('共 ' + total + ' 条', String(total) + ' total'), rows, words)
  const key = bad[0] ?? unsure[0] ?? cases[0]
  const title = total === 1 ? words.meaning(overall(key)) : bad.length ?
    say(`有 <em>${bad.length} 条</em>路径未通过`, `<em>${bad.length}</em> of ${total} paths failed`) :
    unsure.length ? say(`有 <em>${unsure.length} 条</em>路径待确认`, `<em>${unsure.length}</em> of ${total} paths need evidence`) :
      say('所有已测路径都通过', 'All tested paths passed')
  let body = words.explain(key)
  if (total === 1 && key.outcome === 'recurred' && key.recovery === 'recovered') {
    body = say('旧项目升级后恢复了。同样的操作全部交给新版，问题又出现了。', 'The old project recovered. Starting on the candidate reproduced the original failure.')
  } else if (total > 1 && bad.length) {
    const same = bad.every(c => overall(c) === overall(key))
    const split = bad.length === 2 && bad.some(c => c.repeat === 'pass' && c.recovery === 'still-broken') &&
      bad.some(c => c.repeat === 'recurred' && c.recovery === 'recovered')
    body = split ? say('一条路径只在旧现场失败，另一条只在新版重走时复发。', 'One path failed only on existing state. Another failed only when starting over.') : same ? body : say('从未通过的路径开始，对照全新项目、原地升级和后续操作的结果。', 'Start with a failed path and compare a fresh project with the existing state and follow-up checks.')
  } else if (total > 1 && !unsure.length) {
    body = say('每条路径上的必测项均达到预期。可以在下方核对版本和实际运行数据。', 'Every required check passed. Inspect versions and measured results below.')
  }
  return [say('验证结论', 'Verdict'), title, body, plot]
}

function matrix(c, words) {
  const { say, lanes, states, checkName } = words
  if (!c.checks.length) return ''
  const labels = c.name === 'v050-via-v070-to-fix' && c.source?.startsWith('momhq/mom#58 · ') ?
    say({ ...lanes, before: '存盘后', upgrade: '升级', rebuild: '读备份', repeat: '直接迁移' },
      { ...lanes, before: 'Saved', rebuild: 'Backup', repeat: 'Direct' }) : lanes
  const header = c.lanes.map(l => `<th scope="col">${labels[l]}</th>`).join('')
  const rows = c.checks.map(t => {
    const cells = c.lanes.map(l => {
      const s = t.states[l].status
      const type = ['pass', 'fail'].includes(s) ? s : 'unknown'
      return `<td data-label="${labels[l]}"><span class="flag ${type}" title="${states[s]}">${icons[type]}<span class="sr">${states[s]}</span></span></td>`
    }).join('')
    return `<tr><th scope="row" title="${esc(t.name)}">${esc(checkName(t.name))}</th>${cells}</tr>`
  }).join('')
  return `<table class="matrix" style="--cols:${c.lanes.length}">
    <thead><tr><th scope="col">${say('检查项', 'Check')}</th>${header}</tr></thead><tbody>${rows}</tbody></table>`
}

function observations(c, words) {
  const { say, lanes, states, metric } = words
  const signals = c.checks.flatMap(t => c.lanes.map(l => {
    const v = t.states[l]
    const msg = v.signature ?? v.reason ?? (v.status === 'pass' ? null : states[v.status])
    return msg ? `<li><strong>${lanes[l]}</strong>${esc(t.name)}<code>${esc(msg)}</code></li>` : ''
  })).join('')
  const sorted = [...(c.measurements || [])].sort((a, b) => a.round - b.round || c.lanes.indexOf(a.lane) - c.lanes.indexOf(b.lane))
  const data = sorted.map(({ lane, round, metrics }) => {
    const fields = Object.entries(metrics).map(([k, v]) =>
      `<span>${esc(metric(k))} <b>${typeof v === 'boolean' ? (v ? say('是', 'Yes') : say('否', 'No')) : esc(v)}</b></span>`).join('')
    return `<li><strong>${say('第 ' + round + ' 轮', 'Round ' + round)} · ${lanes[lane]}</strong><div class="metrics">${fields}</div></li>`
  }).join('')
  const metadata = [
    [say('案例', 'Case'), c.name], [say('来源', 'Source'), c.source], [say('环境', 'Runtime'), c.runtime],
    [say('旧版', 'From'), c.from], [say('候选', 'To'), c.to]
  ].filter(([, value]) => value).map(([key, value]) => `<dt>${key}</dt><dd>${esc(value)}</dd>`).join('')
  return `<dl>${metadata}</dl>
    ${c.checks.length ? `<details><summary>${icons.help}${say('原始检查名', 'Original check names')}</summary><ul>${c.checks.map(t => `<li><code>${esc(t.name)}</code></li>`).join('')}</ul></details>` : ''}
    ${signals ? `<h4>${say('失败与异常', 'Failure signals')}</h4><ul>${signals}</ul>` : ''}
    ${data ? `<h4>${say('逐轮指标', 'Measurements')}</h4><ol>${data}</ol>` : ''}`
}

function shortVersion(v) {
  return v?.replace(/^[a-f0-9]{40,64}$/, id => id.slice(0, 8))
}

function panel({ c, i, title, subtitle }, migration, words, only) {
  const { say, meaning } = words
  const issues = [...c.reasons, ...c.checks.filter(x => x.reason).map(x => x.name + ' · ' + x.reason)]
  const special = migration && i === 3 && kept(c, 'rebuild') === 4 && kept(c) === 1 && overall(c) === 'rebuildOnly'
  const heading = migration && i === 3 ? say('旧文件 → v0.7.0 保存 → 修复版', 'Original → v0.7.0 save → Patch') : title
  const explanation = special ? say('从原始备份读取，4 项设置全部恢复。', 'Restoring the original backup recovered all four settings.') : words.explain(c)
  const caption = c.repeat ? `<div class="line-results">
    <span>${c.expect === 'preserved' ? say('原有行为', 'Preservation') : say('恢复检查', 'Recovery')} · <b>${meaning(c.recovery)}</b></span>
    <span>${say('新版重走', 'Repeat')} · <b>${meaning(c.repeat)}</b></span>
  </div>` : ''
  return `<article id="case-${i}" class="panel p${i}" aria-labelledby="title-${i}">
    <div class="panel-heading">
      <div><h3 id="title-${i}">${esc(heading)}</h3>${!migration && subtitle ? `<p class="version">${esc(subtitle)}</p>` : ''}</div>
      ${statusChip(c, words)}
    </div>
    ${only ? '' : `<p class="hint">${esc(explanation)}</p>`}
    ${issues.map(s => `<p class="note">${esc(s)}</p>`).join('')}
    <div class="tabs">
      <input type="radio" class="sr" name="view-${i}" id="matrix-${i}" checked><label for="matrix-${i}">${icons.table}${say('检查结果', 'Checks')}</label>
      <input type="radio" class="sr" name="view-${i}" id="log-${i}"><label for="log-${i}">${icons.log}${say('运行记录', 'Evidence')}</label>
      <section class="checks">${c.checks.length ? matrix(c, words) : `<p class="empty">${say('没有可比较的检查。请核对目录、测试名称和轮次。', 'No comparable checks. Check the directory, test names and trial numbers.')}</p>`}${caption}</section>
      <section class="logs">${observations(c, words)}</section>
    </div>
  </article>`
}

function workspace(cases, migration, words) {
  const { say, meaning } = words
  const items = cases.map((c, idx) => {
    const i = idx + 1
    const title = pathTitle(c, migration, words)
    const n = migration ? kept(c) : null
    const subtitle = migration ? (n === null ? say('数据不足', 'Incomplete') : say('保留 ' + n + ' / 4 项', n + ' / 4 kept')) :
      c.from && c.to ? c.from === c.to ? say('同版重试 · ', 'Retry · ') + shortVersion(c.to)
        : shortVersion(c.from) + ' → ' + shortVersion(c.to) : ''
    const rank = migration && i === 3 && c.exitCode === 1 ? -1 : c.exitCode === 1 ? 0 : c.exitCode === 2 ? 1 : 2
    return { c, i, title, subtitle, rank }
  }).sort((a, b) => a.rank - b.rank)
  const choices = items.map(({ i, c, title, subtitle }, idx) => `<input class="sr choice" type="radio" name="path" id="path-${i}" aria-controls="case-${i}"${idx ? '' : ' checked'}>
    <label class="path-item ${tone(c)}" for="path-${i}"><span class="signal">${icons[tone(c)]}</span>
      <span class="item-body"><b>${esc(title)}</b><small>${migration ? esc(subtitle) + ' · ' : ''}${meaning(overall(c))}</small></span>${icons.next}
    </label>`).join('')
  const sections = items.map(item => panel(item, migration, words, cases.length === 1)).join('')
  const rules = items.map(({ i }) => `.work:has(#path-${i}:checked) .p${i}`).join(',') + '{display:block}'
  const nav = items.length === 1 ? '' : `<nav aria-label="${say('选择一条路径', 'Choose a path')}"><h2>${icons.branch}${say('对比路径', 'Paths')}<small>${items.length}</small></h2><div class="picker">${choices}</div></nav>`
  return { rules, markup: `<div class="work${items.length === 1 ? ' single' : ''}">${nav}<div class="results">${sections}</div></div>` }
}

export function htmlReport({ mode, example, cases, lang = 'zh' }) {
  const words = language(lang)
  const { say } = words
  const demo = mode === 'demo'
  const migration = example === 'migration'
  const title = migration ? say('配置迁移报告', 'Settings migration') : say('升级验证报告', 'Upgrade checks')
  const counts = [0, 1, 2].map(code => cases.filter(c => c.exitCode === code).length)
  const summary = [say('通过', 'Passed'), say('有问题', 'Failed'), say('待确认', 'Inconclusive')].map((state, i) =>
    `<span class="${tone({ exitCode: i })}"><i></i>${state}<b>${counts[i]}</b></span>`).join('')
  const rounds = new Set(cases.map(c => c.rounds))
  const hosts = new Set(cases.map(c => c.runtime?.match(/(?:win32|windows|linux|darwin)(?:-|\/)(?:x64|amd64|arm64)/)?.[0]))
  const runtime = cases[0].runtime?.match(/(?:win32|windows|linux|darwin)(?:-|\/)(?:x64|amd64|arm64)/)?.[0]
  const os = runtime?.replace(/^(win32|windows)/, 'Windows').replace(/^linux/, 'Linux').replace(/^darwin/, 'macOS').replace(/[-/]/, ' ').replace('amd64', 'x64')
  const project = migration ? 'momhq/mom #58' : demo ? 'npm · TypeScript' : cases.length === 1 ? cases[0].name : ''
  const meta = [
    project && icons.branch + esc(project),
    os && hosts.size === 1 && icons.monitor + esc(os),
    rounds.size === 1 && cases[0].rounds && icons.rounds + say('每条路径 ' + cases[0].rounds + ' 轮', 'Rounds per path · ' + cases[0].rounds)
  ].filter(Boolean).map(s => `<span>${s}</span>`).join('')
  const [kicker, headline, text, diagram] = banner(cases, migration, words)
  const view = workspace(cases, migration, words)
  return `<!doctype html>
<html lang="${words.en ? 'en' : 'zh-Hans'}">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} · Software Memory</title>
  <style>${css}
${view.rules}</style>
</head>
<body>
  ${topBar(demo, words)}
  <main class="wrap">
    <div class="headline"><div><h1>${title}</h1><div class="metadata">${meta}</div></div><div class="totals">${summary}</div></div>
    <section class="banner">
      <div class="brief"><div class="kicker">${icons.branch}${kicker}</div><h2>${headline}</h2><p>${esc(text)}</p></div>
      ${diagram}
    </section>
    ${view.markup}
    <footer>Software Memory · ${say('结论仅覆盖所列版本、环境与检查项。', 'Results apply only to the recorded versions, environment and checks.')}</footer>
  </main>
</body>
</html>`.replace(/[ \t]+$/gm, '')
}
