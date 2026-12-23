// ponytail: one set of field lengths for form inputs, saved profiles and AI proposals.
export const businessLimits = {
  intro: 600, site: 300, hours: 300, channels: 600, products: 3000, payment: 600,
  shipping: 600, returns: 600, faq: 3000, tone: 300, avoid: 600,
} as const
export type BusinessField = keyof typeof businessLimits
export type BusinessNote = { q: string; a: string; at: string }
// ponytail: keep learned facts and preferences bounded in storage and prompts.
export const noteLimit = 60
export const memoryLimit = 20
export const learnedTextLimit = 200
export type Business = Partial<Record<BusinessField, string>> & { notes?: BusinessNote[] }
export const businessFields = Object.keys(businessLimits) as BusinessField[]
