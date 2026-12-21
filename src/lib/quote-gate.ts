import { createHash, createHmac, timingSafeEqual } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'

export const QUOTE_SESSION_COOKIE = 'sla_quote_session'
const SESSION_MS = 30 * 24 * 60 * 60 * 1000

export type QuoteRole = 'admin' | 'sales'

export interface QuoteUser {
  account: string
  role: QuoteRole
  email: string
  name: string
}

interface StoredAccount extends QuoteUser {
  password: string
}

function sameText(left: string, right: string) {
  const a = createHash('sha256').update(left).digest()
  const b = createHash('sha256').update(right).digest()
  return timingSafeEqual(a, b)
}

function displayNameFromEmail(email: string, fallback: string) {
  const local = email.split('@')[0]?.trim() || fallback
  if (!local) return 'Sales'
  return local.charAt(0).toUpperCase() + local.slice(1)
}

function parseConfiguredAccounts(): StoredAccount[] {
  const list: StoredAccount[] = []
  const seen = new Set<string>()

  const pushAccount = (item: StoredAccount) => {
    const key = item.account.trim().toLowerCase()
    if (!key || !item.password || seen.has(key)) return
    seen.add(key)
    list.push({
      account: key,
      password: item.password,
      role: item.role,
      email: item.email.trim().toLowerCase(),
      name: item.name.trim() || displayNameFromEmail(item.email, key),
    })
  }

  // 1. 向后兼容：原有 QUOTE_GATE_USER / QUOTE_GATE_PASS 默认为管理员
  const rootUser = (process.env.QUOTE_GATE_USER || '').trim()
  const rootPass = process.env.QUOTE_GATE_PASS || ''
  if (rootUser && rootPass) {
    const rootEmail = (
      process.env.QUOTE_GATE_EMAIL ||
      (rootUser.includes('@') ? rootUser : '') ||
      process.env.QUOTE_SMTP_USER ||
      ''
    )
      .trim()
      .toLowerCase()
    pushAccount({
      account: rootUser,
      password: rootPass,
      role: 'admin',
      email: rootEmail,
      name: (process.env.QUOTE_GATE_NAME || (rootUser.includes('@') ? displayNameFromEmail(rootUser, '管理员') : '管理员')).trim(),
    })
  }

  // 2. JSON 格式多账号配置：CRM_USERS_JSON=[{"account":"elon","password":"...","role":"sales","email":"elon@sportliveapi.com","name":"Elon"}]
  const rawJson = (process.env.CRM_USERS_JSON || '').trim()
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson)
      if (Array.isArray(parsed)) {
        for (const entry of parsed) {
          if (!entry || typeof entry !== 'object') continue
          const obj = entry as Record<string, unknown>
          const email = String(obj.email || '').trim().toLowerCase()
          const account = String(obj.account || email || '').trim().toLowerCase()
          const password = String(obj.password || '')
          const role: QuoteRole = obj.role === 'admin' ? 'admin' : 'sales'
          const name = String(obj.name || '').trim()
          if (account && password) {
            pushAccount({ account, password, role, email: email || (account.includes('@') ? account : ''), name })
          }
        }
      }
    } catch (error) {
      console.error('CRM_USERS_JSON 解析失败:', error)
    }
  }

  // 3. 简写格式多销售账号：CRM_SALES_ACCOUNTS="elon@sportliveapi.com:pass1,bibby@sportliveapi.com:pass2"
  //    也支持 "elon:pass1:elon@sportliveapi.com" 或 "boss:pass:admin"
  const rawShort = (process.env.CRM_SALES_ACCOUNTS || '').trim()
  if (rawShort) {
    for (const chunk of rawShort.split(/[\n,;]+/)) {
      const trimmed = chunk.trim()
      if (!trimmed) continue
      const parts = trimmed.split(':').map((p) => p.trim())
      if (parts.length < 2) continue
      const [rawAcc, password, third, fourth] = parts
      if (!rawAcc || !password) continue
      const isRoleThird = third === 'admin' || third === 'sales'
      const role: QuoteRole =
        fourth === 'admin' || third === 'admin' ? 'admin' : 'sales'
      const email = !isRoleThird && third && third.includes('@')
        ? third.toLowerCase()
        : rawAcc.includes('@')
          ? rawAcc.toLowerCase()
          : ''
      pushAccount({
        account: rawAcc.toLowerCase(),
        password,
        role,
        email,
        name: displayNameFromEmail(email, rawAcc),
      })
    }
  }

  return list
}

export function quoteGateConfigured() {
  return Boolean(process.env.QUOTE_GATE_SECRET && parseConfiguredAccounts().length > 0)
}

export function authenticateQuoteUser(accountInput: string, password: string): QuoteUser | null {
  const input = accountInput.trim().toLowerCase()
  if (!input || !password) return null
  const accounts = parseConfiguredAccounts()
  for (const item of accounts) {
    const accountMatched =
      sameText(input, item.account) ||
      (item.email && sameText(input, item.email)) ||
      (item.email && sameText(input, item.email.split('@')[0]))
    if (accountMatched && sameText(password, item.password)) {
      return {
        account: item.account,
        role: item.role,
        email: item.email,
        name: item.name,
      }
    }
  }
  return null
}

export function quoteCredentialsMatch(account: string, password: string) {
  return Boolean(authenticateQuoteUser(account, password))
}

export function quoteSessionToken(user: QuoteUser | string) {
  const secret = process.env.QUOTE_GATE_SECRET || ''
  const payload =
    typeof user === 'string'
      ? { u: user.trim().toLowerCase(), exp: Date.now() + SESSION_MS }
      : { u: user.account, r: user.role, e: user.email, n: user.name, exp: Date.now() + SESSION_MS }
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const mac = createHmac('sha256', secret).update(body).digest('base64url')
  return `${body}.${mac}`
}

export function getQuoteSession(request: NextRequest): QuoteUser | null {
  const token = request.cookies.get(QUOTE_SESSION_COOKIE)?.value
  const secret = process.env.QUOTE_GATE_SECRET || ''
  if (!token || !secret) return null
  const [body, mac] = token.split('.')
  if (!body || !mac) return null
  const expected = createHmac('sha256', secret).update(body).digest('base64url')
  const left = Buffer.from(mac)
  const right = Buffer.from(expected)
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      u?: string
      r?: QuoteRole
      e?: string
      n?: string
      exp?: number
    }
    if (!data.u || typeof data.exp !== 'number' || data.exp <= Date.now()) return null
    const key = data.u.trim().toLowerCase()
    const matched = parseConfiguredAccounts().find((item) => item.account === key)
    if (!matched) return null
    return {
      account: matched.account,
      role: matched.role,
      email: matched.email,
      name: matched.name,
    }
  } catch {
    return null
  }
}

export function quoteSessionValid(token: string | undefined) {
  const secret = process.env.QUOTE_GATE_SECRET || ''
  if (!token || !secret) return false
  const [body, mac] = token.split('.')
  if (!body || !mac) return false
  const expected = createHmac('sha256', secret).update(body).digest('base64url')
  const left = Buffer.from(mac)
  const right = Buffer.from(expected)
  if (left.length !== right.length || !timingSafeEqual(left, right)) return false
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { u?: string; exp?: number }
    if (!data.u || typeof data.exp !== 'number' || data.exp <= Date.now()) return false
    return parseConfiguredAccounts().some((item) => item.account === data.u!.trim().toLowerCase())
  } catch {
    return false
  }
}

export function quoteRequestAllowed(request: NextRequest) {
  return Boolean(getQuoteSession(request))
}

export function canAccessLead(session: QuoteUser, leadOwner: string) {
  if (session.role === 'admin') return true
  const canonical = (value: string) => {
    const email = value.trim().toLowerCase()
    return email === 'bibby@sportstreamhd.com' ? 'bibby@sportliveapi.com' : email
  }
  const mine = canonical(session.email)
  const owner = canonical(leadOwner || '')
  return Boolean(mine && owner && mine === owner)
}

export function quoteCookieSecure(request: NextRequest) {
  const forwarded = request.headers.get('x-forwarded-proto')
  if (forwarded) return forwarded.split(',')[0].trim() === 'https'
  return request.nextUrl.protocol === 'https:'
}

export function withQuoteSession(response: NextResponse, request: NextRequest, user: QuoteUser | string) {
  response.cookies.set(QUOTE_SESSION_COOKIE, quoteSessionToken(user), {
    httpOnly: true,
    sameSite: 'lax',
    secure: quoteCookieSecure(request),
    path: '/',
    maxAge: SESSION_MS / 1000,
  })
  return response
}

export function clearQuoteSession(response: NextResponse) {
  response.cookies.set(QUOTE_SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  })
  return response
}
