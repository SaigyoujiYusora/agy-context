import type { LocaleService } from './services'
import type { CostCurrency } from '../shared/pricing'

export * from '../shared/pricing'

export function formatCost(amount: number, currency: CostCurrency): string {
  const symbol = currency === 'cny' ? '¥' : '$'
  return symbol + (amount >= 1 ? amount.toFixed(2) : amount.toPrecision(2))
}

let currencyOverride: CostCurrency | null = 'usd'

export function setDisplayCurrencyOverride(currency: CostCurrency | null): void {
  currencyOverride = currency
}

export function displayCurrencyOf(locale: LocaleService | undefined): CostCurrency {
  if (currencyOverride !== null) return currencyOverride
  return locale !== undefined && typeof locale.getLocale === 'function' && locale.getLocale().active === 'zh' ? 'cny' : 'usd'
}

export function formatPriceRate(amount: number, currency: CostCurrency): string {
  return (currency === 'cny' ? '¥' : '$') + amount.toFixed(2)
}
