// Two deliberately different repair boundaries. Only the separate prepare
// command fetches source. Replay checks every input against these pins.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const refs = {
  wmux: ['f8b0fca8ae562bc0941de818ef6b9a922d6a82a7', 'fe7ca76b60287cca245e05fd7bbbb215c8ef5eb9'],
  canasta: ['2f701edb78b28c2c1d5390d3c1096b50e7dbb0dd', 'fba870578539f2372e0dfa270bbe007883678782']
}
const theme = 'src/renderer/themes.ts'
const probe = 'roles/upgrade/files/probe_migration_state.py'
export const pins = {
  'wmux-before.ts': ['openwong2kim/wmux', refs.wmux[0], theme, '3cffc50a87628442986a9be8554a0ca46b2fbddf8f63f6aaf958a7e878c56228'],
  'wmux-after.ts': ['openwong2kim/wmux', refs.wmux[1], theme, '9b8d26f27dbd5733d358cf55487305a82d91eddb241167f8f04ea53b02c27f87'],
  'tailwindPalette.ts': ['openwong2kim/wmux', refs.wmux[0], 'src/renderer/tailwindPalette.ts',
    '7402fecd2ae863dd40f65b13fe775cbf56b246dc51b250d2fe70202666709896'],
  'canasta-before.py': ['CanastaWiki/Canasta-CLI', refs.canasta[0], probe, 'd360708a838c5e96d392e7af8ceed663734987b76339e9a58820a84e83cebdc1'],
  'canasta-after.py': ['CanastaWiki/Canasta-CLI', refs.canasta[1], probe, 'f76058a400abb50f0b0cb24c47bff86d09e6278b64dad274754f442ee53dfef3']
}
export function digest(buf) {
  return createHash('sha256').update(buf).digest('hex')
}
export function check(name, bytes) {
  if (digest(bytes) !== pins[name][3]) throw new Error('Different source for ' + name)
  return bytes
}
export function sources(dir) {
  return Object.fromEntries(Object.keys(pins).map(name => [name, check(name, readFileSync(join(dir, name)))]))
}
