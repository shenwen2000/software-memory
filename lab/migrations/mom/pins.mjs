import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

export const here = fileURLToPath(new URL('./', import.meta.url))
export const versions = {
  v050: ['v0.5.0', '8e498bdcffa5c7e73370ae8179a49c27a9a68db9', 'ce9befa5083d7ea7b7332e056ee81c8ec4d9258fb6a51ef4510c03c76d47a3f4'],
  v060: ['v0.6.0', '96f1024ec54e5cdbe5ead7083bed7c37e063f07b', '8f9d2e7f147632c47ff88052c9b26259da016f245430df69023b22c460d59a13'],
  v070: ['v0.7.0', '52e7440bc739a9602ebae25b248d8e4d7b9a62ee', 'a69670195789e233cd3890d3ee2c6d38bb85684031877ae4e3d054cdb5852c18'],
  fix: ['574f5ea134d01509d383aef0e3c69a9edb1bd8da', '574f5ea134d01509d383aef0e3c69a9edb1bd8da', '004e370431dd25f26ce91f49e7e766fee57f05e01058f9c3a793dfdc925d36ea']
}
export const hash = bytes => createHash('sha256').update(bytes).digest('hex')
// Never collide with the corresponding source directory on POSIX hosts.
export const binary = key => key + (process.platform === 'win32' ? '.exe' : '-driver')
