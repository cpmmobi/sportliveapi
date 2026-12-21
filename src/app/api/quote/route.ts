import { NextRequest, NextResponse } from 'next/server'
import { isQuoteLocale } from '@/lib/quote-letter'
import { canAccessLead, getQuoteSession } from '@/lib/quote-gate'
import { getCrmLead, guardLeadMail, recordLeadMail } from '@/lib/crm/leads'
import {
  listConfiguredSalesSenders,
  listSalesEmails,
  sendDetailsMail,
  sendQuoteMail,
} from '@/lib/quote-mail'

const PREVIEW_ORIGINS = new Set(['http://127.0.0.1:8765', 'http://localhost:8765'])

function resolveAccess(request: NextRequest) {
  const session = getQuoteSession(request)
  if (session) return { allowed: true as const, session }
  if (process.env.NODE_ENV === 'development') return { allowed: true as const, session: null }
  return { allowed: false as const, session: null }
}

function deny(request: NextRequest, status: 401 | 403 = 401) {
  return withCors(
    request,
    NextResponse.json(
      { sent: false, error: status === 403 ? 'forbidden' : 'unauthorized' },
      { status, headers: { 'X-Robots-Tag': 'noindex, nofollow, noarchive' } }
    )
  )
}

function withCors(request: NextRequest, response: NextResponse) {
  const origin = request.headers.get('origin') || ''
  if (PREVIEW_ORIGINS.has(origin)) {
    response.headers.set('Access-Control-Allow-Origin', origin)
    response.headers.set('Vary', 'Origin')
    response.headers.set('Access-Control-Allow-Headers', 'Content-Type')
    response.headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  }
  return response
}

export function OPTIONS(request: NextRequest) {
  return withCors(request, new NextResponse(null, { status: 204 }))
}

export function GET(request: NextRequest) {
  const access = resolveAccess(request)
  if (!access.allowed) return deny(request, 401)
  const allSales = listSalesEmails()
  const allConfigured = listConfiguredSalesSenders()
  const session = access.session
  const sales =
    session && session.role === 'sales' && session.email
      ? allSales.filter((email) => email === session.email)
      : allSales
  const configuredSenders =
    session && session.role === 'sales' && session.email
      ? allConfigured.filter((email) => email === session.email)
      : allConfigured
  return withCors(request, NextResponse.json({ sales, configuredSenders, me: session }))
}

export async function POST(request: NextRequest) {
  const access = resolveAccess(request)
  if (!access.allowed) return deny(request, 401)
  const session = access.session
  const sales = listSalesEmails()
  let body: { from?: string; to?: string; locale?: unknown; pdfBase64?: string; kind?: string; leadId?: string }
  try {
    body = await request.json()
  } catch {
    return withCors(request, NextResponse.json({ sent: false, error: 'invalid' }, { status: 400 }))
  }

  const from = String(body.from || '').trim().toLowerCase()
  const to = String(body.to || '').trim().toLowerCase()
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)
  if (!sales.includes(from) || !emailOk) {
    return withCors(request, NextResponse.json({ sent: false, error: 'invalid' }, { status: 400 }))
  }
  if (session && session.role === 'sales' && session.email && from !== session.email) {
    return deny(request, 403)
  }
  if (!isQuoteLocale(body.locale)) {
    return withCors(request, NextResponse.json({ sent: false, error: 'invalid_locale' }, { status: 400 }))
  }

  if (body.leadId && session && session.role === 'sales') {
    const lead = await getCrmLead(body.leadId)
    if (lead && !canAccessLead(session, lead.owner)) {
      return deny(request, 403)
    }
  }

  if (body.kind === 'details') {
    const blocked = await guardLeadMail(body.leadId, 'details')
    if (blocked) {
      return withCors(request, NextResponse.json({ sent: false, error: blocked }, { status: 403 }))
    }
    const result = await sendDetailsMail({ from, to, locale: body.locale })
    if (result.sent) {
      await recordLeadMail(body.leadId, 'details', `已用 ${from} 向 ${to} 发送核实站点邮件`).catch((error) => {
        console.error('线索进度没写上', error)
      })
    }
    return withCors(request, NextResponse.json(result, { status: result.sent ? 200 : 502 }))
  }

  const pdfBase64 = String(body.pdfBase64 || '')
  if (pdfBase64.length < 200 || pdfBase64.length > 14_000_000) {
    return withCors(request, NextResponse.json({ sent: false, error: 'invalid_pdf' }, { status: 400 }))
  }

  const blocked = await guardLeadMail(body.leadId, 'quote')
  if (blocked) {
    return withCors(request, NextResponse.json({ sent: false, error: blocked }, { status: 403 }))
  }
  const result = await sendQuoteMail({ from, to, locale: body.locale, pdfBase64 })
  if (result.sent) {
    await recordLeadMail(body.leadId, 'quote', `已用 ${from} 发给 ${to}`).catch((error) => {
      console.error('线索进度没写上', error)
    })
  }
  return withCors(request, NextResponse.json(result, { status: result.sent ? 200 : 502 }))
}
