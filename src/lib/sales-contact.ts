export interface SalesContact {
  name: string
  email: string
  telegram: string
  telegramUrl: string
}

const ELON: SalesContact = {
  name: 'Elon',
  email: 'elon@sportliveapi.com',
  telegram: 'sla_elon',
  telegramUrl: 'https://t.me/sla_elon',
}

const BIBBY: SalesContact = {
  name: 'Bibby',
  email: 'bibby@sportliveapi.com',
  telegram: 'smash_36',
  telegramUrl: 'https://t.me/smash_36',
}

export function resolveSalesContact(owner?: string | null): SalesContact {
  const value = String(owner || '').trim().toLowerCase()
  if (value.startsWith('bibby@') || value === 'bibby') return BIBBY
  return ELON
}
