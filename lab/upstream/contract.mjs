// Isolated projects test what users observe. No shell commands come from issues,
// saved reports, cache entries or the upstream package's scripts.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const timestamp = 1700000000
const js = '/* eslint-disable no-console */\nconsole.log(1);\n'
const css = 'a { color: var(--brand); }\n'
const definition = ':root { --brand: blue; }\n'
const good = 'const b = 2;\n'
const sameSize = 'const b=  2;\n'
const editedText = 'const b=  2000;\n'
const companion = 'const a = 1;\n'

export const expectations = {
  eslint: ['no-console is reported with inline configuration disabled', 'inline-suppression-still-applied'],
  stylelint: ['an undefined --brand variable is reported', 'reference-change-missed'],
  prettier: ['the restored file is formatted', 'restored-file-still-unformatted']
}

export function decodeLint(name, exit, stdout, stderr) {
  // A zero exit can be the failure. A parse error, unknown option or unexpected
  // rule is never the stale-cache signature.
  if (name !== 'eslint' && name !== 'stylelint') throw new Error('Unknown linter')
  const eslint = name === 'eslint'
  const result = JSON.parse(eslint ? stdout : stderr)
  if (!Array.isArray(result) || result.length !== 1) throw new Error('Unexpected lint result count')
  const [file] = result
  const messages = eslint ? file.messages : file.warnings
  const path = eslint ? file.filePath : file.source
  if (basename(path) !== (eslint ? 'case.js' : 'app.css') || !Array.isArray(messages) ||
      (eslint ? file.fatalErrorCount !== 0 : file.parseErrors?.length || file.invalidOptionWarnings?.length)) {
    throw new Error('Unexpected lint result')
  }
  if (exit === 0 && messages.length === 0 && (eslint ? file.errorCount === 0 : file.errored === false)) {
    return { detected: false }
  }
  const target = messages.filter(m => eslint
    ? m.ruleId === 'no-console' && m.line === 2 && m.severity === 2
    : m.rule === 'no-unknown-custom-properties' && m.severity === 'error' && m.text.includes('--brand'))
  if (exit !== (eslint ? 1 : 2) || (eslint ? file.errorCount !== 1 : file.errored !== true) || target.length !== 1 ||
      messages.some(m => (m.severity === 2 || m.severity === 'error') && !target.includes(m))) {
    throw new Error('Unexpected lint diagnostic')
  }
  return { detected: true }
}

function invoke(entry, cwd, args) {
  const env = { HOME: cwd, USERPROFILE: cwd, TMP: cwd, TMPDIR: cwd, TEMP: cwd,
    NO_COLOR: '1', TZ: 'UTC', NODE_DISABLE_COMPILE_CACHE: '1' }
  for (const name of ['PATH', 'SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT']) {
    if (process.env[name]) env[name] = process.env[name]
  }
  const r = spawnSync(process.execPath, [entry, ...args], {
    cwd, shell: false, windowsHide: true, env, timeout: 240000, encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1024 * 1024
  })
  if (r.error || r.status === null) throw new Error('CLI failed to run: ' + (r.error?.code ?? 'no status'))
  return r
}

export function fixture(name, cwd, { collision = false, ignore = true, strategy = 'metadata' } = {}) {
  const cache = join(cwd, '.result-cache')
  const path = file => join(cwd, file)
  const read = file => readFileSync(path(file), 'utf8')
  const put = (file, value, seconds = timestamp) => {
    writeFileSync(path(file), value)
    utimesSync(path(file), seconds, seconds)
  }
  const shared = ['--cache', '--cache-location', '.result-cache']
  const args = {
    eslint: [...shared, '--format', 'json', 'case.js'],
    stylelint: [...shared, '--formatter', 'json', '--config', 'stylelint.config.json', 'app.css'],
    prettier: [...shared, '--cache-strategy', strategy, '--write', '--no-config', '--no-editorconfig', 'b.js', 'a.js']
  }[name]
  const target = collision ? sameSize : editedText
  const config = 'module.exports = [{ rules: { "no-console": "error" } }];\n'
  const rules = JSON.stringify({ referenceFiles: ['tokens.css'], rules: { 'no-unknown-custom-properties': true } })
  const guard = () => {
    if (name === 'eslint') return read('case.js') === js && read('eslint.config.cjs') === config
    if (name === 'stylelint') return read('app.css') === css && read('tokens.css') === '' && read('stylelint.config.json') === rules
    return read('a.js') === companion && read('.prettierignore') === ''
  }
  function setup(warmWith) {
    if (name === 'eslint') {
      put('case.js', js)
      put('eslint.config.cjs', config)
    } else if (name === 'stylelint') {
      put('app.css', css)
      put('stylelint.config.json', rules)
      put('tokens.css', warmWith ? definition : '')
    } else {
      put('a.js', companion)
      // For the ordinary edit, let the filesystem assign both timestamps.
      // The collision probe is deliberately separate from the main verdict.
      if (collision) put('b.js', warmWith ? good : target)
      else writeFileSync(path('b.js'), warmWith ? good : target)
      put('.prettierignore', '')
    }
    if (!warmWith) return
    const warm = invoke(warmWith, cwd, args)
    if (warm.status !== 0 || !existsSync(cache) || statSync(cache).size < 3) throw new Error('Missing initial cache')
    if (name !== 'prettier' && decodeLint(name, warm.status, warm.stdout, warm.stderr).detected) {
      throw new Error('Warm-up already failed')
    }
    if (name === 'stylelint') put('tokens.css', '', timestamp + 5)
    if (name === 'prettier') {
      const old = statSync(path('b.js'))
      if (read('b.js') !== good) throw new Error('Unexpected initial format')
      if (ignore) put('.prettierignore', 'b.js\n')
      if (collision) put('b.js', target)
      else writeFileSync(path('b.js'), target)
      const edited = statSync(path('b.js'))
      if ((old.mtimeMs === edited.mtimeMs) !== collision || (old.size === edited.size) !== collision) {
        throw new Error('Unexpected file metadata')
      }
      if (ignore) {
        const ignored = invoke(warmWith, cwd, args)
        if (ignored.status !== 0 || read('b.js') !== target) throw new Error('Ignore phase changed the target')
        put('.prettierignore', '')
      }
    }
    if (!guard()) throw new Error('Unexpected initial project state')
  }
  function measure(entry) {
    const hadCache = existsSync(cache)
    if (name === 'prettier' && read('b.js') !== target) throw new Error('Expected an unformatted file')
    const argv = name === 'eslint' ? [...args, '--no-inline-config'] : args
    const r = invoke(entry, cwd, argv)
    let detected
    if (name === 'prettier') {
      const output = read('b.js')
      const expected = collision ? good : 'const b = 2000;\n'
      if (r.status !== 0 || (output !== expected && output !== target)) throw new Error('Unexpected formatter result')
      detected = output === expected
    } else {
      detected = decodeLint(name, r.status, r.stdout, r.stderr).detected
    }
    return { cliExit: r.status, hadCache, targetMet: detected, preserved: guard() }
  }
  return { setup, measure, cache }
}
