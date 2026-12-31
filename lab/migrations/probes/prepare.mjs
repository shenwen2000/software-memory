import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { check, pins } from './sources.mjs'

if (process.argv.length !== 3) throw new Error('Expected <new source directory>')
const dir = resolve(process.argv[2])
await mkdir(dirname(dir), { recursive: true })
await mkdir(dir)
for (const [name, [repo, ref, path]] of Object.entries(pins)) {
  const url = 'https://raw.githubusercontent.com/' + [repo, ref, path].join('/')
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(60000) })
  if (!res.ok) throw new Error('Source download failed for ' + name + ' HTTP ' + res.status)
  const bytes = check(name, Buffer.from(await res.arrayBuffer()))
  await writeFile(join(dir, name), bytes, { flag: 'wx' })
  console.log('Verified', name)
}
