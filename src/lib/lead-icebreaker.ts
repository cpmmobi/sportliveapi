export interface LeadIcebreaker {
  /** Chinese note for the assigned sales manager: what to ask, and what not to do. */
  direction: string
  /** Message in the customer's site language. Empty when they should not reach out. */
  copyText: string
}

type Locale = 'zh' | 'zh-TW' | 'en'

const WESTERN = new Set(['EU_UK', 'NA', 'LATAM'])

const SPORT_ZH: Record<string, string> = {
  football: '足球',
  basketball: '篮球',
  cricket: '板球',
  tennis: '网球',
  baseball: '棒球',
  hockey: '冰球',
  american_football: '美式橄榄球',
  rugby: '英式橄榄球',
  esports: '电竞',
  combat_wrestling: '格斗',
  motorsport: '赛车',
  golf: '高尔夫',
  snooker: '斯诺克',
}

const SPORT_ZH_TW: Record<string, string> = {
  football: '足球',
  basketball: '籃球',
  cricket: '板球',
  tennis: '網球',
  baseball: '棒球',
  hockey: '冰球',
  american_football: '美式橄欖球',
  rugby: '英式橄欖球',
  esports: '電競',
  combat_wrestling: '格鬥',
  motorsport: '賽車',
  golf: '高爾夫',
  snooker: '司諾克',
}

const SPORT_EN: Record<string, string> = {
  football: 'football',
  basketball: 'basketball',
  cricket: 'cricket',
  tennis: 'tennis',
  baseball: 'baseball',
  hockey: 'ice hockey',
  american_football: 'American football',
  rugby: 'rugby',
  esports: 'esports',
  combat_wrestling: 'combat sports',
  motorsport: 'motorsport',
  golf: 'golf',
  snooker: 'snooker',
}

const PLACEHOLDER_EXACT = new Set([
  'none',
  'null',
  'nil',
  'n/a',
  'na',
  'no',
  'nope',
  'tbd',
  'todo',
  'test',
  'testing',
  'demo',
  'example',
  'sample',
  'abc',
  'abcd',
  '123',
  '1234',
  '12345',
  '123456',
  'xxx',
  'xxxx',
  'aaa',
  'asdf',
  'qwerty',
  'website',
  'site',
  'app',
  'coming soon',
  'not yet',
  'under construction',
  'private',
  'secret',
  '暂无',
  '暂未上线',
  '暂无网址',
  '暂无网站',
  '无',
  '没有',
  '还没上线',
  '未上线',
  '待定',
  '开发中',
  '测试',
  '随便',
  '保密',
  '私聊',
  '稍后提供',
  '暫無',
  '無',
  '沒有',
  '未上線',
  '開發中',
  '測試',
  '私聊',
])

/**
 * Search engines, big-tech portals, social networks, mail providers, dummy domains,
 * and our own sites — never treat these as a customer's real business website.
 */
const PLACEHOLDER_DOMAINS = [
  'bing.com',
  'google.com',
  'google.com.hk',
  'google.com.tw',
  'google.co.uk',
  'google.co.jp',
  'google.cn',
  'baidu.com',
  'yahoo.com',
  'yandex.com',
  'yandex.ru',
  'duckduckgo.com',
  'sogou.com',
  'so.com',
  'qq.com',
  '163.com',
  '126.com',
  'sina.com',
  'sina.com.cn',
  'sohu.com',
  'taobao.com',
  'tmall.com',
  'jd.com',
  'amazon.com',
  'apple.com',
  'microsoft.com',
  'msn.com',
  'bilibili.com',
  'douyin.com',
  'zhihu.com',
  'weibo.com',
  'wikipedia.org',
  'reddit.com',
  'github.com',
  'linkedin.com',
  'youtube.com',
  'youtu.be',
  'tiktok.com',
  'facebook.com',
  'fb.com',
  'instagram.com',
  'twitter.com',
  'x.com',
  't.me',
  'telegram.org',
  'telegram.me',
  'whatsapp.com',
  'wa.me',
  'wechat.com',
  'discord.com',
  'discord.gg',
  'gmail.com',
  'hotmail.com',
  'outlook.com',
  'icloud.com',
  'proton.me',
  'protonmail.com',
  'example.com',
  'example.org',
  'example.net',
  'test.com',
  'demo.com',
  'abc.com',
  '123.com',
  '123456.com',
  'xxx.com',
  'aaa.com',
  'asdf.com',
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  'sportliveapi.com',
  'sportstreamhd.com',
]

function extractHostname(value: string): string {
  const cleaned = value.trim().toLowerCase()
  const match = cleaned.match(/(?:https?:\/\/)?(?:www\.)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9-]{2,})+)/i)
  if (!match) return ''
  return match[1].replace(/^www\./, '').toLowerCase()
}

export function isPlaceholderPlatform(platform?: string): boolean {
  const raw = (platform || '').trim()
  if (!raw) return true
  const lower = raw.toLowerCase()
  if (PLACEHOLDER_EXACT.has(lower)) return true
  // Single character, pure numbers/punctuation, or repeated same character (e.g. "111", "aaa", "...")
  if (lower.length <= 1 || /^[\d\s._\-/?!@#$%^&*]+$/.test(lower) || /^(.)\1{2,}$/.test(lower)) {
    return true
  }
  const host = extractHostname(lower)
  if (host) {
    if (/^\d+(?:\.\d+)+$/.test(host)) return true
    if (PLACEHOLDER_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`))) {
      return true
    }
  }
  return false
}

export function resolveBrandManager(sourceSite?: string): {
  brandName: string
  managerName: string
  email: string
  telegram: string
} {
  const site = (sourceSite || '').trim().toLowerCase()
  if (site.includes('sportstreamhd')) {
    return {
      brandName: 'SportStreamHD',
      managerName: 'Bibby',
      email: 'bibby@sportstreamhd.com',
      telegram: 'smash_36',
    }
  }
  return {
    brandName: 'SportLiveAPI',
    managerName: 'Elon',
    email: 'elon@sportliveapi.com',
    telegram: 'sla_elon',
  }
}

export function buildLeadIcebreaker(input: {
  grade: 'A' | 'B' | 'C'
  useCase: string
  projectStage?: string
  sportsInterests?: string[]
  platform?: string
  targetCountries?: string
  locale?: string
  sourceSite?: string
  brandName?: string
  managerName?: string
}): LeadIcebreaker {
  const products = (input.useCase || '').split(',').map((item) => item.trim()).filter(Boolean)
  const hasLines = products.includes('website_app')
  const hasIptv = products.includes('iptv')
  const hasObs = products.includes('obs_streaming')
  const onlyObs = products.length === 1 && hasObs
  const sports = hasLines ? input.sportsInterests || [] : []
  const locale = normalizeLocale(input.locale)
  const site = (input.platform || '').trim()
  const siteIsPlaceholder = isPlaceholderPlatform(site)
  const westernOnly = isWesternOnly(input.targetCountries)
  const askChannels = input.grade === 'A' && westernOnly && hasLines && !hasIptv
  const profile = resolveBrandManager(input.sourceSite)
  const brandName = (input.brandName || profile.brandName).trim()
  const managerName = (input.managerName || profile.managerName).trim()

  if (input.grade === 'C') {
    return {
      direction: '先不要主动联系，也不要发报价。客户如果回复了确认信，再请对方发真实网址/目标产品形态，并确认最先上哪 1 到 3 个球类。',
      copyText: '',
    }
  }

  const direction = buildDirection({
    grade: input.grade,
    hasLines,
    hasIptv,
    hasObs,
    onlyObs,
    sportCount: sports.length,
    westernOnly,
    site,
    siteIsPlaceholder,
  })

  const copyText =
    input.grade === 'A'
      ? buildACopy({
          locale,
          hasLines,
          hasIptv,
          onlyObs,
          sports,
          site,
          siteIsPlaceholder,
          projectStage: input.projectStage,
          askChannels,
          brandName,
          managerName,
        })
      : buildBCopy({
          locale,
          hasLines,
          hasIptv,
          hasObs,
          sports,
          site,
          siteIsPlaceholder,
          brandName,
          managerName,
        })

  return { direction, copyText }
}

function buildDirection(input: {
  grade: 'A' | 'B'
  hasLines: boolean
  hasIptv: boolean
  hasObs: boolean
  onlyObs: boolean
  sportCount: number
  westernOnly: boolean
  site: string
  siteIsPlaceholder: boolean
}): string {
  const parts: string[] = []

  if (!input.onlyObs && input.siteIsPlaceholder) {
    if (input.site) {
      parts.push(
        `⚠️ 客户填的「${input.site}」疑似占位/非真实业务站，不要顺着问这个域名；请对方发真实网址、App 或参考站，方便访问看形态并评估联赛覆盖。`
      )
    } else {
      parts.push('客户未填网址，先请对方发真实网站/App 或目标参考站，方便评估联赛覆盖与线路配置。')
    }
  }

  if (input.grade === 'B') {
    if (input.hasLines && input.sportCount > 0 && input.sportCount <= 3) {
      parts.push('先不要报价。先拿到真实网站/App 或竞品参考站评估产品匹配度与联赛覆盖，顺便确认预计联调时间，球类不要让他重选。')
    } else {
      parts.push('先不要报价。先拿到真实网站/App 或竞品参考站评估产品匹配度与联赛覆盖，再帮他收窄首批范围。')
    }
  } else if (input.onlyObs) {
    parts.push('破冰只确认一件事：对方是不是主播或主播团队（排除网站/App 客户误选）。足篮和人数不要再问，先不要报价，也先不要问进哪个群。')
  } else if (input.hasLines && input.hasIptv) {
    parts.push('先问这次先接线路还是先接频道。不要两套一起报价。')
  } else if (input.hasLines) {
    if (!input.siteIsPlaceholder) {
      parts.push('确认网址是否直接接入，顺便访问看站内赛程评估联赛覆盖。球类不要让他重选。')
    } else {
      parts.push('球类不要让他重选。')
    }
  } else if (input.hasIptv) {
    parts.push('确认产品形态和观众所在地。不要展开球类菜单。')
  } else {
    parts.push('先确认真实产品形态，再确认这次要接哪一块。')
  }

  if (input.grade === 'A' && input.westernOnly && input.hasLines && !input.hasIptv) {
    parts.push('观众只在欧洲、北美或拉美。如果他只要英超、NBA 这类，问全球体育频道是否已经够用。')
  }
  if (input.grade === 'A' && input.sportCount > 0) {
    parts.push('破冰先不要报价，等客户回复看清产品与联赛覆盖后再出方案。')
  }
  return parts.join('')
}

function buildACopy(input: {
  locale: Locale
  hasLines: boolean
  hasIptv: boolean
  onlyObs: boolean
  sports: string[]
  site: string
  siteIsPlaceholder: boolean
  projectStage?: string
  askChannels: boolean
  brandName: string
  managerName: string
}): string {
  const sportsText = formatSports(input.sports, input.locale)
  const isReadySoon = input.projectStage === 'ready_soon'

  if (input.locale === 'en') {
    const intro = `Hi, this is ${input.managerName} from ${input.brandName}. I just received your inquiry from our website.`
    if (input.onlyObs) {
      return `${intro} Saw you are looking at the OBS streaming bot. Quick check: are you a streamer or a streaming team?`
    }
    if (input.hasLines && input.hasIptv) {
      if (input.siteIsPlaceholder) {
        return `${intro} Saw you are looking at both live match lines${sportsText ? ` (${sportsText})` : ''} and global sports channels. Could you share your website/app or a reference site, and which one you plan to launch first?`
      }
      return `${intro} Saw ${input.site} is looking at both live match lines${sportsText ? ` (${sportsText})` : ''} and global sports channels. Which one do you plan to launch first?`
    }
    if (input.hasLines) {
      const channelQ = input.askChannels
        ? ' Also, if you mainly need top competitions like the Premier League and NBA, would Global Sports Channels fit better?'
        : ''
      if (input.siteIsPlaceholder) {
        return `${intro} Saw you need live match lines${sportsText ? ` for ${sportsText}` : ''}. Could you share your website/app or a reference site you want to build like?${channelQ}`
      }
      if (isReadySoon) {
        return `${intro} Saw you plan to launch soon with live match lines${sportsText ? ` for ${sportsText}` : ''}. Is ${input.site} your upcoming site or a reference site?${channelQ}`
      }
      return `${intro} Saw you need live match lines${sportsText ? ` for ${sportsText}` : ''}. Are you planning to integrate directly into ${input.site}?${channelQ}`
    }
    if (input.siteIsPlaceholder) {
      return `${intro} Saw you are looking for Global Sports Channels. Could you share your website/app or a reference site?`
    }
    return `${intro} Saw you want Global Sports Channels for ${input.site}. Are you integrating into this site directly, and should we match the channels to your selected regions?`
  }

  const isTw = input.locale === 'zh-TW'
  const intro = isTw
    ? `你好，我是 ${input.brandName} 的 ${input.managerName}，剛收到你在網站提交的諮詢。`
    : `你好，我是 ${input.brandName} 的 ${input.managerName}，刚收到你在网站提交的咨询。`

  if (input.onlyObs) {
    return isTw
      ? `${intro}看到你在諮詢 OBS 直播流機器人，先確認下，你這邊是主播或主播團隊嗎？`
      : `${intro}看到你在咨询 OBS 直播流机器人，先确认下，你这边是主播或主播团队吗？`
  }

  if (input.hasLines && input.hasIptv) {
    if (input.siteIsPlaceholder) {
      return isTw
        ? `${intro}看到你們同時在看賽事直播線路${sportsText ? `（${sportsText}）` : ''}和全球體育頻道，方便發下你們的網站/App 或競品參考站嗎？這次打算先接哪一塊？`
        : `${intro}看到你们同时在看赛事直播线路${sportsText ? `（${sportsText}）` : ''}和全球体育频道，方便发下你们的网站/App 或竞品参考站吗？这次打算先接哪一块？`
    }
    return isTw
      ? `${intro}看到 ${input.site} 同時在看賽事直播線路${sportsText ? `（${sportsText}）` : ''}和全球體育頻道，這次打算先接哪一塊？`
      : `${intro}看到 ${input.site} 同时在看赛事直播线路${sportsText ? `（${sportsText}）` : ''}和全球体育频道，这次打算先接哪一块？`
  }

  if (input.hasLines) {
    const channelQ = isTw
      ? '另外如果主要覆蓋英超、NBA 這類歐美頂級賽事，全球體育頻道會不會更合適？'
      : '另外如果主要覆盖英超、NBA 这类欧美顶级赛事，全球体育频道会不会更合适？'
    let base: string
    if (input.siteIsPlaceholder) {
      base = isTw
        ? `${intro}看到你們要接${sportsText ? `${sportsText}的` : ''}賽事直播線路，方便發下你們的網站/App，或者想參考的競品站嗎？`
        : `${intro}看到你们要接${sportsText ? `${sportsText}的` : ''}赛事直播线路，方便发下你们的网站/App，或者想参考的竞品站吗？`
    } else if (isReadySoon) {
      base = isTw
        ? `${intro}看到你們近期準備上線，要接${sportsText ? `${sportsText}的` : ''}賽事直播線路，${input.site} 是你們的新站還是參考站？`
        : `${intro}看到你们近期准备上线，要接${sportsText ? `${sportsText}的` : ''}赛事直播线路，${input.site} 是你们的新站还是参考站？`
    } else {
      base = isTw
        ? `${intro}看到你們要接${sportsText ? `${sportsText}的` : ''}賽事直播線路，是準備直接接入 ${input.site} 這個站嗎？`
        : `${intro}看到你们要接${sportsText ? `${sportsText}的` : ''}赛事直播线路，是准备直接接入 ${input.site} 这个站吗？`
    }
    return input.askChannels ? `${base}${channelQ}` : base
  }

  if (input.siteIsPlaceholder) {
    return isTw
      ? `${intro}看到你們要接全球體育頻道，方便發下你們的網站/App 或競品參考站嗎？`
      : `${intro}看到你们要接全球体育频道，方便发下你们的网站/App 或竞品参考站吗？`
  }

  return isTw
    ? `${intro}看到你們要給 ${input.site} 接全球體育頻道，是準備直接接入這個站嗎？頻道按你選的觀眾區域來配就可以嗎？`
    : `${intro}看到你们要给 ${input.site} 接全球体育频道，是准备直接接入这个站吗？频道按你选的观众区域来配就可以吗？`
}

function buildBCopy(input: {
  locale: Locale
  hasLines: boolean
  hasIptv: boolean
  hasObs: boolean
  sports: string[]
  site: string
  siteIsPlaceholder: boolean
  brandName: string
  managerName: string
}): string {
  const sportsText = formatSports(input.sports, input.locale)
  const narrowSportsAlready = input.hasLines && input.sports.length > 0 && input.sports.length <= 3

  if (input.locale === 'en') {
    const intro = `Hi, this is ${input.managerName} from ${input.brandName}. I just received your inquiry from our website.`
    const siteAsk = input.siteIsPlaceholder
      ? 'Could you share your website/app or a reference site?'
      : `Is ${input.site} your existing platform or a reference site?`
    if (narrowSportsAlready) {
      return `${intro} Saw you are focusing on ${sportsText}. ${siteAsk} Roughly when do you plan to start integration?`
    }
    if (input.hasLines) {
      return `${intro} ${siteAsk} Also, which 1 to 3 sports do you plan to launch first?`
    }
    if (input.hasIptv) {
      return `${intro} ${siteAsk} Do you want the full channel package, or match lines on your own schedule as well?`
    }
    return `${intro} ${siteAsk} Which service do you plan to launch first?`
  }

  const isTw = input.locale === 'zh-TW'
  const intro = isTw
    ? `你好，我是 ${input.brandName} 的 ${input.managerName}，剛收到你在網站提交的諮詢。`
    : `你好，我是 ${input.brandName} 的 ${input.managerName}，刚收到你在网站提交的咨询。`

  const siteAsk = input.siteIsPlaceholder
    ? isTw
      ? '方便發下你們的網站/App 或競品參考站嗎？'
      : '方便发下你们的网站/App 或竞品参考站吗？'
    : isTw
      ? `${input.site} 是你們現有平台還是參考站？`
      : `${input.site} 是你们现有平台还是参考站？`

  if (narrowSportsAlready) {
    return isTw
      ? `${intro}看到你們主要關注${sportsText}，${siteAsk}大概預計什麼時候開始聯調？`
      : `${intro}看到你们主要关注${sportsText}，${siteAsk}大概预计什么时候开始联调？`
  }
  if (input.hasLines) {
    return isTw
      ? `${intro}${siteAsk}另外首批最先打算上哪 1 到 3 個球類？`
      : `${intro}${siteAsk}另外首批最先打算上哪 1 到 3 个球类？`
  }
  if (input.hasIptv) {
    return isTw
      ? `${intro}${siteAsk}另外你們是要整包頻道，還是之後也會按單場接進自己的賽程？`
      : `${intro}${siteAsk}另外你们是要整包频道，还是之后也会按单场接进自己的赛程？`
  }
  return isTw
    ? `${intro}${siteAsk}這次最先計劃接入哪一塊？`
    : `${intro}${siteAsk}这次最先计划接入哪一块？`
}

function formatSports(sports: string[], locale: Locale): string {
  const names = sports.slice(0, 3).map((sport) => sportName(sport, locale))
  if (names.length === 0) return ''
  if (locale === 'en') return names.join(', ')
  return names.join('、')
}

function sportName(sport: string, locale: Locale): string {
  if (sport.startsWith('other:')) return sport.slice(6)
  if (locale === 'en') return SPORT_EN[sport] || sport
  if (locale === 'zh-TW') return SPORT_ZH_TW[sport] || SPORT_ZH[sport] || sport
  return SPORT_ZH[sport] || sport
}

function isWesternOnly(targetCountries?: string): boolean {
  const parts = (targetCountries || '').split(',').map((item) => item.trim()).filter(Boolean)
  return parts.length > 0 && parts.every((part) => WESTERN.has(part))
}

function normalizeLocale(locale?: string): Locale {
  if (locale === 'en') return 'en'
  if (locale === 'zh-TW') return 'zh-TW'
  return 'zh'
}
