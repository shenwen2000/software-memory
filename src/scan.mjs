// Read-only. Finds the places where a folder hooks its own code into commands that look
// harmless. Nothing in the folder is executed. Every rule here is checked against the real
// tool in lab/looks/live.test.mjs, with a control that must stay quiet.
//
// The folder may come from a stranger, so reading it has to stay cheap whatever it contains.
// Patterns stop at the next delimiter instead of searching to the end of the file.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

const maxBytes = 2 * 1024 * 1024
const clean = value => String(value).replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ').trim()
export const short = value => { const s = clean(value); return s.length > 72 ? s.slice(0, 71) + '…' : s }
const own = (value, key) => value !== null && typeof value === 'object' && Object.hasOwn(value, key) ? value[key] : undefined

// Everything the rules need from a folder. `scanFiles` also takes such an object from another
// program, for example one that reads a Git commit without writing it to disk. Paths arrive
// the way the settings files spell them, such as ./tools/yarn.js.
function onDisk(dir) {
  return {
    names: readdirSync(dir),
    // null when there is no such file. Throws when it is there but should not be read.
    text(path) {
      try {
        const info = statSync(join(dir, path))
        // A pipe or device could block forever. A huge file is not a real settings file.
        if (!info.isFile() || info.size > maxBytes) throw new Error('Not a settings file')
        return readFileSync(join(dir, path), 'utf8')
      } catch (error) {
        if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null
        throw error
      }
    },
    has: path => existsSync(join(dir, path)),
    // Git skips a hook without the execute permission. Windows has no such permission.
    runnable(path) {
      const info = statSync(join(dir, path), { throwIfNoEntry: false })
      return Boolean(info?.isFile() && (process.platform === 'win32' || info.mode & 0o111))
    }
  }
}

function open(files) {
  const unread = []
  const cache = new Map()
  function read(name) {
    if (cache.has(name)) return cache.get(name)
    let text = null
    try { text = files.text(name)?.replace(/^\uFEFF/, '') ?? null } catch { unread.push(name) }
    cache.set(name, text)
    return text
  }
  function json(name) {
    const text = read(name)
    if (text === null) return
    try { return JSON.parse(text) } catch { if (!unread.includes(name)) unread.push(name) }
  }
  // A list this long is not a real project. Look at the start and say that it was not finished.
  function few(list, name) {
    if (list.length > 50 && !unread.includes(name)) unread.push(name)
    return list.slice(0, 50)
  }
  return { names: files.names, has: files.has, runnable: files.runnable, unread, read, json, few }
}

const at = (text, index) => text.slice(0, index).split('\n').length
function find(text, pattern) {
  const match = text?.match(pattern)
  return match && { value: clean(match[1]), line: at(text, match.index + match[0].search(/\S/)) }
}

function npm({ read, json }) {
  const pkg = json('package.json')
  const scripts = own(pkg, 'scripts')
  if (scripts === undefined) return []
  // npm stops before running anything when the project demands another package manager.
  const wanted = [own(own(pkg, 'devEngines'), 'packageManager') ?? []].flat()
  if (wanted.length && !wanted.some(item => own(item, 'name') === 'npm') &&
    ['error', 'download'].includes(own(wanted.at(-1), 'onFail') ?? 'error')) return []
  const text = read('package.json')
  const start = Math.max(0, text.indexOf('"scripts"'))
  const off = /^[ \t]*ignore-scripts[ \t]*(?:=[ \t]*"?true"?[ \t]*)?\r?$/m.test(read('.npmrc') ?? '')
  const list = (command, names, note) => names.filter(name => typeof own(scripts, name) === 'string' && scripts[name].trim()).map(name => {
    const index = text.indexOf(JSON.stringify(name), start)
    return { command, via: name, runs: scripts[name], file: 'package.json', line: index < 0 ? undefined : at(text, index), note }
  })
  return [
    ...(off ? [] : list('npm install --dry-run', ['preinstall', 'install', 'postinstall', 'prepublish', 'preprepare', 'prepare', 'postprepare'])),
    ...(off ? list('npm pack --dry-run', ['prepare'], 'npm-10') : list('npm pack --dry-run', ['prepack', 'prepare', 'postpack']))
  ]
}

function yarn({ read, few, has }) {
  const command = 'yarn --version'
  const hits = []
  for (const [file, pattern] of [
    ['.yarnrc', /^[ \t]*"?yarn-path"?[ \t]+"?([^"\r\n]+)/m],
    ['.yarnrc.yml', /^yarnPath:[ \t]*["']?([^"'\r\n#]+)/m]
  ]) {
    const hit = find(read(file), pattern)
    if (hit && has(hit.value)) hits.push({ command, runs: hit.value, file, line: hit.line })
  }
  const yml = read('.yarnrc.yml') ?? ''
  const block = /^plugins:[^\n]*\n((?:[ \t-][^\n]*(?:\n|$))*)/m.exec(yml)
  for (const item of few([...block?.[1].matchAll(/(?:path:|^[ \t]*-)[ \t]*["']?([^"'\s:]+\.[cm]?js)/gm) ?? []], '.yarnrc.yml')) {
    if (has(item[1])) {
      const start = block.index + block[0].length - block[1].length
      hits.push({ command, runs: item[1], file: '.yarnrc.yml', line: at(yml, start + item.index), note: 'yarn-4' })
    }
  }
  return hits
}

function pnpm({ names, read, has }) {
  const command = 'pnpm list'
  const hits = ['.pnpmfile.mjs', '.pnpmfile.cjs'].filter(name => names.includes(name)).slice(0, 1).map(file => ({ command, runs: file, file }))
  const other = find(read('pnpm-workspace.yaml'), /^pnpmfile:[ \t]*["']?([^"'\r\n#]+)/m)
  if (other && has(other.value)) hits.push({ command, runs: other.value, file: 'pnpm-workspace.yaml', line: other.line })
  return hits
}

const local = value => typeof value === 'string' && /^\.{1,2}[\\/]/.test(value)
function prettier({ names, read, json, few, has }) {
  const command = 'prettier --check .'
  const plugins = (value, file, text) => few([own(value, 'plugins') ?? []].flat().filter(local), file).filter(has)
    .map(runs => ({ command, runs, file, line: at(text, Math.max(0, text.indexOf(runs))) }))
  // Prettier stops at the first settings file it finds, in this order.
  const setting = own(json('package.json'), 'prettier')
  if (setting !== undefined) {
    const text = read('package.json')
    return local(setting) && has(setting)
      ? [{ command, runs: setting, file: 'package.json', line: at(text, Math.max(0, text.indexOf(setting))) }]
      : plugins(setting, 'package.json', text)
  }
  if (names.includes('package.yaml')) return []
  for (const file of ['.prettierrc', '.prettierrc.json', '.prettierrc.yaml', '.prettierrc.yml', '.prettierrc.json5']) {
    if (!names.includes(file)) continue
    const text = read(file) ?? ''
    let value
    try { value = JSON.parse(text) } catch {
      const block = /^plugins:[ \t]*(\[[^\][]*\]|(?:\r?\n[ \t]*-[^\n]*)+)/m.exec(text)?.[1] ?? ''
      value = { plugins: [...block.matchAll(/["'\s[,-](\.{1,2}\/[^"'\s,\]]+)/g)].map(match => match[1]) }
    }
    return plugins(value, file, text)
  }
  const file = ['.prettierrc', 'prettier.config'].flatMap(stem => ['js', 'ts', 'mjs', 'mts', 'cjs', 'cts'].map(end => `${stem}.${end}`))
    .find(name => names.includes(name))
  return file ? [{ command, runs: file, file, note: /ts$/.test(file) ? 'typescript' : undefined }] : []
}

function eslint({ names }) {
  const file = ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'].map(end => 'eslint.config.' + end).find(name => names.includes(name))
  return file ? [{ command: 'eslint .', runs: file, file, note: /ts$/.test(file) ? 'jiti' : undefined }] : []
}

function pip({ names, read }) {
  const command = 'pip install --dry-run .'
  const project = read('pyproject.toml')
  const inside = find(project, /^[ \t]*(backend-path[ \t]*=[ \t]*\[[^\][]*\])/m)
  if (inside) return [{ command, runs: inside.value, file: 'pyproject.toml', line: inside.line }]
  const backend = find(project, /^[ \t]*build-backend[ \t]*=[ \t]*["']([^"']+)/m)
  return names.includes('setup.py') && (!backend || backend.value.startsWith('setuptools'))
    ? [{ command, runs: 'setup.py', file: 'setup.py' }] : []
}

// Targets that really ran during `dotnet list package` with .NET SDK 10.0.405. Hooks on
// Build or Publish are common in normal projects and do not run here.
const restoring = /^(Restore|CollectPackageReferences|CollectPackageDownloads|CollectFrameworkReferences|CollectCentralPackageVersions|CollectNuGetAuditSuppressions|(Collect|Add)PrunePackageReferences|ProcessFrameworkReferences|ApplyImplicitVersions|CheckForImplicitPackageReferenceOverrides|IncludeTargetingPackReference|AddWindowsSdkKnownFrameworkReferences|PrepRestoreForStoreProjects|_(LoadRestoreGraphEntryPoints|FilterRestoreGraphProjectInputItems|IsProjectRestoreSupported|GetAllRestoreProjectPathItems|Generate(Restore|ProjectRestoreGraph)\w*|GenerateDotnetCliToolReferenceSpecs|GetRestore\w+|CollectRestoreInputs|CollectTargetFrameworkForTelemetry|CheckFor(Unsupported|Missing|Eol|NotRecommended|Language|Obsolete)\w+|NormalizeTargetPlatformVersion|ComputeToolPackInputsToProcessFrameworkReferences|CheckMicrosoftNetCompilersToolsetFrameworkPackageReference))$/i
const split = value => (value ?? '').split(';').map(item => item.trim()).filter(Boolean)
const lower = value => value.toLowerCase()

function withoutComments(xml) {
  let out = '', from = 0
  for (;;) {
    const start = xml.indexOf('<!--', from)
    if (start < 0) return out + xml.slice(from)
    const end = xml.indexOf('-->', start)
    // Keep the line breaks so that line numbers stay right.
    out += xml.slice(from, start) + xml.slice(start, end < 0 ? undefined : end + 3).replace(/[^\n]/g, ' ')
    if (end < 0) return out
    from = end + 3
  }
}
function attribute(tag, name) {
  for (const [, key, double, single] of tag.matchAll(/\s([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) if (key === name) return double ?? single
}

// The targets of one project file that run during restore and start a program.
function restoreSteps(source) {
  const xml = withoutComments(source)
  const targets = new Map(), tasks = new Set(['Exec']), first = new Set()
  let current
  for (const { 1: name, 2: rest, index } of xml.matchAll(/<(\/?[\w:.-]+)(?=[\s/>])((?:[^<>"']|"[^"<]*"|'[^'<]*')*)>/g)) {
    if (name === 'Project') for (const item of split(attribute(rest, 'InitialTargets'))) first.add(lower(item))
    else if (name === 'UsingTask') tasks.add(attribute(rest, 'TaskName')?.split('.').at(-1))
    else if (name === 'Target') {
      const target = { name: attribute(rest, 'Name') ?? '', needs: split(attribute(rest, 'DependsOnTargets')), steps: [], index,
        hooks: [...split(attribute(rest, 'BeforeTargets')), ...split(attribute(rest, 'AfterTargets'))] }
      // MSBuild ignores case in target names and keeps the last definition.
      targets.set(lower(target.name), target)
      current = rest.trimEnd().endsWith('/') ? undefined : target
    } else if (name === '/Target') current = undefined
    else if (current && name[0] !== '/') current.steps.push([name, rest])
  }
  const queue = [...targets.values()].filter(target => first.has(lower(target.name)) || target.hooks.some(hook => restoring.test(hook)))
  const seen = new Set(), found = []
  for (const target of queue) {
    if (!target || seen.has(target)) continue
    seen.add(target)
    for (const need of target.needs) queue.push(targets.get(lower(need)))
    const step = target.steps.find(([name]) => tasks.has(name))
    if (step) found.push({ via: target.name, runs: attribute(step[1], 'Command') ?? step[0], line: () => at(xml, target.index) })
  }
  return found
}

function dotnet({ names, read, json, few, has }) {
  const text = read('global.json')
  const paths = few([own(own(json('global.json'), 'sdk'), 'paths') ?? []].flat(), 'global.json')
  return [
    ...paths.filter(path => typeof path === 'string' && path !== '$host$' && has(join(path, 'sdk')))
      .map(path => ({ command: 'dotnet --version', runs: path, file: 'global.json', line: () => at(text, Math.max(0, text.indexOf(JSON.stringify(path)))) })),
    // Without a project or solution here, dotnet list package stops before it reads anything.
    ...few(names.some(name => /\.(\w*proj|slnx?)$/i.test(name))
      ? names.filter(name => /\.(cs|fs|vb)proj$|^Directory\.Build\.(props|targets)$/i.test(name)) : [], '*.csproj')
      .flatMap(file => restoreSteps(read(file) ?? '').map(step => ({ command: 'dotnet list package', file, ...step })))
  ]
}

const gitKeys = {
  'core.fsmonitor': 'git status', 'filter.*.clean': 'git status', 'filter.*.process': 'git status',
  'diff.external': 'git diff', 'diff.*.textconv': 'git diff', 'diff.*.command': 'git diff'
}
function git({ read, few, runnable }) {
  const hits = []
  // The settings can pull in further files, and those can name programs too.
  const files = ['.git/config']
  for (const file of files) {
    let section = ''
    for (const [i, raw] of (read(file) ?? '').split(/\r?\n/).entries()) {
      const head = /^\s*\[\s*([\w.-]+)(?:\s+"((?:[^"\\]|\\.)*)")?\s*\](.*)$/.exec(raw)
      if (head) {
        const [name, ...rest] = head[1].toLowerCase().split('.')
        section = name + (rest.length || head[2] !== undefined ? '.*' : '')
      }
      const entry = /^\s*([A-Za-z][\w-]*)\s*=\s*(.*)$/.exec(head ? head[3] : raw)
      if (!entry) continue
      const key = `${section}.${entry[1].toLowerCase()}`, value = entry[2].trim()
      if (/^include(if\.\*)?\.path$/.test(key)) {
        const other = join(dirname(file), value.replace(/^"|"$/g, '')).replaceAll('\\', '/')
        if (!files.includes(other) && files.length <= 50) files.push(other)
        continue
      }
      // true means the monitor built into git. Git LFS is a program the user installed.
      if (!gitKeys[key] || !value || /^"?(true|false|yes|no|on|off|0|1)?"?\s*([;#].*)?$/i.test(value) || /^"?git[- ]lfs\b/.test(value)) continue
      hits.push({ command: gitKeys[key], via: key.replace('.*', ''), runs: value, file, line: i + 1 })
    }
  }
  few(files, '.git/config')
  const hook = '.git/hooks/post-index-change'
  if (runnable(hook)) hits.push({ command: 'git status', runs: hook, file: hook })
  return hits
}

const rules = [npm, yarn, pnpm, prettier, eslint, pip, dotnet, git]
const most = 8

export function scan(path) {
  const dir = resolve(path)
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw new Error('Cannot find this folder')
  const { hits, unread, ...rest } = scanFiles(onDisk(dir))
  return { name: short(basename(dir)) || dir, ...rest, unread: unread.map(short),
    hits: hits.map(({ command, via, runs, file, ...hit }) => ({ command, ...(via ? { via: short(via) } : {}), runs: short(runs), file: short(file), ...hit })) }
}

// The text comes back in full, so that two results can be compared. Use `short` before
// showing it: it can be very long or contain terminal codes.
export function scanFiles(files) {
  const folder = open(files)
  const hits = [], count = {}
  for (const rule of rules) {
    for (const { command, via, runs, file, line, note } of rule(folder)) {
      count[command] = (count[command] ?? 0) + 1
      if (count[command] > most) continue
      const row = typeof line === 'function' ? line() : line
      hits.push({ command, ...(via ? { via } : {}), runs, file, ...(row ? { line: row } : {}), ...(note ? { note } : {}) })
    }
  }
  const more = Object.fromEntries(Object.entries(count).filter(([, n]) => n > most).map(([command, n]) => [command, n - most]))
  return { hits, ...(Object.keys(more).length ? { more } : {}), unread: folder.unread }
}

export const wording = {
  zh: {
    found: '在这个文件夹里打下面的命令，会执行它自己的代码：',
    none: '没找到。',
    every: { 'yarn --version': '以及所有 yarn 命令', 'pnpm list': '以及 pnpm why、pnpm outdated', 'dotnet --version': '以及几乎所有 dotnet 命令' },
    notes: { 'npm-10': 'npm 10 会，npm 11 起不会', 'yarn-4': '只限 yarn 2 以上', jiti: '要装了 jiti', typescript: 'Node 要能直接运行 TypeScript' },
    more: n => `还有 ${n} 处`,
    look: '只想看的话：',
    safe: {
      'npm install --dry-run': '加上 --ignore-scripts',
      'npm pack --dry-run': '加上 --ignore-scripts（npm 11 起有效，npm 10 仍会跑 prepare）',
      'yarn --version': '换到别的文件夹再问版本号',
      'pnpm list': '加上 --ignore-pnpmfile',
      'prettier --check .': '加上 --no-config，但不会用这个项目的格式设置',
      'dotnet --version': '换到别的文件夹再问版本号',
      'git status': '先 git clone --no-local 这个文件夹，在新的那份里看',
      'git diff': '先 git clone --no-local 这个文件夹，在新的那份里看'
    },
    open: '先打开这个文件看清楚',
    normal: '很多正常项目都这样，不代表它有恶意。',
    limits: ['只读了最上层文件夹，没有执行任何东西。', '只认得已经实测过的写法，所以没列出来不等于安全。'],
    unread: names => `这些文件读不了或没查完，相关的命令可能漏掉：${names.join('、')}`
  },
  en: {
    found: 'Typing these in this folder runs its own code:',
    none: 'Nothing found.',
    every: { 'yarn --version': 'and every other yarn command', 'pnpm list': 'and pnpm why, pnpm outdated', 'dotnet --version': 'and almost every dotnet command' },
    notes: { 'npm-10': 'npm 10 does, npm 11 and later do not', 'yarn-4': 'yarn 2 and later only', jiti: 'when jiti is installed', typescript: 'when Node can run TypeScript directly' },
    more: n => `and ${n} more`,
    look: 'To only look: ',
    safe: {
      'npm install --dry-run': 'add --ignore-scripts',
      'npm pack --dry-run': 'add --ignore-scripts (npm 11 and later; npm 10 still runs prepare)',
      'yarn --version': 'ask for the version from another folder',
      'pnpm list': 'add --ignore-pnpmfile',
      'prettier --check .': 'add --no-config, which ignores the project\'s style settings',
      'dotnet --version': 'ask for the version from another folder',
      'git status': 'git clone --no-local this folder and look in the copy',
      'git diff': 'git clone --no-local this folder and look in the copy'
    },
    open: 'open that file and read it first',
    normal: 'Many normal projects do this. It does not mean the folder is malicious.',
    limits: ['This read the top folder only and executed nothing.', 'It knows the patterns we have measured, so an empty list does not mean safe.'],
    unread: names => `Could not read or finish these, so some commands may be missing: ${names.join(', ')}`
  }
}

export function renderScan(result, lang, color = false) {
  const t = wording[lang]
  const paint = code => s => color ? `\x1b[${code}m${s}\x1b[0m` : s
  const bold = paint(1), dim = paint(2), yellow = paint(33), cyan = paint(36)
  const lines = ['', bold(result.name), '']
  const commands = [...new Set(result.hits.map(hit => hit.command))]
  lines.push(commands.length ? t.found : t.none, '')
  for (const command of commands) {
    lines.push(bold(cyan(command)) + (t.every[command] ? dim('   ' + t.every[command]) : ''))
    for (const hit of result.hits.filter(item => item.command === command)) {
      const place = hit.file === hit.runs ? '' : hit.file + (hit.line ? ':' + hit.line : '')
      const note = hit.note && (lang === 'zh' ? `（${t.notes[hit.note]}）` : `(${t.notes[hit.note]})`)
      lines.push('    ' + [hit.via, yellow(hit.runs), place && dim(place), note && dim(note)].filter(Boolean).join('   '))
    }
    if (result.more?.[command]) lines.push('    ' + t.more(result.more[command]))
    lines.push('    ' + dim(t.look + (t.safe[command] ?? t.open)), '')
  }
  if (commands.length) lines.push(dim(t.normal))
  for (const line of t.limits) lines.push(dim(line))
  if (result.unread.length) lines.push(yellow(t.unread(result.unread)))
  return lines.map(line => line && '  ' + line).join('\n') + '\n'
}
