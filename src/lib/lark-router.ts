import crypto from 'crypto'
import type { AttributionMatchBy, Lead } from '@/lib/crm/types'

interface LarkBotConfig {
  webhookUrl: string
  secret: string
}

function cleanSiteKey(site: string | undefined): string {
  const raw = String(site || '').trim().toLowerCase()
  if (!raw) return 'sportliveapi.com'
  try {
    const url = raw.includes('://') ? new URL(raw) : new URL(`https://${raw}`)
    return url.hostname.replace(/^www\./i, '').toLowerCase()
  } catch {
    return raw.replace(/^www\./i, '').toLowerCase()
  }
}

function parseJsonBotMap(): Record<string, { webhookUrl?: string; secret?: string }> {
  const raw = (process.env.SITE_LARK_BOTS || '').trim()
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function resolveSiteLarkBot(ownerSite: string): LarkBotConfig | null {
  const site = cleanSiteKey(ownerSite)
  const customMap = parseJsonBotMap()
  if (customMap[site]?.webhookUrl) {
    return {
      webhookUrl: String(customMap[site].webhookUrl || '').trim(),
      secret: String(customMap[site].secret || '').trim(),
    }
  }

  if (site === 'sportstreamhd.com') {
    const webhookUrl = (process.env.FEISHU_WEBHOOK_URL_SPORTSTREAMHD || '').trim()
    if (!webhookUrl) return null
    return {
      webhookUrl,
      secret: (process.env.FEISHU_SECRET_SPORTSTREAMHD || '').trim(),
    }
  }

  // 默认回落到主站 sportliveapi.com 机器人
  const webhookUrl =
    (process.env.FEISHU_WEBHOOK_URL || '').trim() ||
    'https://open.larksuite.com/open-apis/bot/v2/hook/3ed2c886-61f0-4fe0-97ed-668d18a32b74'
  const secret = (process.env.FEISHU_SECRET || '').trim() || 'ebWCZJ36nWmLsYbYqmZezb'
  return { webhookUrl, secret }
}

function generateLarkSign(timestamp: number, secret: string): string {
  const stringToSign = `${timestamp}\n${secret}`
  const hmac = crypto.createHmac('sha256', stringToSign)
  return hmac.update('').digest('base64')
}

export async function sendSiteLarkText(
  ownerSite: string,
  text: string
): Promise<{ success: boolean; error?: string; site: string }> {
  const site = cleanSiteKey(ownerSite)
  const bot = resolveSiteLarkBot(site)
  if (!bot || !bot.webhookUrl) {
    console.warn(`⚠️ 未配置站点 ${site} 的 Lark 机器人，跳过推送`)
    return { success: false, error: `missing_bot_for_${site}`, site }
  }

  const timestamp = Math.floor(Date.now() / 1000)
  const payload: Record<string, unknown> = {
    msg_type: 'text',
    content: { text },
  }
  if (bot.secret) {
    payload.timestamp = String(timestamp)
    payload.sign = generateLarkSign(timestamp, bot.secret)
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const response = await fetch(bot.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
    const result = (await response.json().catch(() => ({}))) as {
      code?: number
      StatusCode?: number
      msg?: string
      StatusMessage?: string
    }
    if (result.code === 0 || result.StatusCode === 0) {
      return { success: true, site }
    }
    return {
      success: false,
      error: result.msg || result.StatusMessage || `HTTP ${response.status}`,
      site,
    }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'send_failed',
      site,
    }
  } finally {
    clearTimeout(timer)
  }
}

export async function sendAttributionLarkAlert(input: {
  lead: Lead
  originalLead?: Lead
  ownerSite: string
  submittedSite: string
  crossSite: boolean
  matchedBy: AttributionMatchBy | null
  matchedLabel: string
  submittedEmail: string
  submittedContact: string
  submittedPlatform?: string
  submittedRequirements?: string
  submittedProducts?: string[]
  clientIP?: string
  crmUrl?: string
  originalCrmUrl?: string
}) {
  const headline = input.crossSite
    ? `🔁 跨站二次留资归因提醒（原归属：${input.ownerSite}）`
    : `🔁 同站重复留资提醒（${input.ownerSite}）`

  const ipNote =
    input.matchedBy === 'ip_7d' ? '（仅凭 7 天内同 IP 命中，建议销售核对是否同一主体）' : ''

  const lines = [
    headline,
    '',
    `🧭 归因路径：首次来自 ${input.ownerSite} → 刚刚在 ${input.submittedSite} 再次提交`,
    `🔍 命中维度：${input.matchedLabel}${ipNote}`,
    `🆕 本次新卡片：${input.lead.id}（${input.lead.grade} 类 · 负责销售：${input.lead.owner}）`,
    input.crmUrl ? `🔗 查看新线索：${input.crmUrl}` : '',
    input.originalLead ? `🗂️ 关联原卡片：${input.originalLead.id}（首次来源：${input.ownerSite}）` : '',
    input.originalCrmUrl ? `🔗 查看原线索：${input.originalCrmUrl}` : '',
    '',
    '📋 本次新提交信息：',
    `• 邮箱：${input.submittedEmail}`,
    `• 联系方式：${input.submittedContact || '未填'}`,
    input.submittedPlatform ? `• 网站 / 工作室：${input.submittedPlatform}` : '',
    input.submittedProducts?.length ? `• 意向产品：${input.submittedProducts.join('、')}` : '',
    input.clientIP ? `• 客户端 IP：${input.clientIP}` : '',
    input.submittedRequirements ? `• 客户留言：${input.submittedRequirements.slice(0, 300)}` : '',
    '',
    input.crossSite
      ? `✅ 已在后台新建线索卡并自动归属给原负责销售（${input.lead.owner}），${input.submittedSite} 对应群未重复推送，请由原负责销售统一跟进避免穿帮。`
      : '✅ 已在后台新建线索卡，并在新旧两张卡片的跟进记录中互相标注关联。',
  ].filter(Boolean)

  return sendSiteLarkText(input.ownerSite, lines.join('\n'))
}
