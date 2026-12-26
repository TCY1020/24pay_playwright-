import messageFormat from '../../telegram/messageFormat.js'
import getUpstreamBalances from '../usecases/upstream/getUpstreamBalances.js'

const toNumericBalance = (value) => {
  const numericAmount = typeof value === 'number'
    ? value
    : Number(String(value ?? '').replace(/,/g, ''))

  return Number.isFinite(numericAmount) ? numericAmount : null
}

const NOTIFY_LIMIT = 2

const createProviderList = ({ balances, lowThresholds, highThresholds }) => {
  return [
    {
      key: 'FASTPAY',
      label: 'FastPay',
      balance: balances.fastPayBalanceData?.data?.[0]?.totalAmount,
      lowThreshold: lowThresholds.FASTPAY,
      highThreshold: highThresholds.FASTPAY,
    },
    {
      key: 'FASTPAY_BLACK',
      label: 'FastPay黑名单',
      balance: balances.fastPayBlackBalanceData?.data?.[0]?.totalAmount,
      lowThreshold: lowThresholds.FASTPAY_BLACK,
      highThreshold: highThresholds.FASTPAY_BLACK,
    },
    {
      key: 'TGPAY',
      label: 'TGPay',
      balance: balances.tgPayBalanceData?.param?.balance,
      lowThreshold: lowThresholds.TGPAY,
      highThreshold: highThresholds.TGPAY,
    },
    {
      key: 'L7PAY',
      label: 'L7Pay',
      balance: balances.l7PayBalanceData?.param?.balance,
      lowThreshold: lowThresholds.L7PAY,
      highThreshold: highThresholds.L7PAY,
    },
  ]
}

const getNextAlertList = ({ providerList, providerStates }) => {
  const lowAlertList = []
  const highAlertList = []

  for (const provider of providerList) {
    const numericBalance = toNumericBalance(provider.balance)
    if (numericBalance == null) continue

    const lowThreshold = toNumericBalance(provider.lowThreshold)
    const highThreshold = toNumericBalance(provider.highThreshold)
    const isLowEnabled = lowThreshold != null && lowThreshold > 0
    const isHighEnabled = highThreshold != null && highThreshold > 0
    if (!isLowEnabled && !isHighEnabled) continue

    const state = providerStates[provider.key] ?? { waitFor: 'either', sentCount: 0 }
    providerStates[provider.key] = state

    const isLow = isLowEnabled && numericBalance < lowThreshold
    const isHigh = isHighEnabled && numericBalance >= highThreshold
    const canAlertLow = state.waitFor === 'either' || state.waitFor === 'low'
    const canAlertHigh = state.waitFor === 'either' || state.waitFor === 'high'

    if (isLow && canAlertLow) {
      lowAlertList.push({ label: provider.label, balance: numericBalance, threshold: lowThreshold })
      state.sentCount += 1

      if (state.sentCount >= NOTIFY_LIMIT) {
        state.waitFor = isHighEnabled ? 'high' : 'either'
        state.sentCount = 0
      }
    } else if (isHigh && canAlertHigh) {
      highAlertList.push({ label: provider.label, balance: numericBalance, threshold: highThreshold })
      state.sentCount += 1

      if (state.sentCount >= NOTIFY_LIMIT) {
        state.waitFor = isLowEnabled ? 'low' : 'either'
        state.sentCount = 0
      }
    } else {
      state.sentCount = 0
    }
  }

  return { lowAlertList, highAlertList }
}

const startLowBalanceAlertFlow = async ({
  tools,
  telegramTools,
  groupChatId,
  config,
}) => {
  const intervalMs = config.LOW_BALANCE_ALERT_INTERVAL_MS ?? 5000
  const lowThresholds = config.UPSTREAM_LOW_BALANCE_THRESHOLD ?? {}
  const highThresholds = config.UPSTREAM_HIGH_BALANCE_THRESHOLD ?? {}
  const notifyUserIdList = config.NOTIFY_CUSTOMER_SERVICE_LIST ?? []
  const notifyUserText = notifyUserIdList.length > 0
    ? `@${notifyUserIdList.join(' @')}`
    : ''
  const providerStates = {}

  while (true) {
    try {
      const balances = await getUpstreamBalances({ config })
      const providerList = createProviderList({ balances, lowThresholds, highThresholds })
      const { lowAlertList, highAlertList } = getNextAlertList({ providerList, providerStates })

      if (lowAlertList.length > 0) {
        const text = messageFormat.formatLowBalanceAlert({ alertList: lowAlertList, notifyUserText })
        await telegramTools.sendGroupMessage({ chatId: groupChatId, text })
      }

      if (highAlertList.length > 0) {
        const text = messageFormat.formatHighBalanceAlert({ alertList: highAlertList, notifyUserText })
        await telegramTools.sendGroupMessage({ chatId: groupChatId, text })
      }
    } catch (err) {
      console.error('[流程] 低餘額警報失敗:', err?.message ?? err)
    }

    await tools.sleep(intervalMs)
  }
}

export default startLowBalanceAlertFlow
