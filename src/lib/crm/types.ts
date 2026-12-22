export const CONTACT_STATES = ['pending', 'contacted'] as const
export type ContactState = (typeof CONTACT_STATES)[number]

export const QUOTE_STATES = ['unquoted', 'quoted'] as const
export type QuoteState = (typeof QUOTE_STATES)[number]

export const DEAL_STATES = ['pending', 'open', 'won', 'lost'] as const
export type DealState = (typeof DEAL_STATES)[number]

export const LOST_REASONS = [
  '预算低',
  '疑似竞争对手',
  '客户有其他需求',
  '客户已读未回',
  '无法联系上客户',
] as const
export const RETIRED_LOST_REASONS = ['无效线索', '未知原因'] as const
export type LostReason = (typeof LOST_REASONS)[number]

export const SOURCE_CATEGORIES = [
  'website',
  'referral',
  'social',
  'telegram_channel',
  'email_blast',
  'other',
] as const
export type SourceCategory = (typeof SOURCE_CATEGORIES)[number]

export const WEB_SOURCE_CHANNELS = [
  'direct',
  'chatgpt',
  'paid_ad',
  'organic_search',
  'web_referral',
  'other_web',
] as const
export type WebSourceChannel = (typeof WEB_SOURCE_CHANNELS)[number]

export const PAY_CADENCES = ['month', 'quarter', 'half'] as const
export type PayCadence = (typeof PAY_CADENCES)[number]

export const CUSTOMER_TYPES = [
  'sportsbook',
  'live_sports',
  'obs_host',
  'tv',
  'competitor',
  'score_data',
  'animation_live',
  'junk',
] as const
export type CustomerType = (typeof CUSTOMER_TYPES)[number]

export const REGION_CODES = [
  'SEA',
  'CN',
  'HMT',
  'JP_KR',
  'RU',
  'EU_UK',
  'NA',
  'LATAM',
  'SA_ME',
  'AU_NZ',
] as const

export type LeadGrade = 'A' | 'B' | 'C'
export type QuoteLocale = 'zh' | 'zh-TW' | 'en'
export type AttributionMatchBy = 'email' | 'contact' | 'platform' | 'ip_7d'

export interface LeadSaveResult {
  lead: Lead
  originalLead?: Lead
  attributed: boolean
  matchedBy: AttributionMatchBy | null
  matchedLabel: string
  ownerSite: string
  submittedSite: string
  crossSite: boolean
}

export interface LeadEvent {
  at: string
  kind: 'created' | 'status' | 'mail' | 'note'
  text: string
}

export interface Lead {
  id: string
  createdAt: string
  email: string
  contact: string
  platform: string
  products: string[]
  sports: string[]
  regions: string[]
  targetRegions: string[]
  customerType: CustomerType | ''
  stage: string
  streamerType: string
  locale: QuoteLocale
  sourceCategory: SourceCategory
  sourceSite: string
  sourceChannel: WebSourceChannel | ''
  source: string
  clientIps?: string[]
  requirements: string
  grade: LeadGrade
  gradeReason: string
  icebreakerDirection: string
  icebreakerCopy: string
  contactState: ContactState
  infoProvided: boolean
  quoteState: QuoteState
  dealState: DealState
  lostReason: LostReason | '无效线索' | ''
  owner: string
  monthlyFee: string
  payCadence: PayCadence | ''
  lastFollowUpAt: string
  events: LeadEvent[]
}

export interface LeadPatch {
  contactState?: ContactState
  infoProvided?: boolean
  customerType?: CustomerType | ''
  targetRegions?: string[]
  quoteState?: QuoteState
  dealState?: DealState
  lostReason?: string
  sourceCategory?: SourceCategory
  sourceSite?: string
  sourceChannel?: WebSourceChannel | ''
  source?: string
  platform?: string
  owner?: string
  note?: string
  monthlyFee?: string
  payCadence?: PayCadence | ''
  event?: string
}
