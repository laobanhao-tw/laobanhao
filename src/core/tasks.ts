import { outputContract, parseDraft, readyDraft } from './draftLoop'
import { memberContext, quotedData } from './business'
import { translate, type Key } from '../shared/i18n'
import { findRole, role, roles } from '../shared/roles'
import { EngineError } from './engine'
import type { Draft, Engine, Failure, Member, OfficeView, Task } from '../shared/model'

type Assignment = { to: string; instruction: string }
export function parsePlan(raw: string, ids: string[], assistant?: string): Assignment[] {
  return assignments(JSON.parse(raw), ids, assistant)
}

function assignments(list: unknown, ids: string[], assistant?: string): Assignment[] {
  if (
    !Array.isArray(list) ||
    !list.length ||
    !list.every(
      (a) =>
        a &&
        Object.keys(a).length === 2 &&
        typeof a.to === 'string' && a.to.trim() &&
        (ids.includes(a.to) || assistant !== undefined) &&
        typeof a.instruction === 'string' &&
        a.instruction.trim(),
    )
  )
    throw Error('Invalid plan')
  return list.map(({ to, instruction }: Assignment) => ({ to: ids.includes(to) ? to : assistant!, instruction }))
}
export async function getPlan(ask: () => Promise<string>, ids: string[], assistant: string, text: string):
  Promise<Assignment[] | { draft: ReturnType<typeof readyDraft> }> {
  // ponytail: ask once more for a well-formed plan before handing the work to the assistant.
  for (let i = 0; i < 2; i++) {
    const raw = await ask()
    try {
      const response = JSON.parse(raw)
      if (response && !Array.isArray(response) && Object.keys(response).length === 1 &&
        typeof response.draft === 'string') {
        const draft = readyDraft(response.draft)
        if (draft.body) return { draft }
      }
      return assignments(response, ids, assistant)
    } catch {
      /* Ask again only for an invalid response. */
    }
  }
  return [{ to: assistant, instruction: text }]
}

const keywords: Record<string, RegExp> = {
  secretary: /寫信|信件|郵件|語音筆記|email|letter|voice notes/i,
  aftersales: /退貨|換貨|送修|客訴|延遲到貨|refund|return|repair|complaint/i,
  shipping: /庫存|包貨|交寄|inventory|packing|dispatch/i,
  quality: /品管|quality review/i,
  purchasing: /採購|供應商|supplier|purchasing/i,
  director: /商機|業務計畫|pipeline|sales plan/i,
  security: /資安|備份|可疑訊息|security|backup|phishing/i,
  tax: /發票|報稅|invoice|tax records/i,
  layout: /排版|價目表|layout|price list/i,
  marketing: /行銷|促銷|文案|活動|promotion|campaign|marketing/i,
  books: /帳|收支|費用|bookkeeping|expense/i,
  admin: /會議|待辦|meeting|to-do/i,
  orders: /訂單|出貨|order|shipping/i,
  shopee: /蝦皮|shopee/i,
  wechat: /微信|wechat/i,
  facebook: /臉書|facebook/i,
  instagram: /instagram|\big\b/i,
  x: /\bx\b/i,
  it: /\bIT\b|電腦|網路連線/,
  planner: /行程|待辦|schedule|planner/i,
  writer: /寫信|信件|郵件|email|letter/i,
  study: /讀書|學習|複習|study|review/i,
  travel: /旅遊|旅行|景點|trip|travel/i,
  money: /記帳|收支|花費|expense|budget/i,
  career: /履歷|求職|面試|résumé|resume|interview/i,
}
export function demoPlan(team: Member[], text: string) {
  const peers = team.filter((m) => !m.isAssistant)
  const words = text.toLowerCase().split(/[^a-z]+/)
  const matches = peers.filter(m => {
    const job = findRole(m.roleId)
    return (job && text.includes(job.name['zh-TW'])) ||
      (keywords[m.roleId]?.test(text) ?? words.includes(m.roleId))
  })
  // ponytail: keep the introductory demo to two example drafts unless specific roles were requested.
  const selected = matches.length ? matches : peers.length ? peers.slice(0, 2) : team
  return JSON.stringify(selected.map((m) => ({ to: m.id, instruction: text })))
}
type WorkingMember = Member & { engine: Engine }
type Ask = (member: WorkingMember, prompt: string, demo: () => string) => Promise<string>

export function failure(member: WorkingMember, error: unknown): Failure {
  return { engine: member.engine, kind: error instanceof EngineError ? error.kind : 'engineProvider' }
}

function context(office: OfficeView, member: Member) {
  const profile = office.profile!
  const lang = profile.language
  const job = role(member.roleId, office.cloud?.packs)
  return [
    memberContext(office, member),
    lang === 'zh-TW' ? '必須遵守的工作限制：' : 'Required limits for this role:',
    ...job.wontDo.map(limit => '- ' + limit[lang]),
    'Only return text. Do not use tools, post or send anything. Avoid em dashes and do not open with the owner’s name followed by a comma.',
    JSON.stringify({ owner: profile.ownerName, business: profile.businessName, kind: profile.businessKind }),
  ].join('\n')
}

export function revisionPrompt(office: OfficeView, member: Member, task: Task | undefined, body: string,
  guidance: { instruction: string } | { answers: { q: string; a: string }[] }) {
  const lang = office.profile!.language
  return [
    context(office, member),
    quotedData({ task: task?.text ?? null, attachment: task?.screenshotText, draft: body, ...guidance },
      translate(lang, 'revisionRule')),
    outputContract(lang),
  ].join('\n')
}

export async function perform(office: OfficeView, task: Task, ask: Ask, save: () => void,
  addDraft: (draft: Draft) => void = draft => { office.drafts.unshift(draft) }, retryIndex?: number) {
  const p = office.profile!
  const lang = p.language
  // ponytail: one example card on the first task, regardless of team size.
  let demoQuestionShown = retryIndex !== undefined || office.tasks.at(-1)?.id !== task.id
  const packs = office.cloud?.packs
  const team = office.members.filter(m => findRole(m.roleId, packs))
    .map(m => ({ ...m, engine: m.engine ?? p.defaultEngine }))
  const boss = team.find((m) => m.isAssistant)!
  const t = (key: Key, vars = {}) => translate(lang, key, vars)
  const request = { ownerRequest: task.text, [t('screenshotContents')]: task.screenshotText }
  const plan = retryIndex === undefined ? await getPlan(
    () =>
      ask(
        boss,
        [
          context(office, boss),
          JSON.stringify(team.map((m) => ({ id: m.id, role: role(m.roleId, packs).summary[lang] }))),
          quotedData(request),
          // ponytail: the planner stays within three steps unless the owner explicitly lists more.
          t('planRule'),
          outputContract(lang),
        ].join('\n'),
        () => demoPlan(team, task.text),
      ),
    team.map((m) => m.id),
    boss.id,
    task.text,
  ).catch((error) => {
    task.failure = failure(boss, error)
  }) : undefined
  if (retryIndex === undefined && !plan) {
    task.status = 'problem'
    return save()
  }
  const direct = plan && !Array.isArray(plan) ? plan.draft : undefined
  if (plan) {
    const assignments = Array.isArray(plan) ? plan : [{ to: boss.id, instruction: task.text }]
    task.steps = assignments.map((a) => ({ memberId: a.to, instruction: a.instruction, status: 'idle', result: '' }))
  }
  const steps = retryIndex === undefined ? task.steps : [task.steps[retryIndex]]
  for (const step of steps) {
    const member = team.find((m) => m.id === step.memberId) ?? boss
    step.memberId = member.id
    const job = role(member.roleId, packs)
    step.status = 'working'
    delete step.failure
    save()
    try {
      const prompt = [
        context(office, member),
        quotedData({ ...request, assignment: step.instruction }),
        t('assignmentRule'),
        outputContract(lang),
      ].join('\n')
      const draft = direct ?? readyDraft(await ask(member, prompt, () => {
        const key = job.channel && job.department === 'support' ? 'sampleSocial' : (('sample_' + (roles.includes(job) ? job.id : 'assistant')) as Key)
        const sample = t(key, { business: p.businessName, subject: step.instruction, channel: job.channel ?? '' })
        if (demoQuestionShown) return sample
        demoQuestionShown = true
        return sample + '\n\n' + t('demoQuestions')
      }))
      if (!draft.body) throw new EngineError('engineEmpty')
      step.result = draft.body
      step.status = 'done'
      addDraft({
        id: crypto.randomUUID(),
        taskId: task.id,
        memberId: member.id,
        title: job.name[lang],
        ...draft,
        status: 'new',
        channel: job.channel,
      })
    } catch (error) {
      step.failure = failure(member, error)
      step.status = 'problem'
    }
    save()
  }
  const failed = task.steps.some((s) => s.status !== 'done')
  if (direct && !failed) {
    task.summary = t('sampleSummary', { total: 1 })
  } else if (!failed) {
    try {
      task.summary = parseDraft(await ask(
        boss,
        context(office, boss) + '\n' + quotedData({ results: task.steps, ...request }) +
          '\nSummarize in one sentence: use ' + lang + '.',
        () => t('sampleSummary', { total: task.steps.length }),
      )).body
    } catch (error) {
      task.failure = failure(boss, error)
    }
  }
  task.status = failed || !task.summary ? 'problem' : 'done'
  save()
}
