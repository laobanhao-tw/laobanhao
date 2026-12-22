export const departments = {
  support: {
    name: { 'zh-TW': '客服部', en: 'Support' },
    color: '#08665e',
    path: 'M3 14v-3a9 9 0 0 1 18 0v6q0 4-5 4h-4M3 12h4v6H5q-2 0-2-2zM21 12h-4v6h4',
  },
  marketing: {
    name: { 'zh-TW': '行銷部', en: 'Marketing' },
    color: '#b5411b',
    path: 'M3 9h5l10-5v15L8 14H3zM8 9v5l2 7H6l-2-7M21 10v3',
  },
  sales: {
    name: { 'zh-TW': '業務部', en: 'Sales' },
    color: '#a52d55',
    path: 'M5 3h4l2 5-3 2q2 4 6 6l2-3 5 2v4q0 2-3 2A18 18 0 0 1 3 6q0-3 2-3Z',
  },
  commerce: {
    name: { 'zh-TW': '電商部', en: 'E-commerce' },
    color: '#89500e',
    path: 'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5V13',
  },
  finance: {
    name: { 'zh-TW': '財務部', en: 'Finance' },
    color: '#376826',
    path: 'M6 2h12q2 0 2 2v16q0 2-2 2H6q-2 0-2-2V4q0-2 2-2ZM8 7h8M8 13h.1m3.9 0h.1m3.9 0h.1M8 17h.1m3.9 0h.1m3.9 0h.1',
  },
  design: {
    name: { 'zh-TW': '設計部', en: 'Design' },
    color: '#793a94',
    path: 'M12 22a10 10 0 1 1 10-10q0 4-5 4h-2q-2 0-1 2 2 4-2 4ZM7 11h.5M10 7h.5M15 7h.5M18 11h.5',
  },
  engineering: {
    name: { 'zh-TW': '工程部', en: 'Engineering' },
    color: '#3253a2',
    path: 'M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16',
  },
  operations: {
    name: { 'zh-TW': '營運部', en: 'Operations' },
    color: '#36596d',
    path: 'M8 5H4v17h16V5h-4M8 3h8v4H8zM8 14l3 3 5-6',
  },
  personal: {
    name: { 'zh-TW': '個人助理', en: 'Personal' },
    color: '#894235',
    path: 'M5 3h15v18H5zM9 3v18M3 8h3M3 16h3M12 8h5M12 12h3',
  },
} as const

export type Department = keyof typeof departments
export function isDepartment(id: string): id is Department {
  return Object.hasOwn(departments, id)
}
