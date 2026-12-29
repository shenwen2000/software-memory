import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

// Each source pair is the merge commit and its first parent. The PR's displayed base
// can be older. Keep the same runtime packages on both sides of each pair.
export const projects = [
  {
    name: 'eslint', repo: 'eslint/eslint', pr: 21448,
    parent: '1a62ad452b1d7e5aa7bd523ea5c8f438d8a3f3e0',
    fixed: '5eb4e484b362db288e27ba3c2414ac306687fedf',
    entry: 'bin/eslint.js',
    releases: { before: '10.16.0', after: '10.17.0' },
    paths: ['bin', 'conf', 'lib', 'messages', 'package.json']
  },
  {
    name: 'stylelint', repo: 'stylelint/stylelint', pr: 9713,
    parent: '02f81bf67fe4f4b388ef1f87d66839d39269d57c',
    fixed: 'b12c07dbaea492fede25bdf55eb5292774b7539c',
    entry: 'bin/stylelint.mjs',
    releases: { before: '18.2.0', after: '18.3.0' },
    paths: ['bin', 'lib', 'package.json']
  },
  {
    name: 'prettier', repo: 'prettier/prettier', pr: 18029,
    parent: 'ae594b849f4431b166ec089c8c1297a2d6e8fbcc',
    fixed: 'fe040aeef90c7fc3db4514b92275e61cc5dd3b99',
    entry: 'bin/prettier.cjs',
    releases: { earlier: '3.8.4', before: '3.8.5', 390: '3.9.0', 391: '3.9.1', after: '3.10.3' },
    paths: ['bin', 'src', 'index.js', 'standalone.js', 'vendors', 'package.json']
  }
]

export function casesFor(project) {
  const { name, releases, parent, fixed } = project
  const release = (mode, left, right) => ({
    id: name + '-' + mode, project, mode, deps: 'releases',
    pair: [releases[left], releases[right]],
    sides: [left, right].map(side => 'node_modules/' + name + '-' + side)
  })
  const source = { id: name + '-source', project, mode: 'source', deps: name,
    pair: [parent, fixed], sides: ['parent', 'fixed'] }
  const main = release('release', 'before', 'after')
  if (name !== 'prettier') return [source, main]
  // Both versions in this control predate the fix. A version bump can
  // invalidate a cache even if the underlying behaviour has not changed.
  return [source, release('version-control', 'earlier', 'before'),
    release('release-390', 'before', '390'), release('release-391', 'before', '391'), main]
}

export function identityFor({ project, mode, deps }) {
  const sha = createHash('sha256')
  for (const file of ['contract.mjs', 'projects.mjs', 'replay.mjs', 'deps/' + deps + '/package-lock.json']) {
    sha.update(readFileSync(new URL(file, import.meta.url)))
  }
  return project.repo + '#' + project.pr + ' · ' + mode + ' · ' + sha.digest('hex')
}
