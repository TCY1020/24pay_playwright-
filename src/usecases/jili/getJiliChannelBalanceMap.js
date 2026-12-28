import getChannelAllAccountBalance from './getChannelAllAccountBalance.js'

const getJiliChannelBalanceMap = async ({ page, channelNameList }) => {
  const balanceMap = {}

  for (const channelName of channelNameList ?? []) {
    try {
      const balanceData = await getChannelAllAccountBalance({ page, channelName })
      balanceMap[channelName] = balanceData?.balance ?? null
    } catch (err) {
      console.error(`[流程] 查詢 ${channelName} 總餘失敗:`, err?.message ?? err)
      balanceMap[channelName] = null
    }
  }

  return balanceMap
}

export default getJiliChannelBalanceMap
