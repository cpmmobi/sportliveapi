import { NextRequest, NextResponse } from 'next/server'
import { createManualLead, listCrmLeads } from '@/lib/crm/leads'
import {
  SOURCE_CATEGORIES,
  WEB_SOURCE_CHANNELS,
  type SourceCategory,
  type WebSourceChannel,
} from '@/lib/crm/types'
import { getQuoteSession } from '@/lib/quote-gate'

export const dynamic = 'force-dynamic'

const PRODUCTS = new Set(['website_app', 'iptv', 'obs_streaming'])

function deny() {
  return NextResponse.json(
    { error: 'unauthorized' },
    { status: 401, headers: { 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Cache-Control': 'private, no-store' } }
  )
}

function noStore(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Cache-Control': 'private, no-store' },
  })
}

export async function GET(request: NextRequest) {
  const session = getQuoteSession(request)
  if (!session) return deny()
  // 销售只能看自己的线索；邮箱缺失时不回落成“看全部”
  const ownerFilter = session.role === 'sales' ? session.email || '__no_sales_email__' : undefined
  const data = await listCrmLeads(ownerFilter)
  return noStore({ ...data, me: session })
}

export async function POST(request: NextRequest) {
  const session = getQuoteSession(request)
  if (!session) return deny()
  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return noStore({ error: 'invalid' }, 400)
  }
  const email = String(body.email || '').trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return noStore({ error: 'invalid' }, 400)
  const products = Array.isArray(body.products)
    ? body.products.map((item) => String(item)).filter((item) => PRODUCTS.has(item))
    : []
  if (!products.length) return noStore({ error: 'invalid' }, 400)

  const sourceCategory =
    typeof body.sourceCategory === 'string' && (SOURCE_CATEGORIES as readonly string[]).includes(body.sourceCategory)
      ? (body.sourceCategory as SourceCategory)
      : 'other'
  const sourceChannel =
    typeof body.sourceChannel === 'string' && (WEB_SOURCE_CHANNELS as readonly string[]).includes(body.sourceChannel)
      ? (body.sourceChannel as WebSourceChannel)
      : ''

  const requestedOwner = typeof body.owner === 'string' ? body.owner.trim().toLowerCase() : ''
  const owner =
    session.role === 'sales'
      ? session.email
      : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requestedOwner)
        ? requestedOwner
        : undefined

  const lead = await createManualLead({
    email,
    contact: String(body.contact || ''),
    platform: String(body.platform || ''),
    products,
    sports: Array.isArray(body.sports) ? body.sports.map((item) => String(item)) : [],
    regions: Array.isArray(body.regions) ? body.regions.map((item) => String(item)) : [],
    stage: String(body.stage || ''),
    streamerType: String(body.streamerType || ''),
    locale: String(body.locale || 'zh'),
    sourceCategory,
    sourceSite: String(body.sourceSite || ''),
    sourceChannel,
    source: String(body.source || ''),
    requirements: String(body.requirements || ''),
    owner,
  })
  return noStore({ lead }, 201)
}
