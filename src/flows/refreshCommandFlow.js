import messageFormat from '../../telegram/messageFormat.js'
import tools from '../../tools.js'
import jiliTools from '../pages/jiliTools.js'
import getJiliChannelBalanceMap from '../usecases/jili/getJiliChannelBalanceMap.js'
import { runJiliChannelProcess, runJiliMarchantNameProcess } from '../usecases/jili/runJiliChannelProcess.js'
import getUpstreamBalances from '../usecases/upstream/getUpstreamBalances.js'

const JILI_ACCOUNT_URL = 'https://ptrcqps9.2424ph.com/#/user_system/user_account'

const runRefreshCommandFlow = async ({
  chatId,
  channelNameList,
  jiliContext,
  telegramTools,
  merchantList,
  config,
}) => {
  const refreshPage = {}
  for (const name of channelNameList) {
    refreshPage[name] = await jiliContext.newPage()
  }

  const channelPromiseList = channelNameList.map(name =>
    runJiliChannelProcess({
      page: refreshPage[name],
      name,
      chatId,
      telegramTools,
    }),
  )

  const hasMerchantList = (merchantList ?? []).length > 0
  if (hasMerchantList) {
    channelPromiseList.push(runJiliMarchantNameProcess({
      page: await jiliContext.newPage(),
      merchantList,
      chatId,
      telegramTools,
    }))
  }

  if (channelPromiseList.length === 0) {
    return '没有需要刷新的通道或商户名称'
  }

  const resultList = await Promise.all(channelPromiseList)
  const rowList = resultList.flatMap(result => Array.isArray(result) ? result : [result])

  const balances = await getUpstreamBalances({ config })
  const jiliReportText = messageFormat.buildRefreshReportText({ rowList })

  let jiliBalanceMap = {}
  let balancePage = null
  try {
    balancePage = await jiliContext.newPage()
    await jiliTools.goToUrl({ page: balancePage, url: JILI_ACCOUNT_URL })
    jiliBalanceMap = await getJiliChannelBalanceMap({
      page: balancePage,
      channelNameList,
    })
  } catch (err) {
    console.error('[流程] 刷新後查詢 Jili 餘額失敗:', err?.message ?? err)
  } finally {
    await balancePage?.close().catch(() => {})
  }

  const jiliBalanceReportText = messageFormat.formatJiliBalanceReport({
    gotymeBalance: tools.formatAmountWithCommas({ amount: jiliBalanceMap.Gotyme ?? 'N/A' }),
    payMayaBalance: tools.formatAmountWithCommas({ amount: jiliBalanceMap.PayMaya ?? 'N/A' }),
    gcashwap_2Balance: tools.formatAmountWithCommas({ amount: jiliBalanceMap['gcashwap-2'] ?? 'N/A' }),
  })

  const upstreamReportText = messageFormat.formatUpstreamBalanceReport({
    fastPayBalance: tools.formatAmountWithCommas({ amount: balances.fastPayBalanceData?.data?.[0]?.totalAmount ?? 'N/A' }),
    fastPayBlackBalance: tools.formatAmountWithCommas({ amount: balances.fastPayBlackBalanceData?.data?.[0]?.totalAmount ?? 'N/A' }),
    tgPayBalance: tools.formatAmountWithCommas({ amount: balances.tgPayBalanceData?.param?.balance ?? 'N/A' }),
    l7PayBalance: tools.formatAmountWithCommas({ amount: balances.l7PayBalanceData?.param?.balance ?? 'N/A' }),
  })

  return `${jiliReportText}\n${jiliBalanceReportText}\n${upstreamReportText}`
}

export default runRefreshCommandFlow
