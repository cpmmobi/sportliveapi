export const QUOTE_LOCALES = ['zh', 'zh-TW', 'en'] as const
export type QuoteLocale = (typeof QUOTE_LOCALES)[number]

export function isQuoteLocale(value: unknown): value is QuoteLocale {
  return value === 'zh' || value === 'zh-TW' || value === 'en'
}

type MailCopy = { subject: string; text: string; html: string; docsUrl: string; filename: string }

interface BrandProfile {
  brandName: string
  brandUpper: string
  managerName: string
  tgHandle: string
  tgUrl: string
  email: string
  siteUrl: string
  docsUrl: (locale: QuoteLocale) => string
  accent: string
  pageBg: string
  cardBg: string
  tagline: Record<QuoteLocale, string>
}

function resolveSenderBrand(fromEmail?: string): BrandProfile {
  const normalized = (fromEmail || '').trim().toLowerCase()
  if (normalized.includes('sportstreamhd') || normalized.startsWith('bibby@')) {
    return {
      brandName: 'SportStreamHD',
      brandUpper: 'SPORTSTREAMHD',
      managerName: 'Bibby',
      tgHandle: 'smash_36',
      tgUrl: 'https://t.me/smash_36',
      email: normalized || 'bibby@sportliveapi.com',
      siteUrl: 'https://www.sportstreamhd.com',
      docsUrl: () => 'https://www.sportstreamhd.com/api-console',
      accent: '#0066CC',
      pageBg: '#F1F5FA',
      cardBg: '#EFF6FF',
      tagline: {
        en: 'SportStreamHD · HD Sports Broadcast Delivery',
        'zh-TW': 'SportStreamHD · 高清體育賽事直播流服務',
        zh: 'SportStreamHD · 高清体育赛事直播流服务',
      },
    }
  }
  return {
    brandName: 'SportLiveAPI',
    brandUpper: 'SPORTLIVE API',
    managerName: 'Elon',
    tgHandle: 'sla_elon',
    tgUrl: 'https://t.me/sla_elon',
    email: normalized || 'elon@sportliveapi.com',
    siteUrl: 'https://sportliveapi.com',
    docsUrl: (locale) => `https://sportliveapi.com/${locale}/docs`,
    accent: '#FC0078',
    pageBg: '#F3EEEF',
    cardBg: '#FFF1F7',
    tagline: {
      en: 'SportLiveAPI · Live Streaming Infrastructure',
      'zh-TW': 'SportLiveAPI · 體育賽事直播流基礎設施',
      zh: 'SportLiveAPI · 体育赛事直播流基础设施',
    },
  }
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function attachmentName(locale: QuoteLocale, brandName: string) {
  if (locale === 'en') return `${brandName}-Quotation.pdf`
  if (locale === 'zh-TW') return `${brandName}-報價單.pdf`
  return `${brandName}-报价单.pdf`
}

function wrapHtml(locale: QuoteLocale, body: string, profile: BrandProfile) {
  const tagline = profile.tagline[locale]
  return `<!DOCTYPE html>
<html lang="${locale === 'en' ? 'en' : locale === 'zh-TW' ? 'zh-Hant' : 'zh-Hans'}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(profile.brandName)}</title>
</head>
<body style="margin:0;padding:0;background:${profile.pageBg};color:#141414;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${profile.pageBg};padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:2px solid #141414;">
          <tr>
            <td style="height:6px;background:${profile.accent};font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:28px 28px 8px 28px;">
              <p style="margin:0;font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:${profile.accent};font-weight:700;">${escapeHtml(profile.brandUpper)}</p>
              <p style="margin:8px 0 0 0;font-size:13px;color:#6B6B6B;">${escapeHtml(tagline)}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:8px 28px 28px 28px;font-size:15px;line-height:1.7;color:#141414;">
              ${body}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px;border-top:2px solid #141414;background:${profile.cardBg};font-size:12px;line-height:1.6;color:#6B6B6B;">
              <strong style="color:#141414;">${escapeHtml(profile.brandName)}</strong><br />
              <a href="${profile.siteUrl}" style="color:${profile.accent};text-decoration:none;">${escapeHtml(profile.siteUrl.replace(/^https?:\/\//, ''))}</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

function contactBlockHtml(locale: QuoteLocale, profile: BrandProfile) {
  const label = locale === 'en' ? 'Account Manager' : locale === 'zh-TW' ? '客戶經理' : '客户经理'
  const telegramLabel = locale === 'en' ? 'Telegram:' : 'Telegram：'
  const emailLabel = locale === 'en' ? 'Email:' : locale === 'zh-TW' ? '郵箱：' : '邮箱：'
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:20px 0;border:2px solid #141414;background:${profile.cardBg};">
  <tr>
    <td style="width:6px;background:${profile.accent};"></td>
    <td style="padding:16px 18px;">
      <p style="margin:0 0 8px 0;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:${profile.accent};font-weight:700;">${escapeHtml(label)}</p>
      <p style="margin:0;font-size:15px;font-weight:700;color:#141414;">${escapeHtml(profile.managerName)}</p>
      <p style="margin:8px 0 0 0;font-size:14px;color:#141414;">${telegramLabel} <a href="${profile.tgUrl}" style="color:${profile.accent};font-weight:700;text-decoration:none;">@${escapeHtml(profile.tgHandle)}</a></p>
      <p style="margin:4px 0 0 0;font-size:14px;color:#141414;">${emailLabel} <a href="mailto:${escapeHtml(profile.email)}" style="color:${profile.accent};font-weight:700;text-decoration:none;">${escapeHtml(profile.email)}</a></p>
    </td>
  </tr>
</table>`
}

export function quoteLetter(locale: QuoteLocale, fromEmail?: string): MailCopy {
  const profile = resolveSenderBrand(fromEmail)
  const docs = profile.docsUrl(locale)
  const file = attachmentName(locale, profile.brandName)

  if (locale === 'en') {
    const text = `Dear Customer,

I am ${profile.managerName}, your account manager at ${profile.brandName}. Thank you for reaching out. Based on your requirements, I have prepared your quotation and attached it to this email as a PDF.

If you or your technical team would like to review the feed format and integration steps in advance, our online API documentation is available here:
${docs}

If the scope and pricing work for you, simply reply to this email or message me on Telegram, and I will arrange your test access. Should you need any adjustments to the sports coverage or plan, please let me know as well.

With kind regards,
${profile.managerName}
Telegram: @${profile.tgHandle}
Email: ${profile.email}
`
    const html = wrapHtml(
      locale,
      `<p style="margin:0 0 16px 0;">Dear Customer,</p>
<p style="margin:0 0 16px 0;">I am ${escapeHtml(profile.managerName)}, your account manager at ${escapeHtml(profile.brandName)}. Thank you for reaching out. Based on your requirements, I have prepared your quotation and attached it to this email as a PDF.</p>
<p style="margin:0 0 16px 0;">If you or your technical team would like to review the feed format and integration steps in advance, you can check our online API documentation:<br /><a href="${docs}" style="color:${profile.accent};font-weight:700;text-decoration:none;">${escapeHtml(docs)}</a></p>
<p style="margin:0 0 16px 0;">If the scope and pricing work for you, simply reply to this email or message me on Telegram, and I will arrange your test access. Should you need any adjustments to the sports coverage or plan, please let me know as well.</p>
${contactBlockHtml(locale, profile)}
<p style="margin:24px 0 0 0;">With kind regards,<br /><strong>${escapeHtml(profile.managerName)}</strong></p>`,
      profile
    )
    return { subject: `Your Quotation · ${profile.brandName}`, text, html, docsUrl: docs, filename: file }
  }

  if (locale === 'zh-TW') {
    const text = `尊敬的客戶，您好：

我是 ${profile.brandName} 的客戶經理 ${profile.managerName}。感謝您的諮詢，我已根據您的需求整理好報價單，隨信附於 PDF 附件中，請您查收。

若您或技術團隊希望提前了解賽事數據結構與串接流程，可先參閱我們的線上接口文檔：
${docs}

若報價方案符合您的預期，請直接回覆本郵件，或透過下方 Telegram 與我聯繫，我會為您安排測試權限；若球類範圍或合作方式需要調整，也歡迎隨時告訴我。

此致
敬禮

${profile.managerName}
Telegram：@${profile.tgHandle}
郵箱：${profile.email}
`
    const html = wrapHtml(
      locale,
      `<p style="margin:0 0 16px 0;">尊敬的客戶，您好：</p>
<p style="margin:0 0 16px 0;">我是 ${escapeHtml(profile.brandName)} 的客戶經理 ${escapeHtml(profile.managerName)}。感謝您的諮詢，我已根據您的需求整理好報價單，隨信附於 PDF 附件中，請您查收。</p>
<p style="margin:0 0 16px 0;">若您或技術團隊希望提前了解賽事數據結構與串接流程，可先參閱我們的線上接口文檔：<br /><a href="${docs}" style="color:${profile.accent};font-weight:700;text-decoration:none;">${escapeHtml(docs)}</a></p>
<p style="margin:0 0 16px 0;">若報價方案符合您的預期，請直接回覆本郵件，或透過下方 Telegram 與我聯繫，我會為您安排測試權限；若球類範圍或合作方式需要調整，也歡迎隨時告訴我。</p>
${contactBlockHtml(locale, profile)}
<p style="margin:24px 0 0 0;">此致<br />敬禮</p>
<p style="margin:16px 0 0 0;"><strong>${escapeHtml(profile.managerName)}</strong></p>`,
      profile
    )
    return { subject: `您的報價方案 · ${profile.brandName}`, text, html, docsUrl: docs, filename: file }
  }

  const text = `尊敬的客户，您好：

我是 ${profile.brandName} 的客户经理 ${profile.managerName}。感谢您的咨询，我已根据您的需求整理好报价单，随信附在 PDF 附件中，请您查收。

如果您或技术团队希望提前了解赛事数据结构与接入流程，可以先查阅我们的在线接口文档：
${docs}

若报价方案符合您的预期，请直接回复本邮件，或通过下方 Telegram 与我联系，我会为您安排测试权限；如果球类范围或合作方式需要调整，也欢迎随时告诉我。

此致
敬礼

${profile.managerName}
Telegram：@${profile.tgHandle}
邮箱：${profile.email}
`
  const html = wrapHtml(
    locale,
    `<p style="margin:0 0 16px 0;">尊敬的客户，您好：</p>
<p style="margin:0 0 16px 0;">我是 ${escapeHtml(profile.brandName)} 的客户经理 ${escapeHtml(profile.managerName)}。感谢您的咨询，我已根据您的需求整理好报价单，随信附在 PDF 附件中，请您查收。</p>
<p style="margin:0 0 16px 0;">如果您或技术团队希望提前了解赛事数据结构与接入流程，可以先查阅我们的在线接口文档：<br /><a href="${docs}" style="color:${profile.accent};font-weight:700;text-decoration:none;">${escapeHtml(docs)}</a></p>
<p style="margin:0 0 16px 0;">若报价方案符合您的预期，请直接回复本邮件，或通过下方 Telegram 与我联系，我会为您安排测试权限；如果球类范围或合作方式需要调整，也欢迎随时告诉我。</p>
${contactBlockHtml(locale, profile)}
<p style="margin:24px 0 0 0;">此致<br />敬礼</p>
<p style="margin:16px 0 0 0;"><strong>${escapeHtml(profile.managerName)}</strong></p>`,
    profile
  )
  return { subject: `您的报价方案 · ${profile.brandName}`, text, html, docsUrl: docs, filename: file }
}

export function detailsLetter(locale: QuoteLocale, fromEmail?: string): { subject: string; text: string; html: string } {
  const profile = resolveSenderBrand(fromEmail)

  if (locale === 'en') {
    const text = `Dear Customer,

I am ${profile.managerName}, your account manager at ${profile.brandName}. Thank you for your enquiry. We are putting together an integration and pricing plan for your project.

So we can evaluate which of our products fits your business best, please reply to this email with your product URL. If it is not live yet, please share a reference website or describe the site style and format you plan to build.

Once I have this, I will match the right product plan and send over your formal quotation. You are also welcome to contact me directly on Telegram below so we can discuss the details further.

With kind regards,
${profile.managerName}
Telegram: @${profile.tgHandle}
Email: ${profile.email}
`
    const html = wrapHtml(
      locale,
      `<p style="margin:0 0 16px 0;">Dear Customer,</p>
<p style="margin:0 0 16px 0;">I am ${escapeHtml(profile.managerName)}, your account manager at ${escapeHtml(profile.brandName)}. Thank you for your enquiry. We are putting together an integration and pricing plan for your project.</p>
<p style="margin:0 0 16px 0;">So we can evaluate which of our products fits your business best, please reply to this email with <strong>your product URL</strong>. If it is not live yet, please share a <strong>reference website or describe the site style and format you plan to build</strong>.</p>
<p style="margin:0 0 16px 0;">Once I have this, I will match the right product plan and send over your formal quotation. You are also welcome to contact me directly on Telegram below so we can discuss the details further.</p>
${contactBlockHtml(locale, profile)}
<p style="margin:24px 0 0 0;">With kind regards,<br /><strong>${escapeHtml(profile.managerName)}</strong></p>`,
      profile
    )
    return { subject: `Preparing Your Quotation · ${profile.brandName}`, text, html }
  }

  if (locale === 'zh-TW') {
    const text = `尊敬的客戶，您好：

我是 ${profile.brandName} 的客戶經理 ${profile.managerName}。感謝您此前提交的諮詢，我們正在為您整理對應的接入與報價方案。

為了評估哪一款產品最契合您的業務，麻煩您回覆本郵件，提供一下您的產品連結；若項目尚未上線，也可以提供一個參考站點，或說明您預期想做成什麼樣的站點樣式。

收到後我會為您匹配合適的產品方案並發送正式報價單。您也可以直接透過下方 Telegram 與我聯繫，我們進一步溝通具體細節。

此致
敬禮

${profile.managerName}
Telegram：@${profile.tgHandle}
郵箱：${profile.email}
`
    const html = wrapHtml(
      locale,
      `<p style="margin:0 0 16px 0;">尊敬的客戶，您好：</p>
<p style="margin:0 0 16px 0;">我是 ${escapeHtml(profile.brandName)} 的客戶經理 ${escapeHtml(profile.managerName)}。感謝您此前提交的諮詢，我們正在為您整理對應的接入與報價方案。</p>
<p style="margin:0 0 16px 0;">為了評估哪一款產品最契合您的業務，麻煩您回覆本郵件，提供一下<strong>您的產品連結</strong>；若項目尚未上線，也可以提供一個<strong>參考站點，或說明您預期想做成什麼樣的站點樣式</strong>。</p>
<p style="margin:0 0 16px 0;">收到後我會為您匹配合適的產品方案並發送正式報價單。您也可以直接透過下方 Telegram 與我聯繫，我們進一步溝通具體細節。</p>
${contactBlockHtml(locale, profile)}
<p style="margin:24px 0 0 0;">此致<br />敬禮</p>
<p style="margin:16px 0 0 0;"><strong>${escapeHtml(profile.managerName)}</strong></p>`,
      profile
    )
    return { subject: `為您準備報價方案 · ${profile.brandName}`, text, html }
  }

  const text = `尊敬的客户，您好：

我是 ${profile.brandName} 的客户经理 ${profile.managerName}。感谢您此前提交的咨询，我们正在为您整理对应的接入与报价方案。

为了评估哪一款产品最契合您的业务，麻烦您回复本邮件，提供一下您的产品链接；如果项目尚未上线，也可以发一个参考站点，或说明您预期想做成什么样的站点样式。

收到后我会为您匹配合适的产品方案并发送正式报价单。您也可以直接通过下方 Telegram 与我联系，我们进一步沟通具体细节。

此致
敬礼

${profile.managerName}
Telegram：@${profile.tgHandle}
邮箱：${profile.email}
`
  const html = wrapHtml(
    locale,
    `<p style="margin:0 0 16px 0;">尊敬的客户，您好：</p>
<p style="margin:0 0 16px 0;">我是 ${escapeHtml(profile.brandName)} 的客户经理 ${escapeHtml(profile.managerName)}。感谢您此前提交的咨询，我们正在为您整理对应的接入与报价方案。</p>
<p style="margin:0 0 16px 0;">为了评估哪一款产品最契合您的业务，麻烦您回复本邮件，提供一下<strong>您的产品链接</strong>；如果项目尚未上线，也可以发一个<strong>参考站点，或说明您预期想做成什么样的站点样式</strong>。</p>
<p style="margin:0 0 16px 0;">收到后我会为您匹配合适的产品方案并发送正式报价单。您也可以直接通过下方 Telegram 与我联系，我们进一步沟通具体细节。</p>
${contactBlockHtml(locale, profile)}
<p style="margin:24px 0 0 0;">此致<br />敬礼</p>
<p style="margin:16px 0 0 0;"><strong>${escapeHtml(profile.managerName)}</strong></p>`,
    profile
  )
  return { subject: `为您准备报价方案 · ${profile.brandName}`, text, html }
}
