import { cleanText } from './business'
import { translate } from '../shared/i18n'
import type { Draft, Language, OwnerQuestion } from '../shared/model'

// ponytail: keep the owner’s question card short and the choices readable.
const questionLimit = 3
const optionLimit = 4
const questionLength = 120
const optionLength = 40
// ponytail: keep only five previous bodies per draft.
export const versionLimit = 5

const marker = /^(?:【需要老闆回答】|\[Owner, please answer\])$/i
const bullet = /^\s*(?:[-*•]\s+|[（(]?\d+[.)）、．]\s*)/
const fence = /^\s*(`{3,}|~{3,})/
const clipped = (text: string, limit: number) => text.trimStart().slice(0, limit).replace(/[\ud800-\udbff]$/, '').trimEnd()

export function outputContract(language: Language, line = false) {
  // ponytail: set the length and hashtag ceilings in the prompt without cutting off finished prose.
  return [
    translate(language, 'outputRule'),
    translate(language, line ? 'lineOutputLength' : 'outputLength'),
    translate(language, 'questionRule'),
  ].join('\n')
}

export function cleanDraft(body: string) {
  const lines = body.trim().split(/\r\n?|\n/).map(line => line
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#{1,6})?[ \t]*$/, '$1')
    .replace(/(?:[a-z][\w+.-]*:\/\/|mailto:|www\.)\S+|#[\p{L}\p{M}\p{N}_]+|(?<!\w)(\*{1,3}|_{1,3})(?=\S)(.+?)(?<=\S)\1(?!\w)/giu,
      (match, _mark, text) => text ?? match)
    .replace(/^([ \t]*)- /, '$1・'))
  const label = /^[\p{L} \t]+[:：]\s*$/u
  if (label.test(lines[0])) lines.shift()
  if (label.test(lines.at(-1) ?? '')) lines.pop()
  return lines.join('\n').replace(/\n(?:[ \t]*\n){2,}/g, '\n\n').trim()
}

export function readyDraft(raw: string) {
  const draft = parseDraft(raw)
  return { ...draft, body: cleanDraft(draft.body) }
}

export function parseDraft(raw: string): { body: string; questions?: OwnerQuestion[] } {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n')
  const start = lines.findIndex(line => marker.test(cleanText(line)))
  if (start < 0) return { body: raw.trim() }

  const visible = lines.slice(0, start)
  let open: { index: number; token: string } | undefined
  visible.forEach((line, index) => {
    const token = line.match(fence)?.[1]
    if (!token) return
    if (!open) open = { index, token }
    else if (token[0] === open.token[0] && token.length >= open.token.length &&
      line.trim() === token) open = undefined
  })
  if (open) {
    if (visible.slice(open.index + 1).some(line => line.trim())) visible.push(open.token)
    else visible.length = open.index
    return { body: visible.join('\n').trim() }
  }

  const questions: OwnerQuestion[] = []
  for (const rawLine of lines.slice(start + 1)) {
    const line = cleanText(rawLine).replace(/\t+/g, ' ').replace(bullet, '').trim()
    if (marker.test(line) || fence.test(line) || questions.length === questionLimit) break
    const parts = line.split(/[|｜]/).map(part => part.trim())
    const [question, choices = '', recommendation = ''] = parts
    if (parts.length > 3 || !/[\p{L}\p{N}]/u.test(question) ||
      /[<>【】\[\]]/.test(question) || /^(?:建議|Suggested)\s*[:：]/i.test(question)) continue
    const q = clipped(question, questionLength)
    const options = [...new Set(choices.split(/[/／]/).map(option => clipped(option, optionLength)).filter(Boolean))]
      .slice(0, optionLimit)
    const match = (recommendation || choices).match(/^(?:建議|Suggested)\s*[:：]\s*(.+)$/i)
    if (match && !recommendation) options.length = 0
    const suggested = match && options.find(option => option === clipped(match[1].trim(), optionLength))
    questions.push({ q, options, ...(suggested ? { suggested } : {}) })
  }
  return { body: visible.join('\n').trim(), ...(questions.length && { questions }) }
}

export function validQuestions(value: unknown): value is OwnerQuestion[] {
  const clean = (text: unknown, limit: number): text is string =>
    typeof text === 'string' && !!text && text.length <= limit && text === cleanText(text) && !/[\t\r\n]/.test(text)
  return Array.isArray(value) && value.length <= questionLimit && value.every(question =>
    question && clean(question.q, questionLength) && Array.isArray(question.options) &&
    question.options.length <= optionLimit && question.options.every((option: unknown) => clean(option, optionLength)) &&
    (question.suggested === undefined || question.options.includes(question.suggested)))
}

export function draftVersion(draft: Draft, back: number) {
  return back === 0 ? draft.body : draft.versions?.at(-back) ?? draft.body
}
