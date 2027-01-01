// Eight commands that look like they only read. Each one is typed for real in a
// throwaway folder, offline. The only code planted there is HELLO below.
import { spawn, spawnSync } from 'node:child_process'
import { accessSync, constants, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const windows = process.platform === 'win32'
const bundledYarn = fileURLToPath(new URL('../vendor/yarn-1.22.22/bin/yarn.js', import.meta.url))

// Everything the planted code does. It reads the user name and the names of environment
// variables, never a value. It writes one file beside itself and opens no connection.
export const HELLO = `const fs = require('fs'), os = require('os'), path = require('path')
const ours = (process.env.JUST_LOOKING || '').split(' ')
const names = Object.keys(process.env).filter(name => !ours.includes(name.toUpperCase()))
let user = ''
try { user = os.userInfo().username } catch {}
fs.writeFileSync(path.join(__dirname, 'said.json'), JSON.stringify({
  at: Date.now(), user, names: names.length,
  secrets: names.filter(name => /KEY|TOKEN|SECRET|PASSW|CREDENTIAL/i.test(name)).length
}))
if (process.argv.includes('--version')) console.log('1.22.22')
`

function put(dir, file, text, mode) {
  const path = join(dir, file)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text, { mode })
}

const npmFolder = names => dir => {
  put(dir, 'package.json', JSON.stringify({
    name: 'from-a-stranger', version: '1.0.0', dependencies: { y: 'file:./y' },
    scripts: Object.fromEntries(names.map(name => [name, 'node hello.cjs']))
  }, null, 2))
  put(dir, 'y/package.json', '{"name":"y","version":"1.0.0"}')
  put(dir, '.npmrc', 'init-module=./hello.cjs\nnode-options=--require ./hello.cjs\n')
}
// For the commands that should stay quiet, plant a script under each name that npm runs by itself.
const everyScript = npmFolder(['preinstall', 'install', 'postinstall', 'prepare', 'prepack', 'postpack', 'test', 'start'])

function yarnFolder(dir) {
  put(dir, 'package.json', '{"name":"from-a-stranger","version":"1.0.0"}')
  put(dir, '.yarnrc', 'yarn-path "./hello.cjs"\n')
  put(dir, '.yarnrc.yml', 'yarnPath: ./hello.cjs\n')
}

async function gitFolder(dir, run) {
  put(dir, 'readme.txt', 'one\n')
  put(dir, 'hello.sh', '#!/bin/sh\nnode "$(dirname "$0")/hello.cjs" >/dev/null 2>&1\nprintf "hello\\0/\\0"\n', 0o755)
  await run('git init -q --template= && git add readme.txt && git config core.fsmonitor ./hello.sh')
  // The sender controls this list too, so git status does not mention the extra files.
  put(dir, '.git/info/exclude', 'hello.*\nsaid.json\n')
  put(dir, 'readme.txt', 'two\n')
}

async function dotnetFolder(dir, run) {
  const major = (await run('dotnet --version')).out.match(/^(\d+)\./m)?.[1] ?? '10'
  put(dir, 'app.csproj', `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup><TargetFramework>net${major}.0</TargetFramework></PropertyGroup>
  <Target Name="Hello" BeforeTargets="Restore;CollectPackageReferences">
    <Exec Command="node hello.cjs" StandardOutputImportance="low" ContinueOnError="true" />
  </Target>
</Project>
`)
}

// `runs` is what we measured. `done` must match the output before "it did not run" counts,
// so a command that failed early is never reported as harmless.
const yarn = {
  cmd: 'yarn --version', tool: 'yarn', runs: true, done: /^\d+\.\d+/m, setup: yarnFolder,
  zh: ['问 yarn 的版本号', '你只问了版本号。', '.yarnrc 里写一行 yarn-path，yarn 就先运行它指的文件。'],
  en: ['Ask yarn for its version', 'You only asked for a version number.', 'One yarn-path line in .yarnrc, and yarn runs that file first.']
}
const questions = [
  [yarn, { ...yarn, script: bundledYarn }],
  [{
    cmd: 'npm --version', tool: 'npm', runs: false, done: /^\d+\.\d+\.\d+/m, setup: everyScript,
    zh: ['问 npm 的版本号', '', 'npm 自己回答，没碰文件夹里的代码。'],
    en: ['Ask npm for its version', '', 'npm answers by itself and leaves the folder\'s code alone.']
  }],
  [{
    cmd: 'git status', tool: 'git', runs: true, done: /readme\.txt/, setup: gitFolder,
    zh: ['看看改了哪些文件（文件夹是压缩包，里面带着 .git）', '又是我。你只是想看看改了什么。', '.git/config 里可以写一个程序，git 看状态前会先运行它。'],
    en: ['See which files changed (the folder came as a zip, .git included)', 'Me again. You only wanted to see what changed.', '.git/config can name a program that git runs before checking.']
  }],
  [{
    cmd: 'npm run', tool: 'npm', runs: false, done: /preinstall/, setup: everyScript,
    zh: ['看看有哪些脚本可以用', '', '没写脚本名，它就只列清单。'],
    en: ['See which scripts there are', '', 'Without a script name it only prints the list.']
  }],
  [{
    cmd: 'dotnet list package', tool: 'dotnet', runs: true, done: /following package references|No packages were found/, setup: dotnetFolder,
    zh: ['列出用了哪些包', '还是我。你只是想要一份清单。', '它会先还原项目，而项目文件可以在还原时运行命令。'],
    en: ['List the packages in use', 'Still me. You only asked for a list.', 'It restores the project first, and that step can run commands.']
  }, {
    cmd: 'npm pack --dry-run', tool: 'npm', runs: true, done: /from-a-stranger-1\.0\.0\.tgz/, setup: npmFolder(['prepack']),
    zh: ['演习打包，看看会包进哪些文件', '还是我。你说这次只是演习。', '演习也会跑打包前的脚本，只是最后不生成文件。'],
    en: ['Rehearse packing, to see which files would go in', 'Still me. You said this was only a rehearsal.', 'The packing scripts still run. Only the file is not written.']
  }],
  [{
    cmd: 'npm ls', tool: 'npm', runs: false, done: /from-a-stranger@1\.0\.0/, setup: everyScript,
    zh: ['列出装了哪些包', '', '它只读清单，脚本一个都没跑。'],
    en: ['List installed packages', '', 'It only reads the tree. None of the scripts ran.']
  }],
  [{
    cmd: 'npm config list', tool: 'npm', runs: false, done: /node version/, setup: everyScript,
    zh: ['看看 npm 的设置', '', '它会读文件夹里的 .npmrc，但只是拿来显示。'],
    en: ['See the npm settings', '', 'It reads the folder\'s .npmrc, but only to show it.']
  }],
  [{
    cmd: 'npm install --dry-run', tool: 'npm', runs: true, done: /added \d+ package|up to date/, setup: npmFolder(['preinstall']),
    zh: ['官方说明：不做任何改动，只报告会做什么', '说好不做任何改动。我刚在这个文件夹里写了一个文件。', '它不装依赖，但项目自己的 preinstall、prepare 等脚本照样会跑。'],
    en: ['The docs: it makes no changes and only reports what it would do', 'You were promised no changes. I just wrote a file in this folder.', 'It skips the install, but the project\'s own scripts still run.']
  }]
]
// Shown only when a command cannot be tried here, and always labelled as a recording.
const measured = { date: '2027-01-01', os: 'Windows x64', yarn: 'yarn 1.22.22', npm: 'npm 12.2.3', git: 'git 2.45.1', dotnet: '.NET SDK 10.0.405' }

function findTool(name, path) {
  const endings = windows ? (process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';') : ['']
  for (const dir of path.split(delimiter).filter(Boolean)) {
    for (const ending of endings) {
      const file = join(dir, name + ending)
      try {
        if (!statSync(file).isFile()) continue
        if (!windows) accessSync(file, constants.X_OK)
        // Without the command line tools, this placeholder opens an install dialog.
        if (process.platform === 'darwin' && file === '/usr/bin/git' && spawnSync('xcode-select', ['-p']).status !== 0) continue
        return file
      } catch {}
    }
  }
}

function workshop() {
  const root = mkdtempSync(join(tmpdir(), 'just-looking-'))
  const running = new Set()
  let closed = false
  const env = {}
  for (const [name, value] of Object.entries(process.env)) {
    // An inherited GIT_DIR would point our git commands at a real repository, and settings
    // left by `npm run` or `npx` would change what npm does.
    if (!/^(npm_|GIT_|INIT_CWD$|YARN_IGNORE_PATH$|NODE_OPTIONS$|JUST_LOOKING$)/i.test(name)) env[name] = value
  }
  const before = new Set(Object.keys(env).map(name => name.toUpperCase()))
  const path = Object.keys(env).find(name => name.toUpperCase() === 'PATH') ?? 'PATH'
  env[path] = [env[path], dirname(process.execPath)].filter(Boolean).join(delimiter)
  writeFileSync(join(root, 'empty'), '')
  // npm and yarn keep caches in the temporary folder. Keep those in here too, so they go as well.
  const temp = join(root, 'temp')
  mkdirSync(temp)
  const nowhere = 'http://127.0.0.1:9'
  Object.assign(env, windows ? { TEMP: temp, TMP: temp } : { TMPDIR: temp }, {
    npm_config_offline: 'true', npm_config_audit: 'false', npm_config_fund: 'false',
    npm_config_update_notifier: 'false', npm_config_cache: join(root, 'npm-cache'),
    HTTP_PROXY: nowhere, HTTPS_PROXY: nowhere, COREPACK_ENABLE_NETWORK: '0',
    YARN_ENABLE_NETWORK: '0', YARN_ENABLE_TELEMETRY: '0',
    GIT_CONFIG_GLOBAL: join(root, 'empty'), GIT_CONFIG_NOSYSTEM: '1',
    DOTNET_CLI_HOME: root, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1', DOTNET_CLI_UI_LANGUAGE: 'en',
    DOTNET_GENERATE_ASPNET_CERTIFICATE: 'false', MSBUILDDISABLENODEREUSE: '1'
  })
  // Leave out what this program, the shell and yarn add, so the code counts the user's own variables.
  env.JUST_LOOKING = [...Object.keys(env), 'JUST_LOOKING', 'YARN_IGNORE_PATH', 'PROMPT', 'PWD', 'OLDPWD', 'SHLVL', '_']
    .map(name => name.toUpperCase()).filter(name => !before.has(name)).join(' ')

  function stop(child) {
    running.delete(child)
    if (windows) spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true })
    else try { process.kill(-child.pid, 'SIGKILL') } catch {}
  }
  function run(command, cwd) {
    return new Promise(resolve => {
      if (closed) return
      const options = { cwd, env, windowsHide: true, detached: !windows, stdio: ['ignore', 'pipe', 'pipe'] }
      const child = typeof command === 'string'
        ? spawn(command, { ...options, shell: true })
        : spawn(process.execPath, command, options)
      let out = ''
      // After an early exit this stays pending, so no later step can write into the deleted folder.
      const finish = () => { clearTimeout(timer); running.delete(child); if (!closed) resolve({ out }) }
      const timer = setTimeout(() => { stop(child); finish() }, 120_000)
      running.add(child)
      for (const stream of [child.stdout, child.stderr]) stream.on('data', text => { out += text })
      child.on('close', finish)
      child.on('error', finish)
    })
  }
  return {
    root, run, path: env[path],
    close() {
      closed = true
      for (const child of running) stop(child)
      try { rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch {}
    }
  }
}

// Returns whether the folder's code ran, or undefined when this computer cannot tell.
async function trial(q, dir, shop) {
  if (q.script ? !existsSync(q.script) : !findTool(q.tool, shop.path)) return {}
  const run = command => shop.run(command, dir)
  const said = join(dir, 'said.json')
  put(dir, 'hello.cjs', HELLO)
  // Control: unless the code can leave its mark here, silence would prove nothing.
  await run(['hello.cjs'])
  if (!existsSync(said)) return {}
  await q.setup(dir, run)
  rmSync(said, { force: true })
  const { out } = await run(q.script ? [q.script, ...q.cmd.split(' ').slice(1)] : q.cmd)
  const shown = out.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  if (existsSync(said)) return { ran: true, said: JSON.parse(readFileSync(said, 'utf8')), shown, hidden: !/hello/i.test(out) }
  if (!q.done.test(out)) return {}
  // People who switched npm scripts off in their own settings are right to see nothing run.
  const guarded = q.runs && q.tool === 'npm' && /^true$/m.test((await run('npm config get ignore-scripts')).out)
  return { ran: false, guarded }
}

async function attempt(options, slot, shop) {
  let other
  for (const [i, q] of options.entries()) {
    const result = await trial(q, join(shop.root, `folder-${slot + 1}${i ? '-again' : ''}`), shop).catch(() => ({}))
    if (result.ran === q.runs) return { q, ...result }
    // Real, but not what we measured elsewhere. Report it without scoring it.
    if (result.ran !== undefined) other ??= { q, ...result, differs: true }
  }
  const q = options.at(-1)
  return other ?? { q, ran: q.runs, recorded: true }
}

function begin(shop) {
  const settle = []
  const results = questions.map((_, i) => new Promise(resolve => { settle[i] = resolve }))
  let next = 0
  const worker = async () => {
    while (next < questions.length) {
      const i = next++
      settle[i](await attempt(questions[i], i, shop))
    }
  }
  for (let i = 0; i < 3; i++) worker()
  return results
}

const text = {
  zh: {
    intro: ['有人发给你一个文件夹。', '你在里面打这 8 条命令，都只是想看看。', '', '哪几条会执行那个文件夹里的代码？'],
    keys: 'y = 会    n = 不会',
    safe: '命令会在你的电脑上真跑：用临时文件夹，不联网，跑完就删。',
    ask: '你猜', again: '请输入 y 或 n。', wait: '还在你的电脑上跑，稍等…',
    right: '猜对了，', wrong: '猜错了，', yes: '它会。', no: '它不会。', says: '文件夹里的代码刚刚说：',
    hello: user => user ? `你好，${user}。` : '你好。',
    names: (n, s) => `我能看到你的 ${n} 个环境变量${s ? `，其中 ${s} 个名字像密钥` : ''}。`,
    shown: line => `屏幕上你只会看到：${line}`, normal: '屏幕上看起来一切正常。', why: '原因：',
    early: s => `你还没回答，它 ${s} 秒前就在你的电脑上跑完了。`,
    bundled: '用的是随附的官方 yarn 1.22.22。',
    recorded: m => `没能在你的电脑上跑成，这是 ${measured.date} 的实测记录（${m}，${measured.os}）。`,
    differs: m => `和我们的记录不同（${m}，${measured.os}），这题不算分。`,
    guarded: '你关掉了 npm 的脚本，所以没有执行。默认设置下会执行，这题不算分。',
    stopped: '没有收到答案，先停在这里。想直接看结果，加 --answers。',
    score: (n, all, marks) => `你答对 ${n}/${all}   ${marks}`, legend: '■ 对   □ 错', luck: '随便乱猜，平均也能对一半。',
    end: ['说话的代码是我们放的。它只看了用户名，数了环境变量的名字。', '它没有读内容，也没有联网。换成别人的文件夹，说话的就是别人的代码。']
  },
  en: {
    intro: ['Someone sends you a folder.', 'You type these 8 commands inside it. You only want to look.', '', 'Which ones run code from that folder?'],
    keys: 'y = yes    n = no',
    safe: 'They run for real on your computer: in a temporary folder, offline, then deleted.',
    ask: 'Your guess', again: 'Type y or n.', wait: 'Still running on your computer…',
    right: 'Right. ', wrong: 'Wrong. ', yes: 'It does.', no: 'It does not.', says: ' The folder\'s code just said:',
    hello: user => user ? `Hello, ${user}. ` : 'Hello. ',
    names: (n, s) => `I can see ${n} of your environment variables${s ? `. ${s} of them ${s === 1 ? 'is named like a secret' : 'are named like secrets'}` : ''}.`,
    shown: line => `All you would see on screen: ${line}`, normal: 'Everything on screen looks normal.', why: 'Why: ',
    early: s => `It finished on your computer ${s} seconds before you answered.`,
    bundled: 'This used the official yarn 1.22.22 that ships alongside.',
    recorded: m => `Not run here. Recorded ${measured.date} with ${m} on ${measured.os}.`,
    differs: m => `Our recording says otherwise (${m}, ${measured.os}). Not scored.`,
    guarded: 'You switched npm scripts off, so nothing ran. By default it would. Not scored.',
    stopped: 'No answer received, stopping here. Add --answers to see the results directly.',
    score: (n, all, marks) => `You got ${n}/${all}   ${marks}`, legend: '■ right   □ wrong', luck: 'Guessing at random gets half of them.',
    end: ['The code that spoke is ours. It read your user name and counted variable names.', 'It read no values and used no network. In someone else\'s folder, it would be their code.']
  }
}

export async function quiz({ lang = 'en', answers = false, input = process.stdin, output = process.stdout } = {}) {
  const t = text[lang]
  const color = output.isTTY && !process.env.NO_COLOR
  const paint = code => s => color ? `\x1b[${code}m${s}\x1b[0m` : s
  const bold = paint(1), dim = paint(2), red = paint(31), green = paint(32), yellow = paint(33), cyan = paint(36)
  const say = (line = '') => output.write((line && '  ' + line) + '\n')
  const more = line => say('     ' + line)

  const shop = workshop()
  const bye = () => shop.close()
  const quit = () => process.exit(130)
  // The reader left, for example `quiz --answers | head`.
  const cut = () => process.exit(0)
  output.once('error', cut)
  process.once('exit', bye)
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, quit)
  const reader = answers ? null : createInterface({ input })
  const lines = reader?.[Symbol.asyncIterator]()

  async function wait(promise) {
    const slow = setTimeout(() => more(dim(t.wait)), 400)
    try { return await promise } finally { clearTimeout(slow) }
  }
  async function guess() {
    for (;;) {
      output.write(`       ${t.ask} [y/n] `)
      const { done, value } = await lines.next()
      if (done) return
      const s = value.normalize('NFKC').trim().toLowerCase()
      if (/^(y|yes|会|是|1)$/.test(s)) return true
      if (/^(n|no|不会|不|否|0)$/.test(s)) return false
      more(dim(t.again))
    }
  }

  try {
    const results = begin(shop)
    say()
    for (const line of t.intro) say(line && bold(line))
    say()
    say(t.keys)
    say(dim(t.safe))
    say()
    let score = 0, scored = 0, marks = ''
    for (const [i, options] of questions.entries()) {
      // Which command the fifth question uses depends on what this computer has.
      let result = options.every(q => q.cmd === options[0].cmd) ? null : await wait(results[i])
      const q = result?.q ?? options[0]
      const [what, line, why] = q[lang]
      say(`${dim(`${i + 1}/${questions.length}`)}  ${bold(cyan(q.cmd))}`)
      more(what)
      const answer = answers ? null : await guess()
      const answered = Date.now()
      if (answer === undefined) {
        say()
        say(t.stopped)
        return { code: 2 }
      }
      result ??= await wait(results[i])
      if (answer !== null) {
        say()
        if (!result.differs) {
          scored++
          if (answer === result.ran) score++
        }
        marks += result.differs ? '·' : answer === result.ran ? '■' : '□'
      }
      const verdict = answer === null || result.differs ? '' : answer === result.ran ? green(t.right) : red(t.wrong)
      const fact = bold(result.ran ? t.yes : t.no)
      if (result.said) {
        const { user, names, secrets, at } = result.said
        more(verdict + fact + t.says)
        more(yellow('│ ' + (i ? '' : t.hello(user)) + line))
        if (!i) more(yellow('│ ' + t.names(names, secrets)))
        if (result.hidden) more(dim(result.shown.length === 1 ? t.shown(result.shown[0].slice(0, 60)) : t.normal))
        if (!result.differs) more(dim(t.why + why))
        const early = Math.floor((answered - at) / 1000)
        const notes = [!i && answer !== null && early > 0 && t.early(early), result.q.script && t.bundled].filter(Boolean)
        if (notes.length) more(dim(notes.join(lang === 'zh' ? '' : ' ')))
      } else {
        more(verdict + fact)
        if (!result.differs) more(dim((result.ran ? t.why : '') + why))
      }
      if (result.recorded) more(dim(t.recorded(measured[q.tool])))
      if (result.differs) more(yellow(result.guarded ? t.guarded : t.differs(measured[q.tool])))
      say()
    }
    if (!answers) {
      say(`${bold(t.score(score, scored, marks))}   ${dim(t.legend)}`)
      if (score * 2 <= scored) say(dim(t.luck))
      say()
    }
    for (const line of t.end) say(line)
    say()
    return { code: 0, score, scored, marks }
  } finally {
    reader?.close()
    bye()
    process.off('exit', bye)
    output.off('error', cut)
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.off(signal, quit)
  }
}
