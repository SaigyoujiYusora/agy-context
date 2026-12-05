declare const __AGY_VERSION__: string | undefined
declare const __AGY_REPO__: string | undefined

export const PLUGIN_NAME = 'agy-context'
export const PLUGIN_VERSION: string =
  typeof __AGY_VERSION__ === 'string' ? __AGY_VERSION__ : '1.4.0'
export const PLUGIN_REPO: string =
  typeof __AGY_REPO__ === 'string' ? __AGY_REPO__ : 'https://github.com/SaigyoujiYusora/agy-context'
export const PLUGIN_REPO_SHORT = PLUGIN_REPO.replace(/^https?:\/\/github\.com\//, '')
