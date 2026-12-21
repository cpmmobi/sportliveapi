import { NextRequest, NextResponse } from 'next/server'
import { deleteCrmLead, getCrmLead, updateCrmLead } from '@/lib/crm/leads'
import {
  CONTACT_STATES,
  CUSTOMER_TYPES,
  DEAL_STATES,
  PAY_CADENCES,
  QUOTE_STATES,
  SOURCE_CATEGORIES,
  WEB_SOURCE_CHANNELS,
  type ContactState,
  type CustomerType,
  type DealState,
  type LeadPatch,
  type PayCadence,
  type QuoteState,
  type SourceCategory,
  type WebSourceChannel,
} from '@/lib/crm/types'
import { canAccessLead, getQuoteSession } from '@/lib/quote-gate'

export const dynamic = 'force-dynamic'

function deny(status: 401 | 403 = 401) {
  return NextResponse.json(
    { error: status === 403 ? 'forbidden' : 'unauthorized' },
    { status, headers: { 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Cache-Control': 'private, no-store' } }
  )
}

function noStore(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Cache-Control': 'private, no-store' },
  })
}

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const session = getQuoteSession(request)
  if (!session) return deny(401)
  const lead = await getCrmLead(params.id)
  if (!lead) return noStore({ error: 'missing' }, 404)
  if (!canAccessLead(session, lead.owner)) return deny(403)
  return noStore(lead)
}

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const session = getQuoteSession(request)
  if (!session) return deny(401)
  const existing = await getCrmLead(params.id)
  if (!existing) return noStore({ error: 'missing' }, 404)
  if (!canAccessLead(session, existing.owner)) return deny(403)

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return noStore({ error: 'invalid' }, 400)
  }
  const patch: LeadPatch = {}
  if (typeof body.contactState === 'string' && CONTACT_STATES.includes(body.contactState as ContactState)) {
    patch.contactState = body.contactState as ContactState
  }
  if (typeof body.customerType === 'string' && (body.customerType === '' || CUSTOMER_TYPES.includes(body.customerType as CustomerType))) {
    patch.customerType = body.customerType as CustomerType | ''
  }
  if (Array.isArray(body.targetRegions)) {
    patch.targetRegions = body.targetRegions.map((item) => String(item))
  }
  if (typeof body.quoteState === 'string' && QUOTE_STATES.includes(body.quoteState as QuoteState)) {
    patch.quoteState = body.quoteState as QuoteState
  }
  if (typeof body.dealState === 'string' && DEAL_STATES.includes(body.dealState as DealState)) {
    patch.dealState = body.dealState as DealState
  }
  if (typeof body.sourceCategory === 'string' && SOURCE_CATEGORIES.includes(body.sourceCategory as SourceCategory)) {
    patch.sourceCategory = body.sourceCategory as SourceCategory
  }
  if (typeof body.sourceSite === 'string') patch.sourceSite = body.sourceSite
  if (
    typeof body.sourceChannel === 'string' &&
    (body.sourceChannel === '' || WEB_SOURCE_CHANNELS.includes(body.sourceChannel as WebSourceChannel))
  ) {
    patch.sourceChannel = body.sourceChannel as WebSourceChannel | ''
  }
  if (typeof body.source === 'string') patch.source = body.source
  if (typeof body.platform === 'string') patch.platform = body.platform
  // 只有管理员可以重新指派负责销售
  if (typeof body.owner === 'string' && session.role === 'admin') {
    patch.owner = body.owner
  }
  if (typeof body.note === 'string') patch.note = body.note
  if (typeof body.lostReason === 'string') patch.lostReason = body.lostReason
  if (typeof body.monthlyFee === 'string') patch.monthlyFee = body.monthlyFee
  if (typeof body.payCadence === 'string' && (body.payCadence === '' || PAY_CADENCES.includes(body.payCadence as PayCadence))) {
    patch.payCadence = body.payCadence as PayCadence | ''
  }
  if (typeof body.event === 'string') patch.event = body.event

  const result = await updateCrmLead(params.id, patch)
  if ('error' in result) {
    const status = result.error === 'missing' ? 404 : result.error === 'source_locked' ? 403 : 400
    return noStore(result, status)
  }
  return noStore(result)
}

export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  const session = getQuoteSession(request)
  if (!session) return deny(401)
  if (session.role !== 'admin') return deny(403)

  const result = await deleteCrmLead(params.id)
  if ('error' in result) {
    return noStore(result, result.error === 'missing' ? 404 : 400)
  }
  return noStore(result)
}
