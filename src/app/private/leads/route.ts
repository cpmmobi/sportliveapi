import fs from 'fs'
import path from 'path'
import { NextRequest, NextResponse } from 'next/server'
import { quoteGateConfigured, quoteRequestAllowed } from '@/lib/quote-gate'

export const dynamic = 'force-dynamic'

function pageHeaders() {
  return {
    'Content-Type': 'text/html; charset=utf-8',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
  }
}

export function GET(request: NextRequest) {
  if (!quoteGateConfigured()) {
    return NextResponse.redirect(new URL('/private/quote', request.url))
  }
  if (!quoteRequestAllowed(request)) {
    return NextResponse.redirect(new URL('/private/quote?next=/private/leads', request.url))
  }
  const file = path.join(process.cwd(), 'quotes', 'crm.html')
  const html = fs.readFileSync(file, 'utf8').replace(
    '<head>',
    `<head>
  <meta name="robots" content="noindex, nofollow, noarchive" />`
  )
  return new NextResponse(html, { headers: pageHeaders() })
}
