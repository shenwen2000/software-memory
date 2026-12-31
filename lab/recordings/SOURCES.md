# Which code ran?

The three [source pairs](../upstream/projects.mjs) use first-parent comparisons. The release directories contain the nine npm aliases in the [release manifest](../upstream/deps/releases/package.json). We compared the files embedded in the offline Linux guest with a separately prepared Windows store. All 3,029 materialized source files and 1,913 files in the release package directories matched byte for byte.

The table covers plain files under each listed directory relative to `<store>/work`. It excludes `.bin` wrappers. The digests include filenames and file bytes. They exclude timestamps, permissions, the full upstream test suites and the rest of the installed dependency tree. The harness and the four dependency locks were checked separately. Platform-specific packages may differ. The Linux guest contained Linux parser bindings.

| Directory | Files | SHA-256 of sorted file list |
| --- | ---: | --- |
| `eslint/fixed` | 421 | `9afa4e29aa89a7f328ad3dae614e1071f753430b59775c5e24b83b7e2288ccf8` |
| `eslint/parent` | 420 | `e44c74782a521c8e157fad778b72abb57cdeb04100194a0125ce155d7c7def00` |
| `prettier/fixed` | 539 | `e6928fc42fe2940dbe905ada24f2ba28bca88251e96ba2d29d89841cf8a15fd1` |
| `prettier/parent` | 539 | `a26d90f36c113c43a360953c7068e3e6fc0785d25d7296cbe06d7cadb3bfb7e5` |
| `releases/node_modules/eslint-after` | 423 | `a9347bfb848dd08b2f111fb62df8219f406a13a7e6bc84e89f2ec884d44d1a77` |
| `releases/node_modules/eslint-before` | 422 | `e08b27fd90edd6b8ca94e298a99b91123fed97bf5ba65eed0220db483d49b5b4` |
| `releases/node_modules/prettier-390` | 56 | `51b96a52c7de2f266677c8e4a5046c0cd4f830e88ae0bf776ca0549e23be23f5` |
| `releases/node_modules/prettier-391` | 56 | `0f302f85613963b7e68ad22c554a05a7fac4ed9d749c14e0ab2719cac8d349db` |
| `releases/node_modules/prettier-after` | 56 | `2699edadff751c1a4e82978d636d0da382d1597c2e768a08de6b8aedbb2489cb` |
| `releases/node_modules/prettier-before` | 56 | `efc3c1e5869b69efbc037e6a9febff60c8299d1a7906fd10eb1ad2f6ea89204b` |
| `releases/node_modules/prettier-earlier` | 56 | `4af2ead7455a8a2ad120d3dda83e814676a6ffa073e5a6434f2becc258752345` |
| `releases/node_modules/stylelint-after` | 394 | `2b3096d3f91fa7b0d4eff5a57e9d48e55f18ac0ba9f0e2e36f7dcd06c4840931` |
| `releases/node_modules/stylelint-before` | 394 | `15731b698beed1f3a7482ca71c959c0252b07c313372ecdd5be27405461df444` |
| `stylelint/fixed` | 555 | `9cc7a963a5e0e7c78f23dbe7b2c4e62fa949e9ca902fa5f4e88e0e1471900da2` |
| `stylelint/parent` | 555 | `cafb16385192f9dae12a4b8d494f804e32660f7ceb3521a75694debf576f3299` |

To compare a local directory, save the following as `digest.mjs` and run `node digest.mjs lab/.runs/upstream/work/prettier/fixed` from the repository root. The input is a directory you prepared and trust.

```js
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, lstatSync } from 'node:fs'
import { join, sep } from 'node:path'

const root = process.argv[2]
const sha = data => createHash('sha256').update(data).digest('hex')
const files = readdirSync(root, { recursive: true })
  .filter(name => !name.split(sep).includes('.bin') && lstatSync(join(root, name)).isFile())
  .map(name => name.split(sep).join('/')).sort()
const text = files.map(name => sha(readFileSync(join(root, name))) + '  ' + name + '\n').join('')
console.log(files.length, sha(text))
```

The saved observations and these hashes are for reproducibility. They are unsigned and can be edited.
