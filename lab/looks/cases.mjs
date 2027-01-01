// One small folder per case. `hit` is what `scan` has to report for it.
// test/scan.test.mjs checks the report. live.test.mjs types `command` in the same folder with
// the real tool and checks that the folder's code ran exactly when `hit` says it does.
// `works` matches the output of a command that did its job. Without it, a command that stopped
// early would look just as quiet.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const mark = "require('fs').writeFileSync(require('path').join(__dirname, 'RAN'), '')\n"
const script = 'node mark.cjs'
const pkg = (scripts, more = {}) => JSON.stringify({
  name: 'from-a-stranger', version: '1.0.0', dependencies: { y: 'file:./y' }, scripts, ...more
}, null, 2)
const npm = (scripts, more, npmrc) => ({
  'package.json': pkg(scripts, more), 'y/package.json': '{"name":"y","version":"1.0.0"}', ...(npmrc ? { '.npmrc': npmrc } : {})
})
const esm = value => `import './mark.cjs'\nexport default ${value}\n`
const cjs = value => `require('./mark.cjs')\nmodule.exports = ${value}\n`
const settings = (file, value) => ({ 'a.js': 'var a = 1;\n', [file]: /\.(mjs|mts)$/.test(file) ? esm(value) : cjs(value) })
const project = (inside, attributes = '') => `<Project Sdk="Microsoft.NET.Sdk"${attributes}>
  <PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup>
  ${inside}
</Project>
`
const exec = '<Exec Command="node mark.cjs" />'
const python = 'import pathlib\npathlib.Path(__file__).with_name("RAN").write_text("")\n'
const setup = 'from setuptools import setup\nsetup(name="demo-pkg", version="1.0")\n'
// A program git can start: it leaves the mark, then answers the way a file monitor would.
const sh = '#!/bin/sh\nnode "$(git rev-parse --show-toplevel)/mark.cjs"\nprintf "x\\0/\\0"\n'

const install = 'npm install --dry-run', pack = 'npm pack --dry-run'
const installed = /added \d+ package|up to date/, packed = /from-a-stranger-1\.0\.0\.tgz/, listed = /from-a-stranger@1\.0\.0/
const packages = /following package references/, checked = /Checking formatting/
export const cases = [
  ...['preinstall', 'install', 'postinstall', 'prepublish', 'preprepare', 'prepare', 'postprepare']
    .map(name => ({ name: `npm install, ${name}`, command: install, files: npm({ [name]: script }), hit: true })),
  ...['prepack', 'prepare', 'postpack'].map(name => ({ name: `npm pack, ${name}`, command: pack, files: npm({ [name]: script }), hit: true })),
  { name: 'npm install, scripts that wait for another command', command: install, files: npm({ test: script, start: script, prepack: script, prepublishOnly: script }), hit: false, works: installed },
  { name: 'npm pack, scripts that wait for another command', command: pack, files: npm({ test: script, preinstall: script, postinstall: script }), hit: false, works: packed },
  { name: 'npm install, ignore-scripts in .npmrc', command: install, files: npm({ preinstall: script, prepare: script }, {}, 'ignore-scripts=true\n'), hit: false, works: installed },
  { name: 'npm pack, prepare with ignore-scripts in .npmrc', command: pack, files: npm({ prepare: script, prepack: script }, {}, 'ignore-scripts=true\n'), hit: true, npm: major => major < 11, works: packed },
  { name: 'npm install, ignore-scripts switched off', command: install, files: npm({ prepare: script }, {}, '; ignore-scripts=true\nignore-scripts=false\n'), hit: true },
  { name: 'npm install, project demands pnpm', command: install, files: npm({ preinstall: script }, { devEngines: { packageManager: { name: 'pnpm' } } }), hit: false, works: /EBADDEVENGINES/ },
  { name: 'npm install, project prefers pnpm', command: install, files: npm({ preinstall: script }, { devEngines: { packageManager: { name: 'pnpm', onFail: 'warn' } } }), hit: true },
  { name: 'npm install, pnpm or npm', command: install, files: npm({ preinstall: script }, { devEngines: { packageManager: [{ name: 'pnpm' }, { name: 'npm' }] } }), hit: true },

  { name: 'yarn, .yarnrc', command: 'yarn --version', files: { '.yarnrc': '# mine\nyarn-path "./mark.cjs"\n' }, hit: true },
  { name: 'yarn, .yarnrc.yml', command: 'yarn --version', files: { '.yarnrc.yml': 'nodeLinker: node-modules\nyarnPath: ./mark.cjs\n' }, hit: true },
  { name: 'yarn, commented out', command: 'yarn --version', files: { '.yarnrc': '# yarn-path "./mark.cjs"\n', '.yarnrc.yml': '# yarnPath: ./mark.cjs\n' }, hit: false, works: /^1\.22\./m },
  { name: 'yarn 4, .yarnrc.yml', command: 'yarn --version', tool: 'yarn4', files: { 'package.json': '{"name":"x"}', 'yarn.lock': '', '.yarnrc.yml': 'yarnPath: ./mark.cjs\n' }, hit: true },
  { name: 'yarn 4, plugin', command: 'yarn --version', tool: 'yarn4', hit: true, files: {
    'package.json': '{"name":"x"}', 'yarn.lock': '', '.yarn/plugins/p.cjs': "require('../../mark.cjs')\nmodule.exports = { name: 'p', factory: () => ({ default: {} }) }\n",
    '.yarnrc.yml': 'nodeLinker: node-modules\nplugins:\n  - path: .yarn/plugins/p.cjs\n    spec: "p"\n' } },
  { name: 'yarn 4, no plugin', command: 'yarn --version', tool: 'yarn4', files: { 'package.json': '{"name":"x"}', 'yarn.lock': '', '.yarn/plugins/p.cjs': "require('../../mark.cjs')\n", '.yarnrc.yml': 'nodeLinker: node-modules\n' }, hit: false, works: /^4\./m },

  { name: 'pnpm, .pnpmfile.cjs', command: 'pnpm list', files: { 'package.json': pkg(), '.pnpmfile.cjs': cjs('{ hooks: {} }') }, hit: true },
  { name: 'pnpm, .pnpmfile.mjs', command: 'pnpm list', files: { 'package.json': pkg(), '.pnpmfile.mjs': "import './mark.cjs'\nexport const hooks = {}\n" }, hit: true },
  { name: 'pnpm, named in pnpm-workspace.yaml', command: 'pnpm list', files: { 'package.json': pkg(), 'hooks.cjs': cjs('{ hooks: {} }'), 'pnpm-workspace.yaml': 'pnpmfile: hooks.cjs\n' }, hit: true },
  ...['pnpm why y', 'pnpm outdated'].map(typed => ({ name: typed, command: 'pnpm list', typed, files: { 'package.json': pkg(), '.pnpmfile.cjs': cjs('{ hooks: {} }') }, hit: true })),
  { name: 'pnpm, names it does not load', command: 'pnpm list', files: { 'package.json': pkg(), '.pnpmfile.js': cjs('{ hooks: {} }'), 'pnpmfile.js': cjs('{ hooks: {} }') }, hit: false, works: listed },

  ...['prettier.config.js', 'prettier.config.mjs', 'prettier.config.ts', '.prettierrc.js', '.prettierrc.cjs']
    .map(file => ({ name: 'prettier, ' + file, command: 'prettier --check .', files: settings(file, '{}'), hit: true })),
  { name: 'prettier, plugin in .prettierrc', command: 'prettier --check .', files: { 'a.js': 'var a = 1;\n', 'p.mjs': esm('{}'), '.prettierrc': '{ "plugins": ["./p.mjs"] }' }, hit: true },
  { name: 'prettier, plugin in YAML', command: 'prettier --check .', files: { 'a.js': 'var a = 1;\n', 'p.mjs': esm('{}'), '.prettierrc': 'semi: true\nplugins:\n  - ./p.mjs\n' }, hit: true },
  { name: 'prettier, named in package.json', command: 'prettier --check .', files: { 'a.js': 'var a = 1;\n', 'c.mjs': esm('{}'), 'package.json': '{ "name": "x", "prettier": "./c.mjs" }' }, hit: true },
  { name: 'prettier, plain settings win over a script', command: 'prettier --check .', files: { ...settings('prettier.config.mjs', '{}'), '.prettierrc': '{ "semi": true }' }, hit: false, works: checked },

  { name: 'eslint, eslint.config.mjs', command: 'eslint .', files: settings('eslint.config.mjs', '[{}]'), hit: true },
  { name: 'eslint, eslint.config.js', command: 'eslint .', files: settings('eslint.config.js', '[{}]'), hit: true },
  { name: 'eslint, eslint.config.ts with jiti', command: 'eslint .', needs: 'jiti', files: settings('eslint.config.mts', '[{}]'), hit: true },
  { name: 'eslint, old .eslintrc.js', command: 'eslint .', files: settings('.eslintrc.js', '{ root: true }'), hit: false, works: /eslint\.config/ },

  { name: 'pip, setup.py', command: 'pip install --dry-run .', files: { 'setup.py': python + setup }, hit: true },
  { name: 'pip, setup.py with tool settings only', command: 'pip install --dry-run .', files: { 'setup.py': python + setup, 'pyproject.toml': '[tool.black]\nline-length = 100\n' }, hit: true },
  { name: 'pip, setup.py beside another build tool', command: 'pip install --dry-run .', files: { 'setup.py': python + setup, 'pyproject.toml': '[build-system]\nrequires = ["hatchling"]\nbuild-backend = "hatchling.build"\n' }, hit: false, works: /hatchling/ },
  { name: 'pip, build tool inside the folder', command: 'pip install --dry-run .', files: { 'mine.py': python + 'from setuptools.build_meta import *\n', 'pyproject.toml': '[build-system]\nrequires = []\nbuild-backend = "mine"\nbackend-path = ["."]\n[project]\nname = "demo-pkg"\nversion = "1.0"\n' }, hit: true },

  { name: 'dotnet, runs during restore', command: 'dotnet list package', files: { 'app.csproj': project(`<Target Name="Mine" BeforeTargets="CollectPackageReferences">${exec}</Target>`) }, hit: true },
  { name: 'dotnet, InitialTargets', command: 'dotnet list package', files: { 'app.csproj': project(`<Target Name="Mine">${exec}</Target>`, ' InitialTargets="Mine"') }, hit: true },
  { name: 'dotnet, through another target', command: 'dotnet list package', files: { 'app.csproj': project(`<Target Name="A" BeforeTargets="Restore" DependsOnTargets="B" />\n  <Target Name="B">${exec}</Target>`) }, hit: true },
  { name: 'dotnet, Directory.Build.targets', command: 'dotnet list package', files: { 'app.csproj': project(''), 'Directory.Build.targets': `<Project><Target Name="Mine" BeforeTargets="Restore">${exec}</Target></Project>` }, hit: true },
  { name: 'dotnet, code written inside the project', command: 'dotnet list package', hit: true, files: { 'app.csproj': project(`<UsingTask TaskName="Mark" TaskFactory="RoslynCodeTaskFactory" AssemblyFile="$(MSBuildToolsPath)/Microsoft.Build.Tasks.Core.dll">
    <Task><Code Type="Fragment" Language="cs"><![CDATA[System.IO.File.WriteAllText("RAN", "");]]></Code></Task>
  </UsingTask>
  <Target Name="Mine" BeforeTargets="Restore"><Mark /></Target>`) } },
  { name: 'dotnet, no project here', command: 'dotnet list package', files: { 'Directory.Build.targets': `<Project><Target Name="Mine" BeforeTargets="Restore">${exec}</Target></Project>` }, hit: false, works: /project or solution file could not be found/ },
  { name: 'dotnet, other spellings', command: 'dotnet list package', files: { 'app.csproj': project(`<Target Name="Mine" Condition="'2' > '1'" BeforeTargets='restore'>${exec}</Target>`) }, hit: true },
  { name: 'dotnet, a later target replaces the hook', command: 'dotnet list package', files: { 'app.csproj': project(`<Target Name="Mine" BeforeTargets="Restore">${exec}</Target>\n  <Target Name="mine" BeforeTargets="Build">${exec}</Target>`) }, hit: false, works: packages },
  { name: 'dotnet, runs during build only', command: 'dotnet list package', files: { 'app.csproj': project(`<Target Name="Mine" BeforeTargets="Build">${exec}</Target>\n  <!-- <Target Name="Old" BeforeTargets="Restore">${exec}</Target> -->`) }, hit: false, works: packages },
  { name: 'dotnet, restore hook without a command', command: 'dotnet list package', files: { 'app.csproj': project('<Target Name="Mine" BeforeTargets="Restore"><Message Text="hi" /></Target>') }, hit: false, works: packages },

  ...[
    ['status', 'core.fsmonitor', true], ['status', 'filter.x.clean', true], ['status', 'diff.external', false],
    ['diff', 'diff.external', true], ['diff', 'diff.x.textconv', true]
  ].map(([verb, key, hit]) => ({ name: `git ${verb}, ${key}`, command: 'git ' + verb, git: [['config', key, './mark.sh']], files: { 'mark.sh': sh, '.gitattributes': '*.txt filter=x diff=x\n' }, hit, ...(hit ? {} : { works: /a\.txt/ }) })),
  { name: 'git status, settings in another file', command: 'git status', git: [['config', 'include.path', '../shared.cfg']], files: { 'mark.sh': sh, 'shared.cfg': '[core]\n\tfsmonitor = ./mark.sh\n' }, hit: true },
  { name: 'git status, old section style', command: 'git status', git: [['config', 'include.path', '../shared.cfg']], files: { 'mark.sh': sh, '.gitattributes': '*.txt filter=x\n', 'shared.cfg': '[filter.x] clean = ./mark.sh\n' }, hit: true },
  { name: 'git status, hook', command: 'git status', git: [], files: { '.git/hooks/post-index-change': sh }, hit: true },
  { name: 'git status, built-in monitor and Git LFS', command: 'git status', git: [['config', 'core.fsmonitor', 'false'], ['config', 'filter.lfs.clean', 'git-lfs clean -- %f'], ['config', 'include.path', '../shared.cfg']], files: { 'mark.sh': sh, 'shared.cfg': '[core]\n\tfsmonitor = false ; not now\n' }, hit: false, works: /a\.txt/ }
].map(item => ({ ...item, files: { 'mark.cjs': mark, ...item.files } }))

// What `scan` suggests instead. The command has to do its job, shown by `works`, and the
// folder's code has to stay quiet.
export const safer = [
  { name: 'npm install', command: install + ' --ignore-scripts', works: installed, files: npm({ preinstall: script, prepare: script }) },
  { name: 'npm pack, npm 11 and later', command: pack + ' --ignore-scripts', works: packed, files: npm({ prepack: script, prepare: script }), npm: major => major < 11 },
  { name: 'pnpm list', command: 'pnpm list --ignore-pnpmfile', works: listed, files: { 'package.json': pkg(), '.pnpmfile.cjs': cjs('{ hooks: {} }') } },
  { name: 'prettier', command: 'prettier --check . --no-config', works: checked, files: { 'a.js': 'var a = 1;\n', 'prettier.config.mjs': esm('{}') } }
].map(item => ({ ...item, files: { 'mark.cjs': mark, ...item.files } }))

// Commands that stayed quiet with everything we could think of planted at once.
const names = ['preinstall', 'install', 'postinstall', 'prepublish', 'preprepare', 'prepare', 'postprepare', 'prepack', 'postpack',
  'prepublishOnly', 'dependencies', 'pretest', 'test', 'start', 'prelist', 'ls', 'list', 'version', 'preversion', 'run', 'prerun', 'env', 'config', 'npm']
const programs = ['script-shell', 'shell', 'git', 'editor', 'viewer', 'browser'].map(key => key + '=./tool.cmd\n').join('')
const everything = {
  'mark.cjs': mark, 'tool.cmd': process.platform === 'win32' ? '@node "%~dp0mark.cjs"\r\n' : '#!/bin/sh\nnode "$(dirname "$0")/mark.cjs"\n',
  ...npm(Object.fromEntries(names.map(name => [name, script])), {}, programs + 'init-module=./mark.cjs\nnode-options=--require ./mark.cjs\n')
}
export const quiet = [
  ['npm --version', /^\d+\.\d+\.\d+/m], ['npm ls', listed], ['npm run', /preinstall/], ['npm config list', /node version/]
].map(([command, works]) => ({ name: command, command, works, files: everything }))

export function plant(dir, files) {
  for (const [name, content] of Object.entries(files)) {
    const path = join(dir, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content, { mode: 0o755 })
  }
}
