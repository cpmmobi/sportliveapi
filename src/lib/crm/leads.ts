import { buildLeadIcebreaker, isPlaceholderPlatform, resolveBrandManager } from '@/lib/lead-icebreaker'
import { gradeLead } from '@/lib/lead-grade'
import { crmStoreEphemeral, withLeads } from './store'
import {
  CONTACT_STATES,
  CUSTOMER_TYPES,
  DEAL_STATES,
  LOST_REASONS,
  PAY_CADENCES,
  QUOTE_STATES,
  REGION_CODES,
  SOURCE_CATEGORIES,
  WEB_SOURCE_CHANNELS,
  type AttributionMatchBy,
  type ContactState,
  type CustomerType,
  type DealState,
  type Lead,
  type LeadPatch,
  type LeadSaveResult,
  type LostReason,
  type PayCadence,
  type QuoteLocale,
  type QuoteState,
  type SourceCategory,
  type WebSourceChannel,
} from './types'

const ID_RE = /^SLA-\d{4}-[a-z0-9]{4}$/
const IP_ATTRIBUTION_WINDOW_MS = 7 * 24 * 60 * 60 * 1000
const IGNORED_PLATFORM_DOMAINS = new Set([
  'example.com',
  'test.com',
  'localhost',
  'gmail.com',
  'qq.com',
  '163.com',
  'hotmail.com',
  'outlook.com',
  'yahoo.com',
  't.me',
  'telegram.org',
  'whatsapp.com',
  'facebook.com',
  'x.com',
  'twitter.com',
  'sportliveapi.com',
  'sportstreamhd.com',
])

const QUOTE_LABEL: Record<QuoteState, string> = {
  unquoted: '未报价',
  quoted: '已报价',
}

const DEAL_LABEL: Record<DealState, string> = {
  pending: '待联系',
  open: '跟进中',
  won: '已成交',
  lost: '未成交',
}

const CUSTOMER_TYPE_LABEL: Record<CustomerType, string> = {
  sportsbook: 'Sportbook',
  live_sports: '体育直播类',
  obs_host: 'OBS主播',
  tv: 'TV客户',
  competitor: '竞争对手',
  score_data: '比分数据类',
  animation_live: '动画直播类',
  junk: '垃圾假线索',
}

const REGION_LABEL: Record<string, string> = {
  SEA: '东南亚',
  CN: '中国大陆',
  HMT: '港澳台',
  JP_KR: '日韩',
  RU: '俄罗斯',
  EU_UK: '欧洲/英国',
  NA: '北美',
  LATAM: '拉美',
  SA_ME: '南亚/中东',
  AU_NZ: '澳新/非洲',
}

function cleanTargetRegions(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of value) {
    const raw = String(item || '').trim().slice(0, 40)
    if (!raw) continue
    const code = (REGION_CODES as readonly string[]).includes(raw) ? raw : raw
    const key = code.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(code)
    if (out.length >= 12) break
  }
  return out
}

function regionSummary(values: string[]) {
  return values.map((id) => REGION_LABEL[id] || id).join('、') || '未填'
}

const SOURCE_CATEGORY_LABEL: Record<SourceCategory, string> = {
  website: '官网留资',
  referral: '客户转介绍',
  social: '社交圈',
  telegram_channel: 'Telegram 频道',
  email_blast: '邮件群发',
  other: '其他',
}

const WEB_CHANNEL_LABEL: Record<WebSourceChannel, string> = {
  direct: '直接访问',
  chatgpt: 'ChatGPT 引荐',
  paid_ad: '付费广告',
  organic_search: '自然搜索',
  web_referral: '外部引荐',
  other_web: '其他',
}

const LEGACY_LOST_MAP: Record<string, LostReason | '无效线索'> = {
  预算不够: '预算低',
  已有频道: '客户有其他需求',
  无回复: '客户已读未回',
  未知原因: '客户已读未回',
  只是问问: '无效线索',
  改期: '客户有其他需求',
}

function nowIso() {
  return new Date().toISOString()
}

function leadId() {
  const now = new Date()
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789'
  let tail = ''
  for (let i = 0; i < 4; i += 1) tail += chars[Math.floor(Math.random() * chars.length)]
  return `SLA-${mm}${dd}-${tail}`
}

function localeOf(value: string | undefined): QuoteLocale {
  if (value === 'en' || value === 'zh-TW') return value
  return 'zh'
}

function cleanList(value: unknown, limit: number) {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => String(item || '').trim())
    .filter(Boolean)
    .slice(0, limit)
}

function cleanPublicIp(value: unknown): string {
  const raw = String(value || '').trim().toLowerCase()
  if (!raw || raw === 'unknown' || raw === '::1' || raw === 'localhost') return ''
  const ip = raw.startsWith('::ffff:') ? raw.slice(7) : raw
  if (
    ip.startsWith('127.') ||
    ip.startsWith('10.') ||
    ip.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ||
    ip.startsWith('fc') ||
    ip.startsWith('fd') ||
    ip.startsWith('fe80:')
  ) {
    return ''
  }
  const v4 = ip.match(/^\d{1,3}(?:\.\d{1,3}){3}$/)
  if (v4) return ip
  if (ip.includes(':') && /^[0-9a-f:]+$/.test(ip) && ip.length >= 6) return ip
  return ''
}

function extractIpsFromText(text: string): string[] {
  const matches = text.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g) || []
  return matches.map((ip) => cleanPublicIp(ip)).filter(Boolean)
}

function isEmailOnlyContact(contact: string): boolean {
  const lower = String(contact || '').trim().toLowerCase()
  if (!lower) return false
  return (
    lower.includes('email only') ||
    lower.includes('无 telegram') ||
    lower.includes('请通过邮箱联系') ||
    lower.includes('請透過郵箱') ||
    lower.includes('請通過郵箱') ||
    (lower.includes('no telegram') && lower.includes('whatsapp'))
  )
}

function normalizeContactKey(contact: string): string {
  const raw = String(contact || '').trim()
  if (!raw) return ''
  const lower = raw.toLowerCase()
  if (['无', 'none', 'email', '邮箱', '待补充', 'n/a', '-'].includes(lower)) return ''
  // 仅邮箱联系不是客户身份标识，不能拿来做跨客户归因
  if (isEmailOnlyContact(raw)) return ''

  // Telegram handle
  const tgMatch =
    raw.match(/t\.me\/([a-zA-Z0-9_]{4,32})/i) ||
    raw.match(/telegram\s*[:：]?\s*@?([a-zA-Z0-9_]{4,32})/i) ||
    raw.match(/^@([a-zA-Z0-9_]{4,32})$/)
  if (tgMatch) return `tg:${tgMatch[1].toLowerCase()}`

  // WhatsApp / phone digits
  const digits = raw.replace(/\D/g, '')
  if (lower.includes('whatsapp') || digits.length >= 7) {
    if (digits.length >= 7 && digits.length <= 16) return `wa:${digits}`
  }

  return lower.length >= 4 ? `raw:${lower}` : ''
}

function normalizePlatformDomain(platform: string): string {
  const raw = String(platform || '').trim().toLowerCase()
  if (!raw || raw.includes('@')) return ''
  const match = raw.match(/(?:https?:\/\/)?(?:www\.)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9-]{2,})+)/i)
  if (!match) return ''
  const host = match[1].replace(/^www\./, '').toLowerCase()
  if (IGNORED_PLATFORM_DOMAINS.has(host) || isPlaceholderPlatform(host)) return ''
  // Reject plain IP-like strings
  if (/^\d+(?:\.\d+)+$/.test(host)) return ''
  return host
}

function leadAllIps(lead: Pick<Lead, 'clientIps' | 'source'>): string[] {
  const set = new Set<string>()
  if (Array.isArray(lead.clientIps)) {
    for (const ip of lead.clientIps) {
      const cleaned = cleanPublicIp(ip)
      if (cleaned) set.add(cleaned)
    }
  }
  for (const ip of extractIpsFromText(lead.source || '')) set.add(ip)
  return Array.from(set)
}

function leadLastActivityMs(lead: Pick<Lead, 'createdAt' | 'events'>): number {
  let latest = Date.parse(lead.createdAt) || 0
  if (Array.isArray(lead.events)) {
    for (const ev of lead.events) {
      const t = Date.parse(ev.at) || 0
      if (t > latest) latest = t
    }
  }
  return latest
}

function lastFollowUpAt(lead: Pick<Lead, 'events'>): string {
  let latest = ''
  let latestMs = 0
  if (!Array.isArray(lead.events)) return ''
  for (const ev of lead.events) {
    if (ev.kind === 'created') continue
    const t = Date.parse(ev.at) || 0
    if (t >= latestMs) {
      latestMs = t
      latest = ev.at
    }
  }
  return latest
}

function contactStateFromDeal(dealState: DealState): ContactState {
  return dealState === 'pending' ? 'pending' : 'contacted'
}

function cleanSite(value: unknown) {
  const raw = String(value || '').trim().slice(0, 120)
  if (!raw) return ''
  try {
    const url = raw.includes('://') ? new URL(raw) : new URL(`https://${raw}`)
    return url.hostname.replace(/^www\./i, '').toLowerCase()
  } catch {
    return raw.replace(/^www\./i, '').toLowerCase()
  }
}

function canonicalOwner(owner?: string) {
  const value = (owner || '').trim().toLowerCase()
  if (value === 'bibby@sportstreamhd.com') return 'bibby@sportliveapi.com'
  return value
}

function defaultOwner(sourceSite?: string) {
  if (sourceSite && sourceSite.toLowerCase().includes('sportstreamhd')) {
    return resolveBrandManager(sourceSite).email
  }
  return (process.env.QUOTE_SMTP_USER || 'elon@sportliveapi.com').trim().toLowerCase()
}

function pushEvent(lead: Lead, kind: Lead['events'][number]['kind'], text: string) {
  lead.events.push({ at: nowIso(), kind, text: text.slice(0, 400) })
  if (lead.events.length > 100) lead.events.splice(0, lead.events.length - 100)
}

function normalizeLostReason(value: unknown): LostReason | '无效线索' | '' {
  const text = String(value || '').trim()
  if ((LOST_REASONS as readonly string[]).includes(text)) return text as LostReason
  if (text === '无效线索') return '无效线索'
  if (text in LEGACY_LOST_MAP) return LEGACY_LOST_MAP[text]
  return ''
}

function inferSourceFields(raw: {
  sourceCategory?: unknown
  sourceSite?: unknown
  sourceChannel?: unknown
  source?: unknown
}): { sourceCategory: SourceCategory; sourceSite: string; sourceChannel: WebSourceChannel | '' } {
  const text = String(raw.source || '').trim()
  const lower = text.toLowerCase()

  let sourceCategory: SourceCategory
  if (typeof raw.sourceCategory === 'string' && (SOURCE_CATEGORIES as readonly string[]).includes(raw.sourceCategory)) {
    sourceCategory = raw.sourceCategory as SourceCategory
  } else if (lower.includes('转介绍')) {
    sourceCategory = 'referral'
  } else if (lower.includes('社交') || lower.includes('朋友圈')) {
    sourceCategory = 'social'
  } else if (lower.includes('telegram') || /\btg\b/.test(lower) || lower.includes('tg频道') || lower.includes('频道')) {
    sourceCategory = 'telegram_channel'
  } else if (lower.includes('邮件群发') || lower.includes('群发邮件') || lower.includes('edm') || lower.includes('cold email')) {
    sourceCategory = 'email_blast'
  } else if (lower.includes('手动添加') || !text) {
    sourceCategory = 'other'
  } else {
    sourceCategory = 'website'
  }

  if (sourceCategory !== 'website') {
    return { sourceCategory, sourceSite: '', sourceChannel: '' }
  }

  const sourceSite = cleanSite(raw.sourceSite) || 'sportliveapi.com'

  let sourceChannel: WebSourceChannel | '' = ''
  if (typeof raw.sourceChannel === 'string' && (WEB_SOURCE_CHANNELS as readonly string[]).includes(raw.sourceChannel)) {
    sourceChannel = raw.sourceChannel as WebSourceChannel
  } else if (lower.includes('chatgpt') || lower.includes('openai')) {
    sourceChannel = 'chatgpt'
  } else if (lower.includes('cpc') || lower.includes('ppc') || lower.includes('付费') || lower.includes('ads') || lower.includes('广告')) {
    sourceChannel = 'paid_ad'
  } else if (
    lower.includes('搜索') ||
    lower.includes('organic') ||
    lower.includes('google') ||
    lower.includes('bing') ||
    lower.includes('必应') ||
    lower.includes('baidu') ||
    lower.includes('百度')
  ) {
    sourceChannel = 'organic_search'
  } else if (lower.includes('direct') || lower.includes('直接')) {
    sourceChannel = 'direct'
  } else if (lower.includes('referral') || lower.includes('引荐')) {
    sourceChannel = 'web_referral'
  } else {
    sourceChannel = 'other_web'
  }

  return { sourceCategory, sourceSite, sourceChannel }
}

/** 兼容旧版单一 status、草稿或纯文本来源，读取时统一映射到完整字段 */
function normalizeLead(raw: Lead & { status?: string; quoteState?: string }): Lead {
  const legacy = typeof raw.status === 'string' ? raw.status : ''
  const platform = String(raw.platform || '').trim()

  const contactState: ContactState = CONTACT_STATES.includes(raw.contactState)
    ? raw.contactState
    : legacy && legacy !== 'new'
      ? 'contacted'
      : 'pending'

  const infoProvided =
    typeof raw.infoProvided === 'boolean'
      ? raw.infoProvided
      : legacy === 'needs_info'
        ? false
        : Boolean(platform)

  const quoteState: QuoteState =
    raw.quoteState === 'quoted'
      ? 'quoted'
      : raw.quoteState === 'unquoted' || raw.quoteState === 'draft'
        ? 'unquoted'
        : legacy === 'quoted' || legacy === 'testing' || legacy === 'won'
          ? 'quoted'
          : 'unquoted'

  let dealState: DealState = DEAL_STATES.includes(raw.dealState)
    ? raw.dealState
    : legacy === 'won'
      ? 'won'
      : legacy === 'lost'
        ? 'lost'
        : 'open'

  // 旧数据：联系=待联系 且 成交=跟进中 → 合并为成交状态「待联系」
  if (dealState === 'open' && contactState === 'pending') {
    dealState = 'pending'
  }

  const lostReason: Lead['lostReason'] =
    dealState === 'lost' ? (normalizeLostReason(raw.lostReason) as Lead['lostReason']) : ''

  const payCadence: PayCadence | '' =
    raw.payCadence && PAY_CADENCES.includes(raw.payCadence) ? raw.payCadence : ''

  const src = inferSourceFields(raw)
  const regions = Array.isArray(raw.regions) ? raw.regions : []
  const customerType: CustomerType | '' = CUSTOMER_TYPES.includes(raw.customerType as CustomerType)
    ? (raw.customerType as CustomerType)
    : ''
  const targetRegions = Array.isArray(raw.targetRegions)
    ? cleanTargetRegions(raw.targetRegions)
    : cleanTargetRegions(regions)

  return {
    id: raw.id,
    createdAt: raw.createdAt,
    email: raw.email,
    contact: raw.contact || '',
    platform,
    products: Array.isArray(raw.products) ? raw.products : [],
    sports: Array.isArray(raw.sports) ? raw.sports : [],
    regions,
    targetRegions,
    customerType,
    stage: raw.stage || '',
    streamerType: raw.streamerType || '',
    locale: localeOf(raw.locale),
    sourceCategory: src.sourceCategory,
    sourceSite: src.sourceSite,
    sourceChannel: src.sourceChannel,
    source: raw.source || '',
    clientIps: leadAllIps({ clientIps: raw.clientIps, source: raw.source || '' }),
    requirements: raw.requirements || '',
    grade: raw.grade,
    gradeReason: raw.gradeReason || '',
    icebreakerDirection: raw.icebreakerDirection || '',
    icebreakerCopy: raw.icebreakerCopy || '',
    contactState: contactStateFromDeal(dealState),
    infoProvided,
    quoteState,
    dealState,
    lostReason,
    owner: canonicalOwner(raw.owner) || defaultOwner(src.sourceSite),
    monthlyFee: raw.monthlyFee || '',
    payCadence,
    lastFollowUpAt: lastFollowUpAt({ events: Array.isArray(raw.events) ? raw.events : [] }),
    events: Array.isArray(raw.events) ? raw.events : [],
  }
}

export function listCrmLeads(ownerFilter?: string) {
  const filterEmail = canonicalOwner(ownerFilter)
  return withLeads((leads) => {
    const normalized = leads
      .map((lead) => normalizeLead(lead as Lead & { status?: string }))
      .filter((lead) => !filterEmail || canonicalOwner(lead.owner) === filterEmail)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    return {
      ephemeral: crmStoreEphemeral(),
      leads: normalized,
    }
  }, false)
}

export function deleteCrmLead(id: string) {
  if (!ID_RE.test(id)) return Promise.resolve({ error: 'invalid' as const })
  return withLeads((leads) => {
    const index = leads.findIndex((item) => item.id === id)
    if (index < 0) return { error: 'missing' as const }
    leads.splice(index, 1)
    return { deleted: true as const, id }
  })
}

export function getCrmLead(id: string) {
  if (!ID_RE.test(id)) return Promise.resolve(null)
  return withLeads((leads) => {
    const found = leads.find((lead) => lead.id === id)
    return found ? normalizeLead(found as Lead & { status?: string }) : null
  }, false)
}

export interface IncomingLeadInput {
  email: string
  contact: string
  platform?: string
  products: string[]
  sports: string[]
  regions: string[]
  stage?: string
  streamerType?: string
  locale?: string
  sourceCategory?: SourceCategory
  sourceSite?: string
  sourceChannel?: WebSourceChannel | ''
  source?: string
  clientIP?: string
  requirements?: string
  owner?: string
  confirmationSent?: boolean
  skipAttribution?: boolean
}

const MATCH_LABEL: Record<AttributionMatchBy, string> = {
  email: '同邮箱',
  contact: '同联系方式',
  platform: '同客户网站域名',
  ip_7d: '7天内同 IP',
}

const PRODUCT_LABEL: Record<string, string> = {
  website_app: '赛事直播线路',
  iptv: '全球体育频道',
  obs_streaming: 'OBS直播流机器人',
}

function formatProductSummary(products: string[], streamerType?: string) {
  const names = products.map((p) => PRODUCT_LABEL[p] || p)
  if (products.includes('obs_streaming') && streamerType) {
    return `${names.join(' + ')}（${streamerType}人）`
  }
  return names.join(' + ')
}

export function saveIncomingLeadWithAttribution(input: IncomingLeadInput): Promise<LeadSaveResult> {
  const email = input.email.trim().toLowerCase()
  const contact = input.contact.trim().slice(0, 160)
  const products = cleanList(input.products, 6)
  const sports = cleanList(input.sports, 20)
  const platform = (input.platform || '').trim().slice(0, 300)
  const graded = gradeLead({
    useCase: products.join(','),
    projectStage: input.stage,
    sportsInterests: sports,
  })
  const src = inferSourceFields({
    sourceCategory: input.sourceCategory ?? 'website',
    sourceSite: input.sourceSite,
    sourceChannel: input.sourceChannel,
    source: input.source,
  })
  const submittedSite = src.sourceSite || cleanSite(input.sourceSite) || 'sportliveapi.com'
  const icebreaker = buildLeadIcebreaker({
    grade: graded.grade,
    useCase: products.join(','),
    projectStage: input.stage,
    sportsInterests: sports,
    platform,
    targetCountries: input.regions.join(','),
    locale: input.locale,
    sourceSite: submittedSite,
  })
  const incomingIp =
    cleanPublicIp(input.clientIP) || extractIpsFromText(input.source || '')[0] || ''
  const incomingContactKey = normalizeContactKey(contact)
  const incomingPlatformDomain = normalizePlatformDomain(platform)

  return withLeads((leads) => {
    const normalizedAll = leads.map((raw, idx) => ({
      idx,
      lead: normalizeLead(raw as Lead & { status?: string }),
    }))
    // First-Touch：按首次创建时间从早到晚查找，优先归因给最早留资的站点卡片
    const byOldest = [...normalizedAll].sort((a, b) =>
      a.lead.createdAt < b.lead.createdAt ? -1 : a.lead.createdAt > b.lead.createdAt ? 1 : 0
    )

    let matchedEntry: { idx: number; lead: Lead } | undefined
    let matchedBy: AttributionMatchBy | null = null
    let staleIpHint: { id: string; site: string; date: string } | null = null

    if (!input.skipAttribution) {
      // 1. 强关联：邮箱（永久）
      matchedEntry = byOldest.find(({ lead }) => lead.email.toLowerCase() === email)
      if (matchedEntry) matchedBy = 'email'

      // 2. 强关联：联系方式（归一化 TG / WhatsApp，永久）
      if (!matchedEntry && incomingContactKey) {
        matchedEntry = byOldest.find(
          ({ lead }) => normalizeContactKey(lead.contact) === incomingContactKey
        )
        if (matchedEntry) matchedBy = 'contact'
      }

      // 3. 强关联：客户自有网站域名（永久）
      if (!matchedEntry && incomingPlatformDomain) {
        matchedEntry = byOldest.find(
          ({ lead }) => normalizePlatformDomain(lead.platform) === incomingPlatformDomain
        )
        if (matchedEntry) matchedBy = 'platform'
      }

      // 4. 弱关联：IP（7 天窗口内归因；超过 7 天仅记软提示不合并）
      if (!matchedEntry && incomingIp) {
        const now = Date.now()
        const ipMatches = byOldest.filter(({ lead }) => leadAllIps(lead).includes(incomingIp))
        const recentIpMatch = ipMatches.find(
          ({ lead }) => now - leadLastActivityMs(lead) <= IP_ATTRIBUTION_WINDOW_MS
        )
        if (recentIpMatch) {
          matchedEntry = recentIpMatch
          matchedBy = 'ip_7d'
        } else if (ipMatches.length > 0) {
          const oldestIpLead = ipMatches[0].lead
          staleIpHint = {
            id: oldestIpLead.id,
            site: oldestIpLead.sourceSite || 'sportliveapi.com',
            date: oldestIpLead.createdAt.slice(0, 10),
          }
        }
      }
    }

    if (matchedEntry && matchedBy) {
      const existing = matchedEntry.lead
      const ownerSite = existing.sourceSite || 'sportliveapi.com'
      const crossSite = submittedSite !== ownerSite
      const matchedLabel = MATCH_LABEL[matchedBy]
      const attributedOwner = canonicalOwner(existing.owner) || defaultOwner(ownerSite)

      // 补充新的 IP（去重保留最多 10 个）
      const nextIps = new Set(leadAllIps(existing))
      if (incomingIp) nextIps.add(incomingIp)
      existing.clientIps = Array.from(nextIps).slice(-10)

      // 若原卡缺失联系方式或网站信息，用新提交补全（不覆盖已有内容，也不改首次来源）
      if (!existing.contact && contact) existing.contact = contact
      if (!existing.platform && platform) {
        existing.platform = platform
        existing.infoProvided = true
      }

      // 破冰话术按首次归属站点（负责销售）生成，避免跨站跟进穿帮
      const attributedIcebreaker = crossSite
        ? buildLeadIcebreaker({
            grade: graded.grade,
            useCase: products.join(','),
            projectStage: input.stage,
            sportsInterests: sports,
            platform,
            targetCountries: input.regions.join(','),
            locale: input.locale,
            sourceSite: ownerSite,
          })
        : icebreaker

      // 重复留资同样在后台新建一张独立卡片，方便列表直接看到最新需求和产品
      const newLead: Lead = {
        id: uniqueId(leads),
        createdAt: nowIso(),
        email,
        contact,
        platform,
        products,
        sports,
        regions: cleanList(input.regions, 12),
        targetRegions: cleanTargetRegions(input.regions),
        customerType: '',
        stage: (input.stage || '').trim().slice(0, 40),
        streamerType: (input.streamerType || '').trim().slice(0, 20),
        locale: localeOf(input.locale),
        sourceCategory: src.sourceCategory,
        sourceSite: src.sourceSite,
        sourceChannel: src.sourceChannel,
        source: (input.source || '').trim().slice(0, 160),
        clientIps: incomingIp ? [incomingIp] : [],
        requirements: (input.requirements || '').trim().slice(0, 1000),
        grade: graded.grade,
        gradeReason: graded.reason,
        icebreakerDirection: attributedIcebreaker.direction,
        icebreakerCopy: attributedIcebreaker.copyText,
        contactState: 'pending',
        infoProvided: Boolean(platform),
        quoteState: 'unquoted',
        dealState: 'pending',
        lostReason: '',
        owner: attributedOwner,
        monthlyFee: '',
        payCadence: '',
        lastFollowUpAt: '',
        events: [],
      }

      pushEvent(newLead, 'created', `新线索 · ${graded.grade} 类 · ${graded.reason}`)
      pushEvent(
        newLead,
        'note',
        crossSite
          ? `🔁 跨站二次留资（首次归属：${ownerSite} · 负责销售：${attributedOwner} · 关联原卡 ${existing.id} · 命中：${matchedLabel}）`
          : `🔁 同站再次留资（关联原卡 ${existing.id} · 命中：${matchedLabel}）`
      )
      if (input.confirmationSent !== false) {
        pushEvent(newLead, 'mail', '确认信已触发发送')
      }

      const productSummary = formatProductSummary(products, newLead.streamerType)
      const summaryParts = [
        productSummary ? `产品:${productSummary}` : '',
        email !== existing.email ? `新邮箱:${email}` : '',
        contact && normalizeContactKey(contact) !== normalizeContactKey(existing.contact)
          ? `新联系:${contact}`
          : '',
        platform && platform !== existing.platform ? `网站/工作室:${platform}` : '',
        input.requirements ? `留言:${input.requirements.trim().slice(0, 120)}` : '',
      ].filter(Boolean)

      const eventText = crossSite
        ? `跨站二次留资（${submittedSite} · 命中：${matchedLabel}），已新建关联卡片 ${newLead.id}${summaryParts.length ? ` · ${summaryParts.join('；')}` : ''}`
        : `同站再次留资（${submittedSite} · 命中：${matchedLabel}），已新建关联卡片 ${newLead.id}${summaryParts.length ? ` · ${summaryParts.join('；')}` : ''}`
      pushEvent(existing, 'note', eventText)
      leads[matchedEntry.idx] = existing
      leads.push(newLead)

      return {
        lead: newLead,
        originalLead: existing,
        attributed: true,
        matchedBy,
        matchedLabel,
        ownerSite,
        submittedSite,
        crossSite,
      }
    }

    const lead: Lead = {
      id: uniqueId(leads),
      createdAt: nowIso(),
      email,
      contact,
      platform,
      products,
      sports,
      regions: cleanList(input.regions, 12),
      targetRegions: cleanTargetRegions(input.regions),
      customerType: '',
      stage: (input.stage || '').trim().slice(0, 40),
      streamerType: (input.streamerType || '').trim().slice(0, 20),
      locale: localeOf(input.locale),
      sourceCategory: src.sourceCategory,
      sourceSite: src.sourceSite,
      sourceChannel: src.sourceChannel,
      source: (input.source || '').trim().slice(0, 160),
      clientIps: incomingIp ? [incomingIp] : [],
      requirements: (input.requirements || '').trim().slice(0, 1000),
      grade: graded.grade,
      gradeReason: graded.reason,
      icebreakerDirection: icebreaker.direction,
      icebreakerCopy: icebreaker.copyText,
      contactState: 'pending',
      infoProvided: Boolean(platform),
      quoteState: 'unquoted',
      dealState: 'pending',
      lostReason: '',
      owner: canonicalOwner(input.owner) || defaultOwner(submittedSite),
      monthlyFee: '',
      payCadence: '',
      lastFollowUpAt: '',
      events: [],
    }
    pushEvent(lead, 'created', `新线索 · ${graded.grade} 类 · ${graded.reason}`)
    if (staleIpHint) {
      pushEvent(
        lead,
        'note',
        `软提示：历史同 IP 曾于 ${staleIpHint.date} 在 ${staleIpHint.site} 留资（线索 ${staleIpHint.id}），因超过 7 天且邮箱/联系方式不同已单独建卡`
      )
    }
    if (input.confirmationSent !== false) {
      pushEvent(
        lead,
        'mail',
        '确认信交给 support@sportliveapi.com 发送'
      )
    }
    leads.push(lead)
    return {
      lead,
      attributed: false,
      matchedBy: null,
      matchedLabel: '',
      ownerSite: lead.sourceSite || 'sportliveapi.com',
      submittedSite,
      crossSite: false,
    }
  })
}

export async function saveIncomingLead(input: IncomingLeadInput): Promise<Lead> {
  const result = await saveIncomingLeadWithAttribution(input)
  return result.lead
}

function uniqueId(leads: Lead[]) {
  let id = leadId()
  while (leads.some((lead) => lead.id === id)) id = leadId()
  return id
}

export function createManualLead(input: IncomingLeadInput) {
  return saveIncomingLead({
    ...input,
    sourceCategory: input.sourceCategory || 'other',
    source: input.source || '',
    confirmationSent: false,
  })
}

export async function guardLeadMail(leadId: unknown, _kind: 'quote' | 'details') {
  if (leadId == null || leadId === '') return null
  if (typeof leadId !== 'string' || !ID_RE.test(leadId)) return 'invalid_lead'
  return null
}

export function recordLeadMail(leadId: unknown, kind: 'quote' | 'details', text: string) {
  if (typeof leadId !== 'string' || !ID_RE.test(leadId)) return Promise.resolve(null)
  if (kind === 'quote') {
    return updateCrmLead(leadId, { quoteState: 'quoted', event: text })
  }
  return updateCrmLead(leadId, { event: text })
}

export function updateCrmLead(id: string, patch: LeadPatch) {
  if (!ID_RE.test(id)) return Promise.resolve({ error: 'invalid' as const })
  return withLeads((leads) => {
    const index = leads.findIndex((item) => item.id === id)
    if (index < 0) return { error: 'missing' as const }

    const lead = normalizeLead(leads[index] as Lead & { status?: string })

    if (patch.contactState !== undefined && !CONTACT_STATES.includes(patch.contactState)) {
      return { error: 'invalid' as const }
    }
    if (patch.quoteState !== undefined && !QUOTE_STATES.includes(patch.quoteState)) {
      return { error: 'invalid' as const }
    }
    if (patch.dealState !== undefined && !DEAL_STATES.includes(patch.dealState)) {
      return { error: 'invalid' as const }
    }
    if (patch.sourceCategory !== undefined && !SOURCE_CATEGORIES.includes(patch.sourceCategory)) {
      return { error: 'invalid' as const }
    }
    if (
      patch.sourceChannel !== undefined &&
      patch.sourceChannel !== '' &&
      !WEB_SOURCE_CHANNELS.includes(patch.sourceChannel)
    ) {
      return { error: 'invalid' as const }
    }

    if (
      (patch.sourceCategory !== undefined ||
        patch.sourceSite !== undefined ||
        patch.sourceChannel !== undefined ||
        patch.source !== undefined) &&
      lead.sourceCategory !== 'other'
    ) {
      return { error: 'source_locked' as const }
    }

    const mappedDeal =
      patch.dealState ??
      (patch.contactState === 'pending'
        ? 'pending'
        : patch.contactState === 'contacted' && lead.dealState === 'pending'
          ? 'open'
          : lead.dealState)
    const autoOpen =
      patch.dealState === undefined &&
      patch.contactState === undefined &&
      lead.dealState === 'pending' &&
      (patch.quoteState === 'quoted' || Boolean((patch.event || '').trim()))
    const nextDeal = autoOpen ? 'open' : mappedDeal
    let nextLostReason: Lead['lostReason'] = ''
    if (nextDeal === 'lost') {
      const candidate = patch.lostReason !== undefined ? patch.lostReason : lead.lostReason
      const keepingRetired = candidate === lead.lostReason && candidate === '无效线索'
      if (!(LOST_REASONS as readonly string[]).includes(candidate) && !keepingRetired) {
        return { error: 'lost_reason' as const }
      }
      nextLostReason = candidate as Lead['lostReason']
      const changingToOtherNeed = nextLostReason === '客户有其他需求' && lead.lostReason !== '客户有其他需求'
      if (changingToOtherNeed && !(patch.note || '').trim()) {
        return { error: 'note_required' as const }
      }
    }

    if (patch.owner !== undefined) {
      const owner = canonicalOwner(patch.owner).slice(0, 80)
      if (owner && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner)) return { error: 'invalid' as const }
      if (owner && owner !== lead.owner) {
        pushEvent(lead, 'status', `负责销售改为 ${owner}`)
        lead.owner = owner
      }
    }

    if (patch.monthlyFee !== undefined) {
      lead.monthlyFee = patch.monthlyFee.trim().slice(0, 20)
    }
    if (patch.payCadence !== undefined) {
      if (patch.payCadence && !PAY_CADENCES.includes(patch.payCadence)) return { error: 'invalid' as const }
      lead.payCadence = patch.payCadence
    }

    const changes: string[] = []

    if (patch.platform !== undefined) {
      const prevPlatform = lead.platform
      const nextPlatform = patch.platform.trim().slice(0, 300)
      if (nextPlatform !== prevPlatform) {
        lead.platform = nextPlatform
        changes.push(`网站 / 工作室：${nextPlatform || '清空'}`)
      }
    }

    if (patch.customerType !== undefined) {
      const nextType = patch.customerType === '' || CUSTOMER_TYPES.includes(patch.customerType)
        ? patch.customerType
        : null
      if (nextType === null) return { error: 'invalid' as const }
      if (nextType !== lead.customerType) {
        const prevLabel = lead.customerType ? CUSTOMER_TYPE_LABEL[lead.customerType] : '未填'
        const nextLabel = nextType ? CUSTOMER_TYPE_LABEL[nextType] : '未填'
        changes.push(`客户类型：${prevLabel} → ${nextLabel}`)
        lead.customerType = nextType
      }
    }

    if (patch.targetRegions !== undefined) {
      const nextRegions = cleanTargetRegions(patch.targetRegions)
      const prev = regionSummary(lead.targetRegions)
      const next = regionSummary(nextRegions)
      if (prev !== next) {
        changes.push(`目标国家：${prev} → ${next}`)
        lead.targetRegions = nextRegions
      }
    }

    // 仅“其他”未归类线索允许补充归类一次
    if (
      patch.sourceCategory !== undefined ||
      patch.sourceSite !== undefined ||
      patch.sourceChannel !== undefined ||
      patch.source !== undefined
    ) {
      const nextCat = patch.sourceCategory ?? lead.sourceCategory
      const prevDesc = formatSourceSummary(lead)
      lead.sourceCategory = nextCat
      if (nextCat === 'website') {
        if (patch.sourceSite !== undefined) lead.sourceSite = cleanSite(patch.sourceSite) || 'sportliveapi.com'
        else if (!lead.sourceSite) lead.sourceSite = 'sportliveapi.com'
        if (patch.sourceChannel !== undefined) lead.sourceChannel = patch.sourceChannel
        else if (!lead.sourceChannel) lead.sourceChannel = 'direct'
      } else {
        lead.sourceSite = ''
        lead.sourceChannel = ''
      }
      if (patch.source !== undefined) {
        lead.source = patch.source.trim().slice(0, 160)
      }
      const nextDesc = formatSourceSummary(lead)
      if (nextDesc !== prevDesc) {
        changes.push(`线索来源：${prevDesc} → ${nextDesc}`)
      }
    }

    if (patch.quoteState !== undefined && patch.quoteState !== lead.quoteState) {
      changes.push(`报价：${QUOTE_LABEL[lead.quoteState]} → ${QUOTE_LABEL[patch.quoteState]}`)
      lead.quoteState = patch.quoteState
    }

    if (nextDeal !== lead.dealState) {
      const tail = nextDeal === 'lost' ? ` · ${nextLostReason}` : ''
      changes.push(`成交状态：${DEAL_LABEL[lead.dealState]} → ${DEAL_LABEL[nextDeal]}${tail}`)
      lead.dealState = nextDeal
      lead.lostReason = nextLostReason
    } else if (nextDeal === 'lost' && nextLostReason !== lead.lostReason) {
      changes.push(`未成交原因：${lead.lostReason || '未填'} → ${nextLostReason}`)
      lead.lostReason = nextLostReason
    } else if (nextDeal !== 'lost') {
      lead.lostReason = ''
    }
    lead.contactState = contactStateFromDeal(lead.dealState)

    if (changes.length) {
      pushEvent(lead, 'status', changes.join('；'))
    }

    const note = (patch.note || '').trim()
    if (note) pushEvent(lead, 'note', note.slice(0, 400))
    const event = (patch.event || '').trim()
    if (event) pushEvent(lead, 'mail', event.slice(0, 400))

    lead.lastFollowUpAt = lastFollowUpAt(lead)
    leads[index] = lead
    return { lead }
  })
}

function formatSourceSummary(lead: Pick<Lead, 'sourceCategory' | 'sourceSite' | 'sourceChannel' | 'source'>) {
  const base = SOURCE_CATEGORY_LABEL[lead.sourceCategory] || '其他'
  if (lead.sourceCategory === 'website') {
    const channel = lead.sourceChannel ? WEB_CHANNEL_LABEL[lead.sourceChannel] : ''
    return [base, channel, lead.sourceSite].filter(Boolean).join(' · ')
  }
  return lead.source ? `${base}（${lead.source}）` : base
}
