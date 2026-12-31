// Presentation helpers. Verdicts come exclusively from evaluate().
const copy = {
  recovered: ['已恢复', '新项目和已有项目都通过了恢复检查。', 'Recovered', 'Both fresh and existing projects passed the recovery checks.'],
  'still-broken': ['未恢复', '新项目正常，原地升级仍出现相同故障。', 'Still broken', 'A fresh project works. Upgrading the affected project still reproduces the original failure.'],
  'not-fixed': ['全新项目也失败', '全新项目上仍能复现原故障。', 'Fails on fresh state', 'A fresh project still exhibits the original failure.'],
  regression: ['出现回归', '旧版通过的检查在候选版本中失败。', 'Regression', 'A check that passed on the previous release failed on the candidate.'],
  preserved: ['保持正常', '原来正常的行为在所有已测路径上都得到保留。', 'Preserved', 'All previously working checks passed on the tested paths.'],
  recurred: ['再次复发', '用候选版本从头重走完整步骤，复现了原有问题。', 'Recurred', 'Running the full sequence from scratch on the candidate reproduced the original failure.'],
  inconclusive: ['待确认', '证据不足，请检查下方的记录与缺失项。', 'Inconclusive', 'Check the missing or incompatible observations below.'],
  rebuildOnly: ['仅重建有效', '原地升级后仍有故障，按记录中的步骤重建后才通过。', 'Rebuild required', 'The in-place upgrade failed. Rebuilding restored the expected behavior.'],
  rebuildFailed: ['重建失败', '原地恢复成功，重建后出现了原有故障。', 'Rebuild failed', 'An in-place upgrade worked, but the original failure returned on rebuild.'],
  partial: ['部分路径失败', '不同检查在不同恢复路径上失败。', 'Mixed failures', 'Different checks failed on different recovery paths.'],
  pass: ['通过', '', 'Passed', ''],
  'not-tested': ['未测试', '', 'Not tested', '']
}
const labels = {
  'no-console is reported with inline configuration disabled': '禁用行内配置后报告 no-console',
  'autonomy retained': '自动化偏好', 'language retained': '语言', 'mode retained': '模式',
  'knowledge base expiry retained': '知识库过期时间', 'reading leaves input intact': '读取时保留原件',
  'other project inputs preserved': '其余文件不变', 'the restored file is formatted': '恢复的文件按预期格式化',
  'package.json unchanged': 'package.json 不变', 'rollup --version': 'Rollup 正常启动',
  'the TypeScript source is intact': 'TypeScript 源码不变', 'entry point runs after tsc --build': '构建入口可以运行',
  'stylesheets and config unchanged': '样式表及配置不变', 'block-no-empty on b.css line 1': '检测到 b.css 第 1 行的空块',
  'terminal colors retained': '终端颜色保留', 'base palette retained': '基础调色板保留',
  'unrelated directory left alone': '无关目录保留', 'declared wiki selected': '选中已声明的 wiki',
  'an undefined --brand variable is reported': '报告未定义的 --brand'
}
const metrics = {
  platformEntries: '平台包条目', hasHostPackage: '包含本机包', installExit: '安装退出码',
  parsed: '成功读取', settingsKept: '保留设置', inputUnchanged: '原件未改动',
  ciExit: 'npm ci 退出码', launchExit: '启动退出码', entriesBefore: '升级前条目',
  cliExit: 'CLI 退出码', hadCache: '使用旧缓存', targetMet: '符合预期', preserved: '其余输入不变',
  colorsKept: '颜色保留', loads: '加载次数', selected: '选中目录', diagnostics: '诊断条数', ordinaryEditExit: '普通编辑对照退出码'
}

export const tone = c => ['pass', 'fail', 'unknown'][c.exitCode] ?? 'unknown'
export function overall(c) {
  if (c.outcome === 'still-broken') {
    const failed = c.checks.filter(t => t.outcome === 'still-broken')
    if (failed.length && failed.every(t => t.rebuildOnly)) return 'rebuildOnly'
    if (failed.length && failed.every(t => t.rebuildFailed)) return 'rebuildFailed'
    if (failed.some(t => t.rebuildFailed)) return 'partial'
  }
  return c.outcome
}

export function language(lang = 'zh') {
  const en = lang === 'en'
  const say = (zh, english) => en ? english : zh
  const lanes = say({ before: '旧版', clean: '全新', upgrade: '升级', rebuild: '重建', repeat: '重走' },
    { before: 'Before', clean: 'Clean', upgrade: 'Upgrade', rebuild: 'Rebuild', repeat: 'Repeat' })
  const states = say({ pass: '通过', fail: '失败', skip: '跳过', missing: '缺记录', mixed: '不稳定', error: '异常' },
    { pass: 'Passed', fail: 'Failed', skip: 'Skipped', missing: 'Missing', mixed: 'Unstable', error: 'Error' })
  const meaning = key => copy[key]?.[en ? 2 : 0] ?? key
  const explain = c => copy[overall(c)][en ? 3 : 1]
  const metric = key => !en && Object.hasOwn(metrics, key) ? metrics[key] : key
  const checkName = key => !en && Object.hasOwn(labels, key) ? labels[key] : key
  return { say, lanes, states, meaning, explain, metric, checkName, en }
}

const settings = ['language retained', 'mode retained', 'autonomy retained', 'knowledge base expiry retained']
export function kept(c, lane = 'upgrade') {
  const rows = c.measurements?.filter(m => m.lane === lane) ?? []
  const checks = settings.map(name => c.checks.find(t => t.name === name)?.states[lane]?.status)
  if (!rows.length || rows.length !== c.rounds || checks.some(s => !['pass', 'fail'].includes(s))) return null
  const count = checks.filter(s => s === 'pass').length
  return rows.every(m => m.metrics.settingsKept === count && m.metrics.inputUnchanged && m.metrics.parsed) ? count : null
}

// The story is only shown when the recorded facts actually support it.
export function knownMigration(cases) {
  const [old, direct, saved] = cases
  return cases.length === 5 && cases.every(c => c.source?.startsWith('momhq/mom#58 · ') && c.rounds >= 3) &&
    old.outcome === 'regression' && kept(old) === 1 &&
    direct.outcome === 'preserved' && kept(direct) === 4 &&
    overall(saved) === 'rebuildOnly' && kept(saved) === 1 && kept(saved, 'rebuild') === 4 &&
    saved.checks.find(c => c.name === settings[3])?.states.upgrade?.status === 'pass' && saved.repeat === 'pass'
}

export function laneVerdict(c, lane) {
  if (!c.checks.length || !c.lanes?.includes(lane)) return 'unknown'
  const values = c.checks.map(t => t.states[lane]?.status)
  return values.includes('fail') ? 'fail' : values.every(s => s === 'pass') ? 'pass' : 'unknown'
}

export function pathTitle(c, migration, words) {
  const { say } = words
  if (!migration) return c.name
  const titles = {
    'v050-to-v070': 'v0.5.0 → v0.7.0',
    'v050-to-fix': say('v0.5.0 → 修复版', 'v0.5.0 → Patch'),
    'v050-via-v070-to-fix': say('经 v0.7.0 保存', 'Saved by v0.7.0'),
    'v060-to-v070': 'v0.6.0 → v0.7.0',
    'v060-to-fix': say('v0.6.0 → 修复版', 'v0.6.0 → Patch')
  }
  return titles[c.name] ?? c.name
}
