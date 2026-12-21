import fs from 'fs'
import path from 'path'
import nodemailer from 'nodemailer'
import { detailsLetter, quoteLetter, type QuoteLocale } from '@/lib/quote-letter'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MAX_PDF_BYTES = 10 * 1024 * 1024

interface SmtpAccountConfig {
  host: string
  port: number
  user: string
  pass: string
  displayName?: string
}

export function listSalesEmails() {
  const fromEnv = process.env.QUOTE_SALES_EMAILS
  const raw = fromEnv
    ? fromEnv.split(/[,;\s]+/)
    : JSON.parse(fs.readFileSync(path.join(process.cwd(), 'quotes', 'sales.json'), 'utf8'))
  const emails = (Array.isArray(raw) ? raw : []).map((item) => String(item).trim().toLowerCase())
  return Array.from(new Set(emails.filter((email) => EMAIL.test(email))))
}

function decodePdfBuffer(pdfBase64: string): Buffer | null {
  const marker = 'base64,'
  const raw = pdfBase64.includes(marker)
    ? pdfBase64.slice(pdfBase64.indexOf(marker) + marker.length)
    : pdfBase64
  const cleaned = raw.trim()
  if (!cleaned) return null
  const buffer = Buffer.from(cleaned, 'base64')
  if (buffer.length < 100 || buffer.length > MAX_PDF_BYTES) return null
  if (buffer.subarray(0, 5).toString('ascii') !== '%PDF-') return null
  return buffer
}

function resolveSmtpConfig(fromEmail: string): SmtpAccountConfig | null {
  const target = fromEmail.trim().toLowerCase()
  if (!target) return null

  // 1. JSON 映射：QUOTE_SMTP_ACCOUNTS_JSON={"bibby@sportstreamhd.com":{"host":"...","port":465,"user":"...","pass":"...","displayName":"Bibby"}}
  const rawMap = (process.env.QUOTE_SMTP_ACCOUNTS_JSON || '').trim()
  if (rawMap) {
    try {
      const parsed = JSON.parse(rawMap) as Record<string, Partial<SmtpAccountConfig>>
      const hit = parsed[target]
      if (hit && hit.host && hit.user && hit.pass) {
        return {
          host: String(hit.host).trim(),
          port: Number(hit.port || 465),
          user: String(hit.user).trim().toLowerCase(),
          pass: String(hit.pass),
          displayName: hit.displayName ? String(hit.displayName).trim() : undefined,
        }
      }
    } catch (error) {
      console.error('QUOTE_SMTP_ACCOUNTS_JSON 解析失败:', error)
    }
  }

  // 2. 按邮箱前缀独立环境变量：QUOTE_SMTP_BIBBY_HOST / _PORT / _USER / _PASS
  const prefix = target.split('@')[0].replace(/[^a-z0-9]/gi, '').toUpperCase()
  if (prefix) {
    const pHost = process.env[`QUOTE_SMTP_${prefix}_HOST`]
    const pUser = process.env[`QUOTE_SMTP_${prefix}_USER`]
    const pPass = process.env[`QUOTE_SMTP_${prefix}_PASS`]
    if (pHost && pUser && pPass && pUser.trim().toLowerCase() === target) {
      return {
        host: pHost.trim(),
        port: Number(process.env[`QUOTE_SMTP_${prefix}_PORT`] || 465),
        user: pUser.trim().toLowerCase(),
        pass: pPass,
      }
    }
  }

  // 3. 向后兼容默认单发件箱：QUOTE_SMTP_HOST / _PORT / _USER / _PASS
  const host = process.env.QUOTE_SMTP_HOST
  const user = process.env.QUOTE_SMTP_USER
  const pass = process.env.QUOTE_SMTP_PASS
  if (host && user && pass && user.trim().toLowerCase() === target) {
    return {
      host: host.trim(),
      port: Number(process.env.QUOTE_SMTP_PORT || 465),
      user: user.trim().toLowerCase(),
      pass,
    }
  }

  return null
}

export function listConfiguredSalesSenders() {
  return listSalesEmails().filter((email) => Boolean(resolveSmtpConfig(email)))
}

function quoteTransportFor(fromEmail: string) {
  const cfg = resolveSmtpConfig(fromEmail)
  if (!cfg) return null
  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.port === 465,
    auth: { user: cfg.user, pass: cfg.pass },
    connectionTimeout: 8_000,
    greetingTimeout: 8_000,
    socketTimeout: 20_000,
  })
  const localName = cfg.user.split('@')[0] || 'Sales'
  const display =
    cfg.displayName ||
    (localName.toLowerCase() === 'elon'
      ? 'Elon'
      : localName.toLowerCase() === 'bibby'
        ? 'Bibby'
        : localName)
  return { user: cfg.user, transporter, from: `${display} <${cfg.user}>` }
}

export async function sendDetailsMail(input: { from: string; to: string; locale: QuoteLocale }) {
  const mail = quoteTransportFor(input.from)
  if (!mail) {
    const anyConfigured = listConfiguredSalesSenders().length > 0
    return {
      sent: false as const,
      error: (anyConfigured ? 'sender_mismatch' : 'missing_smtp') as 'sender_mismatch' | 'missing_smtp',
    }
  }
  const copy = detailsLetter(input.locale, input.from)
  try {
    await mail.transporter.sendMail({
      from: mail.from,
      to: input.to,
      replyTo: mail.user,
      envelope: { from: mail.user, to: input.to },
      subject: copy.subject,
      text: copy.text,
      html: copy.html,
    })
    return { sent: true as const, subject: copy.subject }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'send_failed'
    console.error('核实站点邮件发送失败:', message)
    return { sent: false as const, error: 'send_failed' as const }
  }
}

export async function sendQuoteMail(input: {
  from: string
  to: string
  locale: QuoteLocale
  pdfBase64: string
}) {
  const mail = quoteTransportFor(input.from)
  if (!mail) {
    const anyConfigured = listConfiguredSalesSenders().length > 0
    return {
      sent: false as const,
      error: (anyConfigured ? 'sender_mismatch' : 'missing_smtp') as 'sender_mismatch' | 'missing_smtp',
    }
  }

  const pdfBuffer = decodePdfBuffer(input.pdfBase64)
  if (!pdfBuffer) return { sent: false as const, error: 'invalid_pdf' as const }

  const copy = quoteLetter(input.locale, input.from)
  try {
    await mail.transporter.sendMail({
      from: mail.from,
      to: input.to,
      replyTo: mail.user,
      envelope: { from: mail.user, to: input.to },
      subject: copy.subject,
      text: copy.text,
      html: copy.html,
      attachments: [
        {
          filename: copy.filename,
          content: pdfBuffer,
          contentType: 'application/pdf',
        },
      ],
    })
    return { sent: true as const, docsUrl: copy.docsUrl, filename: copy.filename }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'send_failed'
    console.error('报价单发送失败:', message)
    return { sent: false as const, error: 'send_failed' as const }
  }
}
