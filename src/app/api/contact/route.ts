import { NextRequest, NextResponse } from 'next/server'
import { waitUntil } from '@vercel/functions'
import crypto from 'crypto'
import dns from 'dns'
import { UserSourceInfo, formatIPAddress } from '@/lib/user-source-tracker'
import { isPublicWebsiteUrl } from '@/lib/public-website-url'
import { sendLeadConfirmation } from '@/lib/lead-confirmation-mail'
import { gradeLead } from '@/lib/lead-grade'
import { buildLeadIcebreaker } from '@/lib/lead-icebreaker'
import { saveIncomingLeadWithAttribution } from '@/lib/crm/leads'
import type { LeadSaveResult, WebSourceChannel } from '@/lib/crm/types'
import { sendAttributionLarkAlert } from '@/lib/lark-router'
import { resolveSalesContact } from '@/lib/sales-contact'

const DISPOSABLE_OR_FAKE_DOMAINS = new Set([
  'gmasl.com',
  'gmial.com',
  'gamil.com',
  'gnail.com',
  'hotmial.com',
  'outlok.com',
  'yaho.com',
  'mailinator.com',
  '10minutemail.com',
  'tempmail.com',
  'guerrillamail.com',
  'yopmail.com',
  'sharklasers.com',
  'trashmail.com',
  'test.com',
  'example.com',
  'abc.com',
  '123.com',
])

// 实时校验邮箱格式 + 顶级域名合法性 + DNS MX 邮件服务器存在性
async function verifyRealEmail(email: string): Promise<{ valid: boolean; reasonZh: string; reasonEn: string }> {
  const trimmed = email.trim().toLowerCase()
  // 顶级域名必须是 2–12 位纯字母（拦截 .c000、.123 等假后缀）
  const match = trimmed.match(/^([a-z0-9._%+-]+)@([a-z0-9.-]+\.([a-z]{2,12}))$/)
  if (!match) {
    return {
      valid: false,
      reasonZh: '错误的邮箱地址：请输入格式正确且后缀合法的真实邮箱（如 name@company.com）',
      reasonEn: 'Invalid email address: Please enter a real email with a valid domain extension.',
    }
  }

  const domain = match[2]
  if (DISPOSABLE_OR_FAKE_DOMAINS.has(domain)) {
    return {
      valid: false,
      reasonZh: `错误的邮箱域名（@${domain}）：疑似拼写错误或临时邮箱，请填写真实可收件的工作或常用邮箱`,
      reasonEn: `Invalid email domain (@${domain}): Looks like a typo or disposable email. Please use a real email address.`,
    }
  }

  // 查询公网 DNS MX 记录，确认该域名存在真实的邮件接收服务器
  try {
    const mxRecords = await Promise.race([
      dns.promises.resolveMx(domain),
      new Promise<dns.MxRecord[]>((_, reject) => setTimeout(() => reject(new Error('dns_timeout')), 1200)),
    ])
    if (!Array.isArray(mxRecords) || mxRecords.length === 0) {
      return {
        valid: false,
        reasonZh: '错误的邮箱地址：请输入真实可接收邮件的邮箱（请检查域名是否拼写错误）',
        reasonEn: 'Invalid email address: Please enter a valid email address and check for typos.',
      }
    }
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code
    if (code === 'ENOTFOUND' || code === 'ENODATA' || code === 'ESERVFAIL' || code === 'EREFUSED') {
      return {
        valid: false,
        reasonZh: '错误的邮箱地址：请输入真实可接收邮件的邮箱（请检查域名是否拼写错误）',
        reasonEn: 'Invalid email address: Please enter a valid email address and check for typos.',
      }
    }
    // 如果是网络超时则放行避免误杀
  }

  return { valid: true, reasonZh: '', reasonEn: '' }
}

// 实时向 https://t.me/<handle> 校验该 Telegram 用户名是否真实存在且可被搜索到
async function verifyTelegramAccountExists(rawHandle: string): Promise<{
  valid: boolean
  displayName?: string
  reasonZh: string
  reasonEn: string
}> {
  const handle = rawHandle.replace(/^Telegram:\s*@?/i, '').replace(/^@/, '').trim()
  const lower = handle.toLowerCase()
  const fakeSet = new Set([
    'test',
    'testing',
    'admin',
    'user',
    'username',
    'telegram',
    'whatsapp',
    'asdf',
    'qwerty',
    'demo',
    'sample',
    'example',
  ])

  if (
    !/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(handle) ||
    handle.endsWith('_') ||
    handle.includes('__') ||
    fakeSet.has(lower) ||
    /^(.)\1{4,}$/.test(lower)
  ) {
    return {
      valid: false,
      reasonZh: '错误的联系方式：Telegram 用户名格式不正确（需 5–32 位字母/数字/下划线）',
      reasonEn: 'Invalid Telegram username format (must be 5–32 alphanumeric characters or underscores).',
    }
  }

  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 1800)
    const res = await fetch(`https://t.me/${encodeURIComponent(handle)}`, {
      method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      },
      signal: controller.signal,
      cache: 'no-store',
    })
    clearTimeout(timer)

    if (res.ok) {
      const html = await res.text()
      // 真实存在的 Telegram 用户/群组在 t.me 页面必定渲染 tgme_page_title
      const hasProfileTitle = html.includes('tgme_page_title')
      if (!hasProfileTitle) {
        return {
          valid: false,
          reasonZh: `错误的联系方式：在 Telegram 上搜不到 @${handle} 这个账号！请打开 Telegram「设置 → 用户名 (Username)」核对以 @ 开头的真实用户名（注意：不要填成显示昵称），或改填 WhatsApp 手机号。`,
          reasonEn: `Telegram account @${handle} was not found! Please check your actual @username in Telegram Settings (not your display name), or switch to WhatsApp.`,
        }
      }
      const titleMatch = html.match(/<div class="tgme_page_title"[^>]*>[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/)
      const displayName = titleMatch ? titleMatch[1].replace(/<[^>]+>/g, '').trim() : undefined
      return { valid: true, displayName, reasonZh: '', reasonEn: '' }
    }
  } catch (err) {
    console.warn('⚠️ Telegram 在线核验超时或网络受限，跳过强拦截:', err)
  }

  return { valid: true, reasonZh: '', reasonEn: '' }
}

// 简化表单数据结构
interface SimpleContactFormData {
  email: string
  contactMethod: string
  sportsInterests: string[]
  useCase: string
  projectStage?: string
  targetCountries?: string
  streamerType?: string
  platformInfo?: string
  requirements?: string
  userSource?: UserSourceInfo  // 添加用户来源信息
}

// 多步骤表单数据结构  
interface MultiStepFormData {
  formType: 'multi_step'
  // 第一步：基本信息
  companyName: string
  contactName: string
  position: string
  email: string
  phone: string
  // 第二步：业务需求
  sportsInterests: string[]
  useCase: string
  targetAudience: string
  concurrentViewers: string
  existingProductUrl?: string
  // 第三步：技术信息
  techStack: string
  needApi: boolean
  launchTimeline: string
  specialRequirements?: string
  // 第四步：商务需求
  budgetRange: string
  cooperationModel: string
  otherRequirements?: string
  userSource?: UserSourceInfo  // 添加用户来源信息
}

type ContactFormData = SimpleContactFormData | MultiStepFormData



// 飞书机器人配置
const FEISHU_WEBHOOK_URL =
  process.env.FEISHU_WEBHOOK_URL ||
  'https://open.larksuite.com/open-apis/bot/v2/hook/3ed2c886-61f0-4fe0-97ed-668d18a32b74'
const FEISHU_SECRET = process.env.FEISHU_SECRET || 'ebWCZJ36nWmLsYbYqmZezb'

// 获取客户端IP地址
function getClientIP(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for')
  const realIP = request.headers.get('x-real-ip')
  const remoteAddress = request.headers.get('x-vercel-forwarded-for')
  
  if (forwarded) {
    return forwarded.split(',')[0].trim()
  }
  if (realIP) {
    return realIP
  }
  if (remoteAddress) {
    return remoteAddress
  }
  
  return 'unknown'
}

// 获取地理位置信息（简化版，基于IP的国家/地区识别）
function getLocationFromIP(ip: string): string {
  return formatIPAddress(ip)
}

// 格式化语言信息
function formatLanguageInfo(primaryLanguage: string, allLanguages: string[]): string {
  // 语言代码到友好名称的映射
  const languageNames: Record<string, string> = {
    'zh-CN': '简体中文',
    'zh-TW': '繁体中文',
    'zh-HK': '香港中文',
    'en-US': '美式英语',
    'en-GB': '英式英语',
    'en': '英语',
    'ja': '日语',
    'ko': '韩语',
    'es': '西班牙语',
    'fr': '法语',
    'de': '德语',
    'it': '意大利语',
    'pt': '葡萄牙语',
    'ru': '俄语',
    'ar': '阿拉伯语',
    'th': '泰语',
    'vi': '越南语',
    'id': '印尼语',
    'ms': '马来语',
    'hi': '印地语'
  }
  
  // 获取主要语言的友好名称
  const primaryName = languageNames[primaryLanguage] || primaryLanguage
  
  // 如果有多种语言，显示主要语言加数量
  if (allLanguages && allLanguages.length > 1) {
    const otherCount = allLanguages.length - 1
    return `${primaryName} (+${otherCount}种)`
  }
  
  return primaryName
}

// 格式化引荐网站信息
function formatReferrerInfo(referrerUrl: string): string {
  try {
    const url = new URL(referrerUrl)
    const domain = url.hostname
    const path = url.pathname
    const search = url.search
    
    // 知名网站的友好名称映射
    const siteNames: Record<string, string> = {
      // 搜索引擎
      'www.google.com': 'Google搜索',
      'www.google.com.hk': 'Google香港',
      'www.baidu.com': '百度搜索',
      'www.bing.com': '必应搜索',
      'www.sogou.com': '搜狗搜索',
      'www.so.com': '360搜索',
      
      // 社交媒体
      'www.facebook.com': 'Facebook',
      'twitter.com': 'Twitter',
      'www.linkedin.com': 'LinkedIn',
      'weibo.com': '新浪微博',
      'www.zhihu.com': '知乎',
      
      // 技术社区
      'github.com': 'GitHub',
      'stackoverflow.com': 'Stack Overflow',
      'www.reddit.com': 'Reddit',
      'medium.com': 'Medium',
      'dev.to': 'DEV Community',
      
      // 新闻媒体
      'www.36kr.com': '36氪',
      'www.ithome.com': 'IT之家',
      'techcrunch.com': 'TechCrunch',
      
      // 论坛社区
      'v2ex.com': 'V2EX',
      'www.v2ex.com': 'V2EX',
      'segmentfault.com': 'SegmentFault',
      
      // 其他
      'www.producthunt.com': 'Product Hunt'
    }
    
    // 获取友好名称
    const siteName = siteNames[domain] || domain
    
    // 如果是搜索引擎，尝试提取搜索词
    if (domain.includes('google.') || domain.includes('baidu.') || domain.includes('bing.')) {
      const searchParams = new URLSearchParams(search)
      const query = searchParams.get('q') || searchParams.get('wd') || searchParams.get('query')
      if (query) {
        return `${siteName} (搜索: "${decodeURIComponent(query)}")`
      }
    }
    
    // 如果有特殊路径，显示路径信息
    if (path && path !== '/' && path.length > 1) {
      // 截断过长的路径
      const shortPath = path.length > 50 ? path.substring(0, 47) + '...' : path
      return `${siteName}${shortPath}`
    }
    
    return siteName
    
  } catch (error) {
    console.warn('⚠️ 无法解析引荐URL:', error)
    return referrerUrl
  }
}

// 格式化用户来源信息
function formatUserSourceInfo(userSource: UserSourceInfo, clientIP: string): string {
  if (!userSource) return `📍 **位置:** ${getLocationFromIP(clientIP)}`
  
  const parts = []
  
  // 来源渠道
  if (userSource.source && userSource.source !== 'unknown') {
    if (userSource.medium === 'cpc') {
      parts.push(`💰 **付费广告** - ${userSource.source}`)
    } else if (userSource.medium === 'organic') {
      parts.push(`🔍 **自然搜索** - ${userSource.source}`)
    } else if (userSource.source === 'direct') {
      parts.push(`🎯 **直接访问**`)
    } else if (userSource.source === 'social') {
      parts.push(`📱 **社交媒体引荐**`)
    } else if (userSource.source === 'tech_community') {
      parts.push(`💻 **技术社区引荐**`)
    } else if (userSource.source === 'news_media') {
      parts.push(`📰 **新闻媒体引荐**`)
    } else if (userSource.source === 'forum') {
      parts.push(`💬 **论坛社区引荐**`)
    } else if (userSource.source === 'referral') {
      parts.push(`🔗 **网站引荐**`)
    } else {
      parts.push(`🔗 **网站引荐** - ${userSource.source}`)
    }
  } else {
    parts.push(`🎯 **直接访问**`)
  }
  
  // 关键词信息
  if (userSource.keyword) {
    if (userSource.keywordSource === 'paid') {
      parts.push(`🎯 **付费关键词:** ${userSource.keyword}`)
    } else {
      parts.push(`🔍 **搜索关键词:** ${userSource.keyword}`)
    }
  }
  
  // 广告系列信息
  if (userSource.campaign) {
    parts.push(`📢 **广告系列:** ${userSource.campaign}`)
  }
  
  // 设备信息
  const deviceEmoji = userSource.device.device === 'mobile' ? '📱' : 
                     userSource.device.device === 'tablet' ? '💻' : '🖥️'
  parts.push(`${deviceEmoji} **设备:** ${userSource.device.device} - ${userSource.device.browser}/${userSource.device.os}`)
  
  // 浏览器语言信息
  if (userSource.device.language && userSource.device.language !== 'unknown') {
    const languageDisplay = formatLanguageInfo(userSource.device.language, userSource.device.languages)
    parts.push(`🌐 **语言:** ${languageDisplay}`)
  }

  // 当前站点语言（UI 语言）
  if (userSource.uiLocale) {
    const uiLocaleNameMap: Record<string, string> = {
      'zh': '简体中文',
      'en': '英语',
      'zh-TW': '繁体中文'
    }
    const uiLocaleDisplay = uiLocaleNameMap[userSource.uiLocale] || userSource.uiLocale
    parts.push(`🈯 **当前站点语言:** ${uiLocaleDisplay}`)
  }
  
  // 地理位置
  parts.push(`📍 **位置:** ${getLocationFromIP(clientIP)}`)
  
  // Referrer信息（详细显示引荐网站）
  if (userSource.referrer && userSource.referrer !== userSource.landingPage && userSource.source !== 'direct') {
    try {
      const referrerUrl = new URL(userSource.referrer)
      const referrerDomain = referrerUrl.hostname
      
      // 根据来源类型显示不同的信息
      if (userSource.source === 'referral' || userSource.medium === 'referral') {
        // 网站引荐 - 显示完整信息
        const referrerDisplay = formatReferrerInfo(userSource.referrer)
        parts.push(`🔗 **引荐网站:** ${referrerDisplay}`)
      } else if (userSource.medium === 'organic') {
        // 自然搜索 - 显示搜索引擎
        parts.push(`🔍 **搜索引擎:** ${referrerDomain}`)
      } else {
        // 其他情况 - 显示域名
        parts.push(`🔗 **来源页面:** ${referrerDomain}`)
      }
    } catch {
      // 忽略无效的referrer
    }
  }
  
  // 着陆页信息（有价值时显示）
  if (userSource.landingPage && userSource.landingPage.includes('?')) {
    try {
      const url = new URL(userSource.landingPage)
      const params = url.searchParams
      if (params.get('utm_source') || params.get('gclid')) {
        parts.push(`🔗 **着陆页:** ${url.pathname}${url.search}`)
      }
    } catch {
      // 忽略无效的URL
    }
  }
  
  return parts.join('  \n')
}





// 生成飞书机器人签名（以 stringToSign 作为 HMAC-SHA256 密钥，对空内容签名）
function generateFeishuSign(timestamp: number, secret: string): string {
  const stringToSign = `${timestamp}\n${secret}`
  return crypto.createHmac('sha256', stringToSign).update('').digest('base64')
}

// 发送消息到飞书群
async function sendToFeishu(formData: ContactFormData, clientIP: string, leadUrl = '', repeatNote = '') {
  // 构建体育项目显示文本
  const sportsMap: Record<string, string> = {
    'all': '🏆 全部球类 (All Sports)',
    'football': '⚽ 足球',
    'basketball': '🏀 篮球',
    'cricket': '🏏 板球',
    'tennis': '🎾 网球',
    'baseball': '⚾ 棒球',
    'hockey': '🏒 冰球',
    'american_football': '🏈 美式橄榄球',
    'rugby': '🏉 英式橄榄球',
    'esports': '🎮 电竞',
    'combat_wrestling': '🥊 格斗 / 摔跤 (Event)',
    'motorsport': '🏎️ 赛车 / F1 / MotoGP',
    'golf': '⛳ 高尔夫',
    'snooker': '🎱 斯诺克 / 桌球',
    'pingpong': '🏓 乒乓球',
    'badminton': '🏸 羽毛球',
    'volleyball': '🏐 排球',
    'racing': '🏎️ 赛车',
  }
  
  const sportsText = (formData.sportsInterests || [])
    .map((sport) => {
      if (sport.startsWith('other:')) return `定制：${sport.slice(6)}`
      return sportsMap[sport] || sport
    })
    .join(', ') || '按频道，不按单场球类'

  // 服务类型映射（支持单个或多个组合）
  const serviceTypeMap: Record<string, string> = {
    'website_app': '🌐 赛事直播线路接口服务（Streams 播放链接 / Push 推流二选一）',
    'obs_streaming': '🎙️ OBS直播流机器人',
    'both_scenarios': '📡 赛事直播线路（RTMP 推流）',
    'iptv': '📺 全球体育频道 (100+ 体育频道与球队台)'
  }
  const serviceText = formData.useCase
    .split(',')
    .map((k) => serviceTypeMap[k.trim()] || k.trim())
    .join(' + ')

  let message
  
  // 检查是否为多步骤表单
  if ('formType' in formData && formData.formType === 'multi_step') {
    // 多步骤表单的详细消息格式
    const viewerRangeMap: Record<string, string> = {
      '1-1000': '1-1,000人',
      '1000-10000': '1,000-10,000人', 
      '10000-100000': '10,000-100,000人',
      '100000+': '100,000人以上'
    }
    
    const budgetRangeMap: Record<string, string> = {
      '1000-5000': '$1,000-$5,000/月',
      '5000-15000': '$5,000-$15,000/月',
      '15000-50000': '$15,000-$50,000/月',
      '50000+': '$50,000以上/月'
    }
    
    const cooperationMap: Record<string, string> = {
      'monthly': '按月订阅',
      'quarterly': '按季度订阅', 
      'yearly': '按年订阅',
      'custom': '定制化合作'
    }

    // 构建紧凑的消息内容，优化排版
    const messageContent = `🎯 高价值客户咨询 - SportLiveAPI
📋 基本信息
🏢 公司名称: ${formData.companyName}
👤 联系人: ${formData.contactName} (${formData.position})
📧 邮箱地址: ${formData.email}
📱 联系电话: ${formData.phone}
💼 业务需求
⚽ 感兴趣的体育项目: ${sportsText}
🔧 服务需求: ${serviceText}
👥 目标用户群体: ${formData.targetAudience}
👀 并发观看人数: ${viewerRangeMap[formData.concurrentViewers] || formData.concurrentViewers}${formData.existingProductUrl ? `\n🌐 现有产品链接: ${formData.existingProductUrl}` : ''}
⚙️ 技术信息
💻 技术栈: ${formData.techStack}
🔌 需要API接口: ${formData.needApi ? '✅ 是' : '❌ 否'}
📅 预计上线时间: ${formData.launchTimeline}${formData.specialRequirements ? `\n📝 特殊需求: ${formData.specialRequirements}` : ''}
💰 商务信息
💳 预算范围: ${budgetRangeMap[formData.budgetRange] || formData.budgetRange}
🤝 合作模式: ${cooperationMap[formData.cooperationModel] || formData.cooperationModel}${formData.otherRequirements ? `\n📋 其他需求: ${formData.otherRequirements}` : ''}
📊 用户来源分析
${formData.userSource ? formatUserSourceInfo(formData.userSource, clientIP) : '📍 位置: ' + getLocationFromIP(clientIP)}
⏰ 咨询时间: ${new Date().toLocaleString('zh-CN', { 
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit', 
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })}
🚨 高价值客户！请优先处理，建议在2小时内与客户取得联系！
💡 提醒：详细的需求信息，适合进行深度商务沟通`

    message = {
      msg_type: 'text',
      content: {
        text: messageContent
      }
    }
  } else {
    // 简化表单的消息格式
    const simpleData = formData as SimpleContactFormData
    
    // 判断联系方式类型
    const isTelegram = simpleData.contactMethod.startsWith('Telegram') || simpleData.contactMethod.startsWith('@')
    const contactIcon = isTelegram ? '✈️' : '📱'

    const stageMap: Record<string, string> = {
      live_traffic: '🟢 已上线运营（有现成流量）',
      ready_soon: '🟡 开发收尾（预计 2–4 周内上线）',
      in_development: '🔵 研发进行中（1–3 个月内上线）',
      evaluating: '⚪ 立项筹备期（提前调研）',
    }
    const stageText = simpleData.projectStage ? (stageMap[simpleData.projectStage] || simpleData.projectStage) : ''

    const regionMap: Record<string, string> = {
      SEA: '东南亚',
      CN: '中国大陆',
      HMT: '港澳台（繁中）',
      JP_KR: '日韩',
      RU: '俄罗斯',
      EU_UK: '欧洲/英国',
      NA: '北美(US/CA)',
      LATAM: '拉美',
      SA_ME: '南亚/中东',
      AU_NZ: '澳新/非洲',
    }
    const useCaseParts = simpleData.useCase.split(',').map((item) => item.trim()).filter(Boolean)
    const onlyObsLead = useCaseParts.length === 1 && useCaseParts[0] === 'obs_streaming'
    const platformLabel = onlyObsLead ? '工作室名称' : '网站网址'
    const leadGrade = gradeLead({
      useCase: simpleData.useCase,
      projectStage: simpleData.projectStage,
      sportsInterests: simpleData.sportsInterests,
    })
    const icebreaker = buildLeadIcebreaker({
      grade: leadGrade.grade,
      useCase: simpleData.useCase,
      projectStage: simpleData.projectStage,
      sportsInterests: simpleData.sportsInterests,
      platform: simpleData.platformInfo,
      targetCountries: simpleData.targetCountries,
      locale: simpleData.userSource?.uiLocale,
      sourceSite: 'sportliveapi.com',
    })
    const formattedCountries = simpleData.targetCountries
      ? simpleData.targetCountries
          .split(',')
          .map((c) => regionMap[c.trim()] || c.trim())
          .join('、')
      : ''

    // 构建紧凑的消息内容，优化排版
    const messageContent = `${leadGrade.headline}
🎯 新客户咨询 - SportLiveAPI
📧 邮箱地址: ${simpleData.email}
${contactIcon} 联系方式: ${simpleData.contactMethod}
🎯 意向产品: ${serviceText}${stageText ? `\n🚀 项目阶段: ${stageText}` : ''}${formattedCountries ? `\n🌍 目标观众主要所在地: ${formattedCountries}` : ''}
⚽ 关注的体育项目: ${sportsText}${simpleData.streamerType ? `\n🎙️ 主播最大同时播流人数: ${({ '1': '1 人同时播', '2-5': '2–5 人同时播', '6-15': '6–15 人同时播', '15+': '15 人以上同时播' } as Record<string, string>)[simpleData.streamerType] || simpleData.streamerType}` : ''}${simpleData.platformInfo ? `\n🌐 ${platformLabel}: ${simpleData.platformInfo}` : ''}
📝 补充需求说明: ${simpleData.requirements || '暂无详细说明'}
📊 用户来源分析
${simpleData.userSource ? formatUserSourceInfo(simpleData.userSource, clientIP) : '📍 位置: ' + getLocationFromIP(clientIP)}
⏰ 咨询时间: ${new Date().toLocaleString('zh-CN', { 
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit', 
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })}
${leadGrade.nextStep}
🗣 主动沟通
方向：${icebreaker.direction}${icebreaker.copyText ? `\n可复制发给客户：\n${icebreaker.copyText}` : ''}`

    message = {
      msg_type: 'text',
      content: {
        text: messageContent
      }
    }
  }

  if (leadUrl && message?.content && typeof message.content.text === 'string') {
    message.content.text += `\n📋 线索卡片: ${leadUrl}`
  }
  if (repeatNote && message?.content && typeof message.content.text === 'string') {
    message.content.text += `\n${repeatNote}`
  }

  try {
    console.log('🔗 飞书机器人请求URL:', FEISHU_WEBHOOK_URL.replace(/hook\/[^?]*/, 'hook/***'))
    const payload: Record<string, unknown> = { ...message }
    if (FEISHU_SECRET) {
      const timestamp = Math.floor(Date.now() / 1000)
      payload.timestamp = String(timestamp)
      payload.sign = generateFeishuSign(timestamp, FEISHU_SECRET)
    }

    const response = await fetch(FEISHU_WEBHOOK_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload),
    })

    const result = await response.json()
    
    if (result.code === 0) {
      console.log('✅ 飞书消息发送成功')
      return { success: true, message: '飞书通知发送成功' }
    } else {
      console.error('❌ 飞书消息发送失败:', result)
      return { success: false, error: result.msg || '发送失败' }
    }
  } catch (error) {
    console.error('🔥 发送飞书消息时出错:', error)
    return { success: false, error: '网络错误' }
  }
}

function classifyWebSource(
  userSource: UserSourceInfo | undefined,
  origin: string,
  clientIP: string
): { sourceSite: string; sourceChannel: WebSourceChannel; sourceDetail: string } {
  let sourceSite = ''
  for (const candidate of [userSource?.landingPage, origin]) {
    if (!candidate) continue
    try {
      const host = new URL(candidate).hostname.replace(/^www\./i, '').toLowerCase()
      if (host && host !== 'localhost' && host !== '127.0.0.1') {
        sourceSite = host
        break
      }
    } catch {}
  }

  const src = (userSource?.source || '').toLowerCase()
  const med = (userSource?.medium || '').toLowerCase()
  const ref = (userSource?.referrer || '').toLowerCase()

  let sourceChannel: WebSourceChannel = 'other_web'
  if (src.includes('chatgpt') || src.includes('openai') || ref.includes('chatgpt.com') || ref.includes('chat.openai.com')) {
    sourceChannel = 'chatgpt'
  } else if (
    userSource?.gclid ||
    userSource?.fbclid ||
    med === 'cpc' ||
    med === 'ppc' ||
    med === 'paid' ||
    med === 'paid_search' ||
    med === 'display' ||
    userSource?.keywordSource === 'paid'
  ) {
    sourceChannel = 'paid_ad'
  } else if (
    med === 'organic' ||
    ['google', 'bing', 'baidu', 'sogou', '360', 'soso', 'shenma', 'yahoo', 'yandex', 'duckduckgo'].some((e) =>
      src.includes(e)
    )
  ) {
    sourceChannel = 'organic_search'
  } else if (src === 'direct' || med === 'direct' || (!src && !ref)) {
    sourceChannel = 'direct'
  } else if (med === 'referral' || ref) {
    sourceChannel = 'web_referral'
  }

  const detailParts = [
    userSource?.source && userSource.source !== 'direct' ? userSource.source : '',
    userSource?.campaign ? `活动:${userSource.campaign}` : '',
    userSource?.keyword ? `关键词:${userSource.keyword}` : '',
    clientIP,
  ].filter(Boolean)

  return {
    sourceSite: sourceSite || 'sportliveapi.com',
    sourceChannel,
    sourceDetail: detailParts.join(' · '),
  }
}

export async function POST(request: NextRequest) {
  try {
    const formData: ContactFormData = await request.json()
    const clientIP = getClientIP(request)
    
    // 调试：打印用户来源信息
    console.log('🔍 收到的用户来源信息:', formData.userSource)
    console.log('🌐 客户端IP:', clientIP)

    // 检查表单类型并进行相应验证
    if ('formType' in formData && formData.formType === 'multi_step') {
      // 多步骤表单验证
      const multiStepData = formData as MultiStepFormData
      
      // 验证必填字段
      if (!multiStepData.companyName || !multiStepData.contactName || !multiStepData.position || 
          !multiStepData.email || !multiStepData.phone || !multiStepData.sportsInterests?.length || 
          !multiStepData.useCase || !multiStepData.targetAudience || !multiStepData.concurrentViewers ||
          !multiStepData.techStack || !multiStepData.launchTimeline || !multiStepData.budgetRange || 
          !multiStepData.cooperationModel) {
        return NextResponse.json(
          { 
            success: false,
            error: '请填写所有必填字段' 
          },
          { status: 400 }
        )
      }

      // 邮箱格式验证
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
      if (!emailRegex.test(multiStepData.email)) {
        return NextResponse.json(
          { 
            success: false,
            error: '请输入有效的邮箱地址' 
          },
          { status: 400 }
        )
      }

      console.log('📝 收到高价值客户咨询:', {
        company: multiStepData.companyName,
        contact: multiStepData.contactName,
        email: multiStepData.email,
        phone: multiStepData.phone,
        sportsCount: multiStepData.sportsInterests.length,
        serviceType: multiStepData.useCase,
        budget: multiStepData.budgetRange
      })
    } else {
      // 简化表单验证
      const simpleData = formData as SimpleContactFormData
      
      // 验证必填字段（仅在选择赛事直播线路或全球体育频道时校验项目阶段与目标国家）
      const useCases = (simpleData.useCase || '').split(',').map((item) => item.trim()).filter(Boolean)
      const needsPlatformFields = useCases.includes('website_app') || useCases.includes('iptv')
      const needsSports = useCases.includes('website_app')
      const onlyObs = useCases.length === 1 && useCases[0] === 'obs_streaming'
      const sports = simpleData.sportsInterests || []
      const platform = simpleData.platformInfo?.trim() || ''
      const isEnLocale = simpleData.userSource?.uiLocale && simpleData.userSource.uiLocale !== 'zh' && simpleData.userSource.uiLocale !== 'zh-TW'
      if (
        !simpleData.email ||
        !simpleData.contactMethod ||
        !simpleData.useCase ||
        !platform ||
        (needsSports && sports.length === 0) ||
        (needsPlatformFields && !simpleData.projectStage) ||
        (needsPlatformFields && !simpleData.targetCountries?.trim())
      ) {
        return NextResponse.json(
          { 
            success: false,
            error: '请填写所有必填字段' 
          },
          { status: 400 }
        )
      }

      if (!onlyObs && !isPublicWebsiteUrl(platform)) {
        return NextResponse.json(
          {
            success: false,
            error: isEnLocale
              ? 'Enter a website address we can open. localhost and private addresses cannot be used to review the product.'
              : '请填写可以打开的网站地址。localhost 和内网地址无法用来了解产品',
          },
          { status: 400 }
        )
      }

      // 邮箱 MX 和 Telegram 页面查询互相独立，同时进行，避免提交时两段等待叠在一起
      const rawContact = simpleData.contactMethod.trim()
      const isTg = rawContact.startsWith('Telegram:')
      const isWa = rawContact.startsWith('WhatsApp:')
      const isEmailOnly = rawContact.startsWith('Email Only')
      const [emailCheck, tgCheck] = await Promise.all([
        verifyRealEmail(simpleData.email),
        isTg ? verifyTelegramAccountExists(rawContact) : Promise.resolve(null),
      ])
      if (!emailCheck.valid) {
        return NextResponse.json(
          {
            success: false,
            error: isEnLocale ? emailCheck.reasonEn : emailCheck.reasonZh,
          },
          { status: 400 }
        )
      }

      // 联系方式真实性校验（Telegram / WhatsApp / 以上都没有仅邮件联系）
      if (isTg) {
        if (!tgCheck) {
          return NextResponse.json(
            { success: false, error: isEnLocale ? 'Invalid contact method' : '错误的联系方式' },
            { status: 400 }
          )
        }
        if (!tgCheck.valid) {
          return NextResponse.json(
            {
              success: false,
              error: isEnLocale ? tgCheck.reasonEn : tgCheck.reasonZh,
            },
            { status: 400 }
          )
        }
        if (tgCheck.displayName) {
          simpleData.contactMethod = `${rawContact} (昵称: ${tgCheck.displayName})`
        }
      } else if (isWa) {
        const digits = rawContact.replace(/^WhatsApp:\s*/i, '').replace(/\D/g, '')
        const waValid =
          digits.length >= 8 &&
          digits.length <= 15 &&
          !digits.startsWith('0') &&
          !/^(\d)\1{6,}$/.test(digits) &&
          !'0123456789012345'.includes(digits) &&
          !'9876543210987654'.includes(digits)
        if (!waValid) {
          return NextResponse.json(
            {
              success: false,
              error: isEnLocale
                ? 'Invalid WhatsApp number: Please enter a real mobile number with country code.'
                : '错误的联系方式：请输入带国际区号的真实 WhatsApp 手机号',
            },
            { status: 400 }
          )
        }
      } else if (isEmailOnly) {
        simpleData.contactMethod = '无 Telegram / WhatsApp（请通过邮箱联系）'
      } else {
        return NextResponse.json(
          {
            success: false,
            error: isEnLocale ? 'Invalid contact method' : '错误的联系方式',
          },
          { status: 400 }
        )
      }

      const leadGrade = gradeLead({
        useCase: simpleData.useCase,
        projectStage: simpleData.projectStage,
        sportsInterests: simpleData.sportsInterests,
      })
      console.log('📝 收到新的客户咨询:', {
        email: simpleData.email,
        contactMethod: simpleData.contactMethod,
        sportsCount: simpleData.sportsInterests.length,
        serviceType: simpleData.useCase,
        grade: leadGrade.grade,
        reason: leadGrade.reason,
      })
    }

    // 先入库并完成归因，成功页和确认信才能显示对应销售。飞书和确认信仍放到响应之后。
    const origin = request.nextUrl.origin
    let leadUrl = ''
    let saveResult: LeadSaveResult | null = null
    if (!('formType' in formData)) {
      try {
        const webSource = classifyWebSource(formData.userSource, origin, clientIP)
        saveResult = await saveIncomingLeadWithAttribution({
          email: formData.email,
          contact: formData.contactMethod,
          platform: formData.platformInfo,
          products: formData.useCase.split(',').map((item) => item.trim()).filter(Boolean),
          sports: formData.sportsInterests || [],
          regions: (formData.targetCountries || '').split(',').map((item) => item.trim()).filter(Boolean),
          stage: formData.projectStage,
          streamerType: formData.streamerType,
          locale: formData.userSource?.uiLocale,
          sourceCategory: 'website',
          sourceSite: webSource.sourceSite,
          sourceChannel: webSource.sourceChannel,
          source: webSource.sourceDetail,
          clientIP,
          requirements: formData.requirements,
        })
        leadUrl = `${origin}/private/leads#${saveResult.lead.id}`
      } catch (error) {
        console.error('线索入库失败:', error)
      }
    }
    const manager = resolveSalesContact(saveResult?.lead.owner || 'elon@sportliveapi.com')

    const delivery = (async () => {
      const sendFeishuPromise = (async (): Promise<{ success: boolean; error?: string }> => {
        if (saveResult?.attributed && saveResult.crossSite && !('formType' in formData)) {
          const routed = await sendAttributionLarkAlert({
            lead: saveResult.lead,
            originalLead: saveResult.originalLead,
            ownerSite: saveResult.ownerSite,
            submittedSite: saveResult.submittedSite,
            crossSite: true,
            matchedBy: saveResult.matchedBy,
            matchedLabel: saveResult.matchedLabel,
            submittedEmail: formData.email,
            submittedContact: formData.contactMethod,
            submittedPlatform: formData.platformInfo,
            submittedRequirements: formData.requirements,
            submittedProducts: formData.useCase.split(',').map((item) => item.trim()).filter(Boolean),
            clientIP,
            crmUrl: leadUrl,
            originalCrmUrl: saveResult.originalLead
              ? `${origin}/private/leads#${saveResult.originalLead.id}`
              : undefined,
          })
          if (routed.success) return { success: true }
          console.warn('⚠️ 原归属站点机器人未配置或推送失败，降级推送到本站群:', routed)
        }
        const repeatNote =
          saveResult?.attributed && !saveResult.crossSite && saveResult.originalLead
            ? `🔁 同站再次留资（已新建卡片，关联原卡 ${saveResult.originalLead.id} · 命中：${saveResult.matchedLabel}）`
            : ''
        return sendToFeishu(formData, clientIP, leadUrl, repeatNote)
      })()

      const [feishuResult, mailResult] = await Promise.all([
        sendFeishuPromise,
        sendLeadConfirmation({
          to: formData.email,
          locale: formData.userSource?.uiLocale,
          contactMethod: 'contactMethod' in formData ? formData.contactMethod : formData.phone,
          owner: manager.email,
        }),
      ])
      console.log('📤 推送结果:', {
        feishu: feishuResult.success ? '✅ 成功' : '❌ 失败',
        mail: mailResult.sent ? '✅ 确认信已发' : `❌ ${mailResult.error || '未发送'}`,
        lead: leadUrl || '未建卡',
        attribution: saveResult?.attributed
          ? `${saveResult.ownerSite} (${saveResult.matchedBy})`
          : '新线索',
      })
      if (!feishuResult.success) {
        console.error('⚠️ 飞书消息发送失败:', { feishu: feishuResult.error })
      }
    })().catch((error) => {
      console.error('后台投递失败:', error)
    })
    waitUntil(delivery)

    return NextResponse.json({
      success: true,
      message: '咨询提交成功！我们将在新加坡时间（UTC+8）工作时段 10:30–20:30 内，第一时间与您联系并提供报价。',
      manager,
    })
  } catch (error) {
    console.error('💥 处理表单提交时出错:', error)
    return NextResponse.json(
      { 
        success: false,
        error: '服务器暂时繁忙，请稍后重试或直接邮件联系：business@sportliveapi.com' 
      },
      { status: 500 }
    )
  }
}

// 处理CORS预检请求
export async function OPTIONS() {
  return new NextResponse(null, {
    status: 200,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    },
  })
}