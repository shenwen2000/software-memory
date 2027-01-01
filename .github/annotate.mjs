// Shows each failed test on the GitHub page of the run, where no sign-in is needed.
import { relative } from 'node:path'
const encode = text => String(text).replaceAll('%', '%25').replaceAll('\r', '').replaceAll('\n', '%0A')
export default async function* annotate(source) {
  for await (const { type, data } of source) {
    const error = data?.details?.error
    if (type !== 'test:fail' || error?.failureType === 'subtestsFailed') continue
    const file = data.file ? relative(process.cwd(), data.file).replaceAll('\\', '/') : ''
    const title = encode(data.name).replaceAll(':', '%3A').replaceAll(',', '%2C')
    yield `\n::error file=${file},line=${data.line ?? 1},title=${title}::${encode((error?.cause?.stack ?? error?.cause ?? error ?? '').toString().slice(0, 3000))}\n`
  }
}
