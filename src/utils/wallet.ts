import Big from 'big.js'
import type { Account } from '@/api/accounts'
import type { FxRate } from '@/api/fx'

const BASE_CURRENCY = 'USD'

/**
 * Sum of all balances in one currency. Mixed currencies are converted at mid-market
 * rates; returns null when a needed rate is missing, rather than a wrong total.
 */
export function getWalletTotal(accounts: Account[], rates: FxRate[]) {
  const currencies = new Set(accounts.map((a) => a.currency))
  const currency = currencies.size === 1 ? accounts[0].currency : BASE_CURRENCY

  let total = new Big(0)
  for (const account of accounts) {
    const balance = new Big(account.balance || '0')
    if (account.currency === currency || balance.eq(0)) {
      total = total.plus(balance)
      continue
    }
    const direct = rates.find((r) => r.from === account.currency && r.to === currency)
    const inverse = rates.find((r) => r.from === currency && r.to === account.currency)
    if (direct) total = total.plus(balance.times(direct.midRate))
    else if (inverse && Number(inverse.midRate) > 0) total = total.plus(balance.div(inverse.midRate))
    else return null
  }
  return { amount: total.toFixed(2), currency, estimated: currencies.size > 1 }
}
