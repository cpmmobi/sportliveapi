import { createHash, timingSafeEqual } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { waitUntil } from '@vercel/functions'
import { saveIncomingLeadWithAttribution } from '@/lib/crm/leads'
import { sendLeadConfirmation } from '@/lib/lead-confirmation-mail'
import { resolveSalesContact } from '@/lib/sales-contact'
import {
  SOURCE_CATEGORIES,
  WEB_SOURCE_CHANNELS,
  type SourceCategory,
  type WebSourceChannel,
} from '@/lib/crm/types'
import { sendAttributionLarkAlert } from '@/lib/lark-router'

export const dynamic = 'force-dynamic'

const VALID_PRODUCTS = new Set(['website_app', 'iptv', 'obs_streaming'])

function sameSecret(left: string, right: string) {
  const a = createHash('sha256').update(left).digest()
  const b = createHash('sha256').update(right).digest()
  return timingSafeEqual(a, b)
}

function noStore(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Cache-Control': 'private, no-store' },
  })
}

function extractHost(value: unknown): string {
  const raw = String(value || '').trim()
  if (!raw) return ''
  try {
    const url = raw.includes('://') ? new URL(raw) : new URL(`https://${raw}`)
    const host = url.hostname.replace(/^www\./i, '').toLowerCase()
    if (host === 'localhost' || host === '127.0.0.1') return ''
    return host
  } catch {
    const cleaned = raw.replace(/^www\./i, '').toLowerCase().slice(0, 120)
    if (cleaned === 'localhost' || cleaned === '127.0.0.1') return ''
    return cleaned
  }
}

interface RawUserSource {
  source?: string
  medium?: string
  campaign?: string
  keyword?: string
  keywordSource?: string
  referrer?: string
  landingPage?: string
  gclid?: string
  fbclid?: string
  msclkid?: string
}

function classifyChannelFromUserSource(us: RawUserSource | undefined): WebSourceChannel {
  if (!us) return 'other_web'
  const src = String(us.source || '').toLowerCase()
  const med = String(us.medium || '').toLowerCase()
  const ref = String(us.referrer || '').toLowerCase()
  const lp = String(us.landingPage || '').toLowerCase()

  if (src.includes('chatgpt') || src.includes('openai') || ref.includes('chatgpt.com') || ref.includes('chat.openai.com')) {
    return 'chatgpt'
  }
  if (
    us.gclid ||
    us.fbclid ||
    us.msclkid ||
    lp.includes('gclid=') ||
    lp.includes('msclkid=') ||
    lp.includes('fbclid=') ||
    med === 'cpc' ||
    med === 'ppc' ||
    med === 'paid' ||
    med === 'paid_search' ||
    med === 'display' ||
    us.keywordSource === 'paid'
  ) {
    return 'paid_ad'
  }
  if (
    med === 'organic' ||
    ['google', 'bing', 'baidu', 'sogou', '360', 'soso', 'shenma', 'yahoo', 'yandex', 'duckduckgo'].some((e) =>
      src.includes(e)
    )
  ) {
    return 'organic_search'
  }
  if (src === 'direct' || med === 'direct' || (!src && !ref)) {
    return 'direct'
  }
  if (med === 'referral' || ref) {
    return 'web_referral'
  }
  return 'other_web'
}

export async function POST(request: NextRequest) {
  const configuredKey = (process.env.CRM_INGEST_KEY || '').trim()
  if (!configuredKey) {
    return noStore({ error: 'ingest_not_configured' }, 503)
  }

  const authHeader = request.headers.get('authorization') || ''
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  const headerKey = (request.headers.get('x-crm-ingest-key') || '').trim()
  const supplied = bearer || headerKey
  if (!supplied || !sameSecret(supplied, configuredKey)) {
    return noStore({ error: 'unauthorized' }, 401)
  }

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return noStore({ error: 'invalid_json' }, 400)
  }

  const email = String(body.email || '').trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return noStore({ error: 'invalid_email' }, 400)
  }

  const userSource =
    body.userSource && typeof body.userSource === 'object'
      ? (body.userSource as RawUserSource)
      : undefined

  const sourceCategory: SourceCategory =
    typeof body.sourceCategory === 'string' &&
    (SOURCE_CATEGORIES as readonly string[]).includes(body.sourceCategory)
      ? (body.sourceCategory as SourceCategory)
      : 'website'

  const sourceSite =
    extractHost(body.sourceSite) ||
    extractHost(userSource?.landingPage) ||
    extractHost(request.headers.get('origin')) ||
    'external'

  let sourceChannel: WebSourceChannel | '' = ''
  if (sourceCategory === 'website') {
    if (
      typeof body.sourceChannel === 'string' &&
      (WEB_SOURCE_CHANNELS as readonly string[]).includes(body.sourceChannel)
    ) {
      sourceChannel = body.sourceChannel as WebSourceChannel
    } else if (userSource) {
      sourceChannel = classifyChannelFromUserSource(userSource)
    } else {
      sourceChannel = 'other_web'
    }
  }

  const clientIP = String(body.clientIP || '').trim()
  const fallbackSource = [
    userSource?.source && userSource.source !== 'direct' ? userSource.source : '',
    userSource?.campaign ? `活动:${userSource.campaign}` : '',
    userSource?.keyword ? `关键词:${userSource.keyword}` : '',
    clientIP,
  ]
    .filter(Boolean)
    .join(' · ')

  const rawProducts = Array.isArray(body.products)
    ? body.products.map((item) => String(item).trim()).filter((item) => VALID_PRODUCTS.has(item))
    : typeof body.useCase === 'string'
      ? body.useCase
          .split(',')
          .map((item) => item.trim())
          .filter((item) => VALID_PRODUCTS.has(item))
      : []

  const sports = Array.isArray(body.sports)
    ? body.sports.map((item) => String(item).trim()).filter(Boolean)
    : []

  const regions = Array.isArray(body.regions)
    ? body.regions.map((item) => String(item).trim()).filter(Boolean)
    : typeof body.targetCountries === 'string'
      ? body.targetCountries
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
      : []

  const contact = String(body.contact || '')
  const platform = String(body.platform || '')
  const requirements = String(body.requirements || '')

  const result = await saveIncomingLeadWithAttribution({
    email,
    contact,
    platform,
    products: rawProducts,
    sports,
    regions,
    stage: String(body.stage || ''),
    streamerType: String(body.streamerType || ''),
    locale: String(body.locale || 'zh'),
    sourceCategory,
    sourceSite,
    sourceChannel,
    source: String(body.source || fallbackSource || sourceSite),
    clientIP,
    requirements,
    confirmationSent: true,
  })

  if (body.confirmationSent !== true) {
    waitUntil(
      sendLeadConfirmation({
        to: email,
        locale: String(body.locale || 'zh'),
        contactMethod: contact,
        owner: result.lead.owner,
      }).then((mailResult) => {
        if (!mailResult.sent) {
          console.error('主站确认信发送失败:', mailResult.error)
        }
      })
    )
  }

  // 跨站归因命中：由主站 CRM 直接推送给原归属站点的 Lark 机器人，调用方站点不再推自己的群
  let larkRoutedByCrm = false
  if (result.attributed && result.crossSite && body.dryRunLark !== true) {
    const crmOrigin = (process.env.NEXT_PUBLIC_SITE_URL || request.nextUrl.origin).replace(/\/$/, '')
    const routed = await sendAttributionLarkAlert({
      lead: result.lead,
      originalLead: result.originalLead,
      ownerSite: result.ownerSite,
      submittedSite: result.submittedSite,
      crossSite: true,
      matchedBy: result.matchedBy,
      matchedLabel: result.matchedLabel,
      submittedEmail: email,
      submittedContact: contact,
      submittedPlatform: platform,
      submittedRequirements: requirements,
      submittedProducts: rawProducts,
      clientIP,
      crmUrl: `${crmOrigin}/private/leads#${result.lead.id}`,
      originalCrmUrl: result.originalLead ? `${crmOrigin}/private/leads#${result.originalLead.id}` : undefined,
    })
    larkRoutedByCrm = routed.success
    if (!routed.success) {
      console.error('⚠️ 跨站归因 Lark 推送失败:', routed)
    }
  }

  return noStore(
    {
      ok: true,
      id: result.lead.id,
      originalLeadId: result.originalLead?.id || null,
      grade: result.lead.grade,
      sourceSite: result.lead.sourceSite,
      sourceChannel: result.lead.sourceChannel,
      attributed: result.attributed,
      matchedBy: result.matchedBy,
      matchedLabel: result.matchedLabel,
      ownerSite: result.ownerSite,
      submittedSite: result.submittedSite,
      crossSite: result.crossSite,
      larkRoutedByCrm,
      owner: result.lead.owner,
      manager: resolveSalesContact(result.lead.owner),
    },
    201
  )
}
