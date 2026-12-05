import { DICT_EN } from './i18nEn'
import { DICT_ZH } from './i18nZh'

export type Translate = (key: string, params?: Record<string, string | number>) => string

export const DICTS = { en: DICT_EN, zh: DICT_ZH }

export { DICT_EN, DICT_ZH }
export type { DictKey } from './i18nZh'
