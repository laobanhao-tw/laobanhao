import { cleanText, learnedText, validateMemory, memberContext, organizeInstruction, parseBusiness, quotedData, validateBusiness } from './business'
import { screenshotTextLimit } from '../shared/screenshots'
import { claudeModels, hasModelChoice, validModelName, engines, furnishings, kinds, legacyShirts, migrateBusinessKind, remainingSeats, seatLimit, shirts, type API, type Engine, type Member, type Hire, type Office, type OfficeView, type Task } from '../shared/model'
import { customInstructions, findRole, role } from '../shared/roles'
import { canPlace, firstFree, floorSize } from './grid'
import { EngineError, retryBuiltin } from './engine'
import { failure, perform, revisionPrompt } from './tasks'
import { readyDraft, validQuestions, versionLimit } from './draftLoop'
import { memoryLimit, noteLimit } from '../shared/business'
import { translate } from '../shared/i18n'
import { freshSeed } from '../shared/wardrobe'
import type { connect } from './cloud'
import type { packCache } from './packs'

export interface Host {
  load(): string | null
  save(json: string): void
  now(): Date
  run(member: Member & { engine: Engine }, prompt: string, demo: () => string, builtin?: () => Promise<string>): Promise<string>
  copy(text: string): void | Promise<void>
  open: API['openHelp']
  detect: API['detect']
  saveKey?: API['saveKey']
  engines?: readonly Engine[]
  cloud?: Pick<ReturnType<typeof connect>, 'seats' | 'hasAccount' | 'account' | 'redeem' | 'pack' | 'work'> & Partial<Pick<ReturnType<typeof connect>, 'see' | 'latest'>>
  store?: ReturnType<typeof packCache>
  online?(): boolean
  pricing?: string
  extra?(): Pick<OfficeView, 'line' | 'currentVersion' | 'update'>
}

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw Error('Invalid input')
}
function clean(s: string) {
  requireValid(typeof s === 'string' && s.trim())
  return s.trim()
}

export function createOffice(host: Host) {
  const { cloud, store } = host
  const listeners = new Set<(data: OfficeView) => void>()
  let syncFailed = false
  let office: Office = { profile: null, members: [], furniture: [], tasks: [], drafts: [] }
  function view(): OfficeView {
    return { ...officeView(), canSee: !!cloud?.hasAccount() && cloud.latest?.reading === true && !!cloud.see, pricing: host.pricing, ...host.extra?.() }
  }
  function officeView(): OfficeView {
    if (!store) {
      // Keep the saved choices intact if this copy of the app has cloud features off.
      const profile = office.profile
      if (!profile || (profile.defaultEngine !== 'builtin' && !office.members.some(m => m.engine === 'builtin'))) return office
      return {
        ...office,
        profile: profile.defaultEngine === 'builtin' ? { ...profile, defaultEngine: 'demo' } : profile,
        members: office.members.map(m => m.engine === 'builtin' ? { ...m, engine: 'demo' } : m),
      }
    }
    return { ...office, cloud: { account: cloud?.latest, packs: store.packs, packError: store.failed || syncFailed,
      seats: cloud?.seats } }
  }
  function notify() {
    for (const listener of listeners) listener(structuredClone(view()))
  }
  function save() {
    host.save(JSON.stringify(office))
    notify()
  }
  function enabled(id: Engine) {
    return (host.engines ?? engines).includes(id) && (id !== 'builtin' || !!cloud)
  }
  function validate(h: Hire, profile: Pick<NonNullable<Office['profile']>, 'language' | 'defaultEngine'>, saved = false): Hire {
    requireValid(
      (h.engine === undefined || (saved && !host.engines ? engines.includes(h.engine) : enabled(h.engine))) &&
        shirts.includes(h.look.shirt) && Number.isSafeInteger(h.look.seed),
    )
    const engine = h.engine ?? profile.defaultEngine
    requireValid(h.model === undefined || (hasModelChoice(engine) && validModelName(h.model) &&
      (engine !== 'claude' || claudeModels.some(model => h.model === model))))
    // A saved teammate can outlive a damaged or temporarily unavailable pack.
    const job = saved && h.roleId.includes('-') ? findRole(h.roleId, store?.packs) : role(h.roleId, store?.packs)
    const range = h.screenshotInstructions
    const instructions = customInstructions(h.instructions, saved || range ? undefined : job?.instructions[profile.language])
    requireValid(range === undefined || (Array.isArray(range) && range.length === 2 &&
      Number.isSafeInteger(range[0]) && Number.isSafeInteger(range[1]) && range[0] >= 0 &&
      range[1] > range[0] && instructions !== undefined && range[1] <= instructions.length))
    const memory = h.memory === undefined ? [] : validateMemory(h.memory)
    return {
      name: clean(h.name),
      roleId: job?.id ?? clean(h.roleId),
      look: { shirt: h.look.shirt, seed: h.look.seed },
      ...(h.engine !== undefined && { engine: h.engine }),
      ...(h.model !== undefined && { model: h.model }),
      ...(memory.length && { memory }),
      ...(instructions !== undefined && { instructions, ...(range && { screenshotInstructions: [range[0], range[1]] as [number, number] }) }),
    }
  }
  async function syncAccount(code?: string) {
    requireValid(cloud && store)
    try {
      const account = code === undefined ? await cloud.account() : await cloud.redeem(code)
      await store.sync(account.packs, cloud.pack)
      syncFailed = false
      notify()
      return account
    } catch (error) {
      return error instanceof EngineError ? error.kind : 'engineProvider' as const
    }
  }
  // Opening Settings during startup shares the same check and download.
  let checking: ReturnType<typeof syncAccount> | undefined
  function refresh() {
    return checking ??= syncAccount().finally(() => { checking = undefined })
  }
  function corners(members: Office['members']) {
    const { cols, rows } = floorSize(members.length)
    return [0, 1, 2, 3].flatMap((i): Office['furniture'] => {
      const desk = { x: i % 2 ? cols - 1 : 0, y: i < 2 ? 0 : rows - 1 }
      return canPlace(desk, members, 'furniture') ? [{ id: crypto.randomUUID(), kind: i === 0 || i === 3 ? 'plant' : 'bookshelf', desk }] : []
    })
  }
  function hire(h: Hire) {
    requireValid(h.roleId === 'assistant' || remainingSeats(office.members, cloud?.seats) > 0)
    const desk = firstFree([...office.members, ...office.furniture], 'member')
    office.members.push({ ...h, desk, id: crypto.randomUUID(), isAssistant: h.roleId === 'assistant' })
  }
  const json = host.load()
  if (json !== null) {
    const data = JSON.parse(json) as Office
    requireValid(data.profile && data.members.some((m) => m.isAssistant) && Array.isArray(data.drafts))
    data.profile.business = validateBusiness(data.profile.business)
    requireValid(data.profile.businessNudgeDismissed === undefined || typeof data.profile.businessNudgeDismissed === 'boolean')
    data.profile.businessKind = migrateBusinessKind(data.profile.businessKind)
    if (host.engines) {
      requireValid(enabled(data.profile.defaultEngine) && ['zh-TW', 'en'].includes(data.profile.language) &&
        kinds.includes(data.profile.businessKind) && clean(data.profile.ownerName) && clean(data.profile.businessName))
      requireValid(data.members.filter(m => m.isAssistant).length === 1 &&
        data.members.every(m => clean(m.id) && m.isAssistant === (m.roleId === 'assistant') &&
          Number.isSafeInteger(m.desk.x) && Number.isSafeInteger(m.desk.y) && m.desk.x >= 0 && m.desk.y >= 0))
      requireValid(data.drafts.every(d => data.members.some(m => m.id === d.memberId) &&
        clean(d.body) && clean(d.title) && ['approved', 'new', 'dismissed'].includes(d.status)))
      requireValid(Array.isArray(data.tasks) && data.tasks.every(t => clean(t.text) &&
        typeof t.summary === 'string' && Array.isArray(t.steps) &&
        t.steps.every(s => typeof s.result === 'string' && typeof s.instruction === 'string')))
    }
    for (const member of data.members) {
      const old = legacyShirts.indexOf(member.look.shirt)
      if (old >= 0) member.look.shirt = shirts[old]
      member.memory = validate(member, data.profile, true).memory
    }
    for (const draft of data.drafts) {
      if (draft.revising) {
        delete draft.revising
        const member = data.members.find(member => member.id === draft.memberId)
        draft.revisionFailure = { engine: member?.engine ?? data.profile.defaultEngine, kind: 'engineProvider' }
      }
      requireValid(draft.questions === undefined || validQuestions(draft.questions))
      if (draft.versions !== undefined)
        requireValid(Array.isArray(draft.versions) && draft.versions.length <= versionLimit &&
          draft.versions.every(body => typeof body === 'string' && body.trim()))
    }
    if (data.furniture === undefined) data.furniture = corners(data.members)
    requireValid(Array.isArray(data.furniture))
    const ids = new Set(data.members.map((m) => m.id))
    const tiles = data.members.map((m) => m.desk)
    for (const item of data.furniture) {
      requireValid(furnishings.includes(item.kind) && clean(item.id) && !ids.has(item.id))
      const { x, y } = item.desk
      requireValid(Number.isSafeInteger(x) && Number.isSafeInteger(y) && x >= 0 && y >= 0 &&
        !tiles.some((tile) => tile.x === x && tile.y === y))
      ids.add(item.id)
      tiles.push(item.desk)
    }
    for (const task of data.tasks) {
      if (task.screenshotText !== undefined) task.screenshotText = attachment(task.screenshotText)
      if (task.status === 'working') task.status = 'problem'
      for (const step of task.steps) if (step.status === 'working' || (task.status === 'problem' && step.status === 'idle'))
        step.status = 'problem'
    }
    office = data
    host.save(JSON.stringify(office))
  }

  function attachment(value: unknown) {
    if (value === undefined) return
    requireValid(typeof value === 'string' && value.length <= screenshotTextLimit &&
      !/data:(?:image\/[^;,\s]+|application\/pdf);base64,/i.test(value))
    return cleanText(value) || undefined
  }
  function lineOffice(): OfficeView {
    const data = officeView()
    if (!data.profile || (!data.profile.business && !data.members.some(m => m.screenshotInstructions || m.memory?.length))) return data
    return { ...data, members: data.members.map(member => findRole(member.roleId, data.cloud?.packs)
      ? { ...member, instructions: memberContext(data, member) }
      : member) }
  }
  function ask(member: Member & { engine: Engine }, prompt: string, demo: () => string, usePoints?: boolean) {
    requireValid(/^[0-9a-f-]{36}$/.test(member.id))
    return host.run(member, prompt, demo, cloud && (() => retryBuiltin(() => cloud.work(prompt, usePoints))))
  }
  function runTask(task: Task, retryIndex?: number) {
    const usePoints = office.profile!.usePoints
    void perform(
      view(), task, (member, prompt, demo) => ask(member, prompt, demo, usePoints), save,
      draft => office.drafts.unshift(draft), retryIndex,
    ).catch(() => {
      task.status = 'problem'
      for (const step of task.steps) if (step.status === 'working' || step.status === 'idle') step.status = 'problem'
      try {
        save()
      } catch {
        notify()
      }
    })
  }
  const actions: Omit<API, 'line' | 'checkUpdate' | 'installUpdate'> = {
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async read() {
      return structuredClone(view())
    },
    account: () => refresh(),
    async redeem(code) {
      await checking
      return syncAccount(clean(code))
    },
    hireTeam: persist((id) => {
      const pack = store?.packs.find(p => p.id === id)
      requireValid(office.profile && pack?.businessKind && pack.suggested?.length)
      for (const roleId of pack.suggested) {
        if (office.members.some(m => m.roleId === roleId)) continue
        const job = role(roleId, store?.packs)
        hire({ roleId, name: job.name[office.profile.language],
          look: { shirt: shirts[office.members.length % shirts.length], seed: freshSeed(office.members.map(m => m.look.seed)) } })
      }
    }),
    detect: host.detect,
    openHelp: host.open,
    async saveKey(value) {
      requireValid(host.saveKey)
      await host.saveKey(clean(value))
    },
    setup: persist((p, team) => {
      requireValid(
        !office.profile &&
          kinds.includes(p.businessKind) &&
          enabled(p.defaultEngine) &&
          ['en', 'zh-TW'].includes(p.language) &&
          Array.isArray(team) && team.length <= seatLimit(cloud?.seats) + 1,
      )
      const business = validateBusiness(p.business)
      const hires = team.map(h => validate(h, p))
      requireValid(hires[0]?.roleId === 'assistant' && !hires.slice(1).some((h) => h.roleId === 'assistant'))
      office.profile = {
        ownerName: clean(p.ownerName),
        businessName: clean(p.businessName),
        language: p.language,
        businessKind: p.businessKind,
        defaultEngine: p.defaultEngine,
        ...(business && { business }),
        ...(cloud && { usePoints: false }),
      }
      hires.forEach(hire)
      // Space out the starting team while keeping later hires in first-free order.
      if (hires.length <= 6) {
        const seats = [
          [2, 3],
          [1, 1],
          [3, 1],
          [4, 3],
          [1, 3],
          [4, 1],
        ]
        office.members.forEach((m, i) => {
          m.desk = { x: seats[i][0], y: seats[i][1] }
        })
      } else {
        const front = { x: 2, y: floorSize(hires.length).rows - 1 }
        const assistant = office.members[0]
        if (canPlace(front, office.members, assistant)) assistant.desk = front
      }
      office.furniture = corners(office.members)
    }),
    settings: persist((language, engine, usePoints) => {
      requireValid(office.profile && ['en', 'zh-TW'].includes(language) && enabled(engine))
      requireValid(usePoints === undefined || (cloud && typeof usePoints === 'boolean'))
      if (office.profile.defaultEngine !== engine)
        for (const member of office.members) if (member.engine === undefined) delete member.model
      office.profile = { ...office.profile, language, defaultEngine: engine, ...(usePoints !== undefined && { usePoints }) }
    }),
    member: persist((data, id) => {
      requireValid(office.profile)
      const h = validate(data, office.profile)
      const i = office.members.findIndex((m) => m.id === id)
      requireValid(
        (id === undefined || i !== -1) &&
          (h.roleId === 'assistant') === !!office.members[i]?.isAssistant,
      )
      if (id === undefined) hire(h)
      else {
        const { desk, isAssistant } = office.members[i]
        office.members[i] = { ...h, id, desk, isAssistant }
      }
    }),
    addFurniture: persist((kind) => {
      requireValid(office.profile && furnishings.includes(kind))
      office.furniture.push({ id: crypto.randomUUID(), kind, desk: firstFree([...office.members, ...office.furniture], 'furniture') })
    }),
    removeFurniture: persist((id) => {
      const index = office.furniture.findIndex((item) => item.id === id)
      requireValid(index >= 0)
      office.furniture.splice(index, 1)
    }),
    move: persist((id, tile) => {
      const items = [...office.members, ...office.furniture]
      const item = items.find((item) => item.id === id)
      requireValid(item && canPlace(tile, items, item))
      item.desk = { x: tile.x, y: tile.y }
    }),
    async copyDraft(id, body) {
      const inbox = host.extra?.().line
      requireValid((office.drafts.some(d => d.id === id && !d.revising) || inbox?.items.some(i => i.id === id) ||
        inbox?.sent.some(i => i.id === id)) && typeof body === 'string' && body.trim())
      await host.copy(body)
    },
    draft: persist((id, body, status) => {
      const d = office.drafts.find((d) => d.id === id)
      requireValid(d && !d.revising && ['new', 'approved', 'dismissed'].includes(status))
      const next = clean(body)
      if (next !== d.body) {
        d.versions = [...(d.versions ?? []).filter(version => version !== next), d.body].slice(-versionLimit)
        d.body = next
      }
      d.status = status
      if (status !== 'new') delete d.questions
    }),
    skipQuestions: persist(id => {
      const draft = office.drafts.find(d => d.id === id)
      requireValid(draft && !draft.revising)
      delete draft.questions
    }),
    remember: persist((id, value) => {
      const member = office.members.find(m => m.id === id)
      requireValid(member)
      const rule = learnedText(value)
      member.memory = [rule, ...(member.memory ?? []).filter(old => old !== rule)].slice(0, memoryLimit)
    }),
    async reviseDraft(id, value, revision) {
      const data = officeView()
      const profile = data.profile
      const draft = office.drafts.find(d => d.id === id)
      const teammate = data.members.find(m => m.id === draft?.memberId)
      requireValid(profile && draft && !draft.revising && teammate && findRole(teammate.roleId, data.cloud?.packs) &&
        revision && typeof revision === 'object' && (('answers' in revision) !== ('instruction' in revision)))
      const body = clean(value)
      const member = { ...teammate, engine: teammate.engine ?? profile.defaultEngine }
      const questions = draft.questions ?? []
      let guidance
      if ('answers' in revision) {
        requireValid(Array.isArray(revision.answers) && revision.answers.length === questions.length)
        const answers = questions.flatMap(({ q }, i) => {
          const a = learnedText(revision.answers[i], true)
          return a ? [{ q, a }] : []
        })
        requireValid(answers.length)
        guidance = { answers }
      } else {
        guidance = { instruction: learnedText(revision.instruction) }
      }
      await persist(() => {
        draft.revising = true
        delete draft.revisionFailure
        if (guidance.answers) {
          const at = host.now().toISOString()
          profile.business = { ...profile.business,
            notes: [...guidance.answers.map(answer => ({ ...answer, at })), ...(profile.business?.notes ?? [])].slice(0, noteLimit) }
          delete draft.questions
        }
      })()
      const current = () => office.drafts.find(d => d.id === id)!
      try {
        const task = office.tasks.find(task => task.id === draft.taskId)
        const prompt = revisionPrompt(data, member, task, body, guidance)
        const next = readyDraft(await ask(member, prompt, () => translate(profile.language, 'demoRevision'), profile.usePoints))
        if (!next.body) throw new EngineError('engineEmpty')
        await persist(() => {
          const draft = current()
          const previous = draft.versions ?? []
          draft.versions = [...previous, draft.body, ...(body !== draft.body && !previous.includes(body) ? [body] : [])]
            .slice(-versionLimit)
          draft.body = next.body
          draft.questions = next.questions
          draft.status = 'new'
          delete draft.revising
        })()
        return true
      } catch (error) {
        try {
          await persist(() => {
            const draft = current()
            draft.revisionFailure = failure(member, error)
            delete draft.revising
          })()
        } catch (writeError) {
          delete current().revising
          notify()
          throw writeError
        }
        return false
      }
    },
    saveBusiness: persist((value, originalNotes) => {
      requireValid(office.profile)
      let business = validateBusiness(value)
      const current = office.profile.business?.notes
      if (originalNotes !== undefined) {
        requireValid(Array.isArray(originalNotes))
        if (JSON.stringify(value.notes ?? []) !== JSON.stringify(originalNotes))
          requireValid(JSON.stringify(current ?? []) === JSON.stringify(originalNotes))
        else if (current) (business ??= {}).notes = current
        else if (business) delete business.notes
      } else if (current && !Object.hasOwn(value, 'notes')) (business ??= {}).notes = current
      if (business) office.profile.business = business
      else delete office.profile.business
    }),
    dismissBusinessNudge: persist(() => {
      requireValid(office.profile)
      office.profile.businessNudgeDismissed = true
    }),
    async organizeBusiness(value) {
      const data = officeView()
      const profile = data.profile
      // ponytail: keep pasted source material within the built-in engine's request limit.
      requireValid(profile && typeof value === 'string' && value.length <= 6000)
      const boss = data.members.find(m => m.isAssistant)!
      const prompt = organizeInstruction + '\n' + quotedData({ material: cleanText(value) })
      return parseBusiness(await ask({ ...boss, engine: profile.defaultEngine, model: undefined }, prompt, () =>
        '賣什麼、客人是誰：手作茶具，平常在家泡茶的客人\n營業或回覆時間：週二到週日 11:00 到 19:00', profile.usePoints))
    },
    async see(input) {
      if (!cloud?.hasAccount() || !cloud.latest?.reading) return { error: 'paidOnly' }
      if (!office.profile || !cloud.see || host.online?.() === false)
        return { error: 'screenshotUnavailable' }
      try {
        const text = cleanText(await cloud.see(input, office.profile.language))
        return text ? { text } : { error: 'engineEmpty' }
      } catch (error) {
        return { error: error instanceof EngineError ? error.kind : 'engineProvider' }
      } finally {
        await checking
        // The work reply can still update access and points if the follow-up request fails.
        if (typeof await refresh() === 'string') notify()
      }
    },
    async submit(value, screenshotText) {
      requireValid(office.profile && !office.tasks.some((task) => task.status === 'working'))
      const transcript = attachment(screenshotText)
      const task: Task = {
        id: crypto.randomUUID(),
        text: clean(value),
        ...(transcript && { screenshotText: transcript }),
        createdAt: host.now().toISOString(),
        status: 'working',
        steps: [],
        summary: '',
      }
      office.tasks.unshift(task)
      try {
        save()
      } catch (e) {
        office.tasks.shift()
        throw e
      }
      runTask(task)
    },
    async retryStep(taskId, index) {
      requireValid(office.profile && Number.isSafeInteger(index) && index >= 0 &&
        !office.tasks.some(task => task.status === 'working'))
      const task = office.tasks.find(task => task.id === taskId)
      requireValid(task?.status === 'problem' && task.steps[index]?.status === 'problem')
      task.status = 'working'
      try {
        save()
      } catch (error) {
        task.status = 'problem'
        throw error
      }
      runTask(task, index)
    },
  }

  // Keep mutations synchronous through persistence, so a failed write can roll back
  // without overwriting a later edit. Jobs persist their own intermediate steps.
  function persist<Args extends unknown[]>(change: (...args: Args) => void) {
    return async (...args: Args) => {
      const previous = structuredClone({ profile: office.profile, members: office.members, furniture: office.furniture, drafts: office.drafts })
      try {
        change(...args)
        save()
      } catch (error) {
        Object.assign(office, previous)
        throw error
      }
    }
  }
  function start() {
    if (cloud?.hasAccount()) void refresh().then(result => {
      if (typeof result === 'string') {
        syncFailed = true
        notify()
      }
    })
  }
  const receipt = persist((memberId: string, title: string, body: string) => {
    office.drafts.unshift({ id: crypto.randomUUID(), taskId: '', memberId, title, body, status: 'new' })
  })
  return { actions, officeView, lineOffice, notify, start, receipt }
}
