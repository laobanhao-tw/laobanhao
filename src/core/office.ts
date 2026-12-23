import { taipeiDate } from '../shared/finance'
import { dayMs, documentLimit, occurrence, openTodoLimit, recordReply, scheduleLimit, type ReplyUsage, type Schedule } from '../shared/shop'
import { documentInput, scheduleInput, settleSchedule, todoInput, validateShop } from './shop'
import { cleanText, learnedText, validateMemory, organizeInstruction, parseBusiness, quotedData, validateBusiness } from './business'
import { screenshotTextLimit } from '../shared/screenshots'
import { claudeModels, hasModelChoice, validModelName, engines, furnishings, kinds, legacyShirts, migrateBusinessKind, remainingSeats, seatLimit, shirts, type API, type Engine, type Member, type Hire, type Office, type OfficeView, type Task } from '../shared/model'
import { customInstructions, customRoleId, memberRole, role, validateCustomPosition } from '../shared/roles'
import { canPlace, firstFree, floorSize } from './grid'
import { EngineError, retryBuiltin } from './engine'
import { failure, perform, revisionPrompt } from './tasks'
import { readyDraft, validQuestions, versionLimit } from './draftLoop'
import { memoryLimit, noteLimit } from '../shared/business'
import { translate } from '../shared/i18n'
import { freshSeed } from '../shared/wardrobe'
import { badgeCount, completionNotice, firstDay, heldDuties } from '../shared/officeFlow'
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
  extra?(): Pick<OfficeView, 'line' | 'currentVersion' | 'update' | 'liveDuties' | 'paymentsWaiting'>
  shopDesktop?: boolean
  loadUsage?(): ReplyUsage
  saveUsage?(usage: ReplyUsage): void
  desktop?: { focused(): boolean; notify(body: string): void; badge(count: number): void }
}

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw Error('Invalid input')
}
function clean(s: string) {
  requireValid(typeof s === 'string' && s.trim())
  return s.trim()
}

// ponytail: keep the latest 200 conversation turns and at most five waiting jobs.
const turnLimit = 200
const queueLimit = 5

// ponytail: cap imported/saved coordinates so a corrupted file cannot expand the floor without bound.
function validDesk(desk: { x: number; y: number }) {
  return [desk.x, desk.y].every(n => Number.isSafeInteger(n) && n >= 0 && n < 256)
}
function validFailure(value?: Task['failure']) {
  return value === undefined || (value && engines.includes(value.engine) && [
    'engineMissing', 'engineSignIn', 'engineProvider', 'engineTimeout', 'engineEmpty', 'engineKey', 'unchanged',
    'paidOnly', 'allowanceAccount', 'allowanceGlobal', 'cloudBusy', 'cloudNetwork', 'tooLong', 'badCode', 'redeemSlow', 'accountSlow',
  ].includes(value.kind))
}

export function createOffice(host: Host) {
  const { cloud, store } = host
  const listeners = new Set<(data: OfficeView) => void>()
  let syncFailed = false
  let usage = host.loadUsage?.() ?? []
  let office: Office = { profile: null, members: [], furniture: [], tasks: [], drafts: [] }
  function view(): OfficeView {
    return { ...officeView(), canSee: !!cloud?.hasAccount() && cloud.latest?.reading === true && !!cloud.see, pricing: host.pricing, shopDesktop: !!host.shopDesktop,
      shopNow: host.shopDesktop ? +host.now() : undefined, usage, ...host.extra?.() }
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
    const data = view()
    host.desktop?.badge(badgeCount(data))
    for (const listener of listeners) listener(structuredClone(data))
  }
  function save() {
    const day = firstDay(office)
    if (office.profile && day.basics && day.submitted && day.reviewed) {
      const progress = office.profile.firstDay ??= {}
      progress.completed = true
    }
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
    const position = h.customPosition === undefined ? undefined : validateCustomPosition(h.customPosition)
    requireValid(typeof h.roleId === 'string' && !!position === customRoleId.test(h.roleId))
    const job = memberRole({ roleId: h.roleId, customPosition: position }, store?.packs)
    requireValid(job || (saved && h.roleId.includes('-')))
    const range = h.screenshotInstructions
    const instructions = customInstructions(h.instructions, saved || range ? undefined : job?.instructions[profile.language])
    requireValid(range === undefined || (Array.isArray(range) && range.length === 2 &&
      Number.isSafeInteger(range[0]) && Number.isSafeInteger(range[1]) && range[0] >= 0 &&
      range[1] > range[0] && instructions !== undefined && range[1] <= instructions.length))
    const memory = h.memory === undefined ? [] : validateMemory(h.memory)
    return {
      name: clean(h.name),
      roleId: job?.id ?? clean(h.roleId),
      ...(position && { customPosition: position }),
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
  function loadOffice(data: Office): Office {
    requireValid(data && Array.isArray(data.members) && Array.isArray(data.tasks) && Array.isArray(data.drafts))
    if (data.profile === null) {
      requireValid(!data.members.length && !data.tasks.length && !data.drafts.length && !data.furniture.length &&
        !data.formerMembers?.length && data.shop === undefined)
      return { profile: null, members: [], furniture: [], tasks: [], drafts: [] }
    }
    requireValid(data.profile && data.members.some(m => m.isAssistant))
    data.profile.business = validateBusiness(data.profile.business)
    requireValid(data.profile.businessNudgeDismissed === undefined || typeof data.profile.businessNudgeDismissed === 'boolean')
    data.profile.businessKind = migrateBusinessKind(data.profile.businessKind)
    const flag = (value: unknown) => value === undefined || typeof value === 'boolean'
    const topic = (value?: number) => value === undefined || Number.isSafeInteger(value) && value >= 0
    requireValid(topic(data.topic) && flag(data.profile.notifyOnCompletion))
    const day = data.profile.firstDay
    requireValid(day === undefined || (day && typeof day === 'object' && !Array.isArray(day) &&
      flag(day.submitted) && flag(day.reviewed) && flag(day.dismissed) && flag(day.completed)))
    const former = data.formerMembers ?? []
    requireValid(Array.isArray(former) && former.every(m => !m.isAssistant && m.roleId !== 'assistant' && clean(m.id)))
    const people = [...data.members, ...former]
    requireValid(new Set(people.map(member => member.id)).size === people.length)
    const duties = data.dutyOwners
    requireValid(duties === undefined || (duties && typeof duties === 'object' && !Array.isArray(duties) &&
      Object.entries(duties).every(([duty, id]) => (duty === 'line' || duty === 'payments') && data.members.some(m => m.id === id))))
    requireValid(Array.isArray(data.tasks) && data.tasks.filter(t => t.status === 'queued').length <= queueLimit &&
      data.tasks.every(t => ['queued', 'working', 'done', 'problem'].includes(t.status) &&
        topic(t.topic) && (t.topic ?? 0) <= (data.topic ?? 0) && flag(t.notified) && flag(t.interrupted) &&
        (t.directTo === undefined || people.some(m => m.id === t.directTo)) &&
        (t.originalRecipient === undefined || former.some(m => m.id === t.originalRecipient))))

    {
      const available = host.engines ? enabled(data.profile.defaultEngine) : engines.includes(data.profile.defaultEngine)
      requireValid(available && flag(data.profile.usePoints) && ['zh-TW', 'en'].includes(data.profile.language) &&
        kinds.includes(data.profile.businessKind) && clean(data.profile.ownerName) && clean(data.profile.businessName))
      requireValid(data.members.filter(m => m.isAssistant).length === 1 &&
        data.members.every(m => clean(m.id) && m.isAssistant === (m.roleId === 'assistant') &&
          validDesk(m.desk)))
      requireValid(data.drafts.every(d => people.some(m => m.id === d.memberId) &&
        clean(d.body) && clean(d.title) && ['approved', 'new', 'dismissed'].includes(d.status)))
      requireValid(Array.isArray(data.tasks) && data.tasks.every(t => clean(t.text) &&
        clean(t.id) && typeof t.createdAt === 'string' && Number.isFinite(Date.parse(t.createdAt)) && typeof t.summary === 'string' && Array.isArray(t.steps) &&
        (t.scheduleId === undefined || clean(t.scheduleId)) && validFailure(t.failure) &&
        t.steps.every(s => typeof s.result === 'string' && typeof s.instruction === 'string' &&
          clean(s.memberId) && ['idle', 'working', 'done', 'problem'].includes(s.status) && validFailure(s.failure))))
      requireValid(new Set(data.tasks.map(task => task.id)).size === data.tasks.length &&
        new Set(data.drafts.map(draft => clean(draft.id))).size === data.drafts.length)
    }
    for (const member of people) {
      const old = legacyShirts.indexOf(member.look.shirt)
      if (old >= 0) member.look.shirt = shirts[old]
      const checked = validate(member, data.profile, true)
      member.memory = checked.memory
      member.customPosition = checked.customPosition
    }
    for (const draft of data.drafts) {
      requireValid(typeof draft.taskId === 'string' && flag(draft.revising) &&
        (draft.channel === undefined || typeof draft.channel === 'string') && validFailure(draft.revisionFailure) &&
        (draft.omittedDocuments === undefined || Array.isArray(draft.omittedDocuments) &&
          draft.omittedDocuments.length <= documentLimit && draft.omittedDocuments.every(title => typeof title === 'string' && title.trim())))
      if (draft.revising) {
        delete draft.revising
        const member = people.find(member => member.id === draft.memberId)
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
      requireValid(validDesk(item.desk) &&
        !tiles.some((tile) => tile.x === x && tile.y === y))
      ids.add(item.id)
      tiles.push(item.desk)
    }
    for (const task of data.tasks) {
      if (task.screenshotText !== undefined) task.screenshotText = attachment(task.screenshotText)
      delete task.phase
      if (task.status === 'working') {
        task.status = 'problem'
        task.interrupted = true
      }
      for (const step of task.steps) if (step.status === 'working' || (task.status === 'problem' && step.status === 'idle'))
        step.status = 'problem'
    }
    data.shop = validateShop(data.shop, data.members, data.tasks, former)
    for (const task of data.tasks) if (task.status === 'done' || task.status === 'problem')
      settleSchedule(data.shop, task, task.status === 'done')
    if (!data.profile.firstDay) {
      const day = firstDay(data)
      data.profile.firstDay = { submitted: day.submitted, reviewed: day.reviewed,
        completed: day.basics && day.submitted && day.reviewed }
    }
    data.tasks = data.tasks.slice(0, turnLimit)
    if (host.shopDesktop) (data.shop ??= {}).backupSince ??= +host.now()
    return data
  }
  const json = host.load()
  if (json !== null) {
    office = loadOffice(JSON.parse(json))
    host.save(JSON.stringify(office))
  }

  function attachment(value: unknown) {
    if (value === undefined) return
    requireValid(typeof value === 'string' && value.length <= screenshotTextLimit &&
      !/data:(?:image\/[^;,\s]+|application\/pdf);base64,/i.test(value))
    return cleanText(value) || undefined
  }
  function countReply(id: string) {
    const next = recordReply(usage, +host.now(), id)
    try {
      host.saveUsage?.(next)
      usage = next
    } catch {
      // A usage write must never turn a charged reply into a failed task.
      usage = next
    }
  }
  async function ask(member: Member & { engine: Engine }, prompt: string, demo: () => string, usePoints?: boolean) {
    requireValid(/^[0-9a-f-]{36}$/.test(member.id))
    const result = await host.run(member, prompt, demo, cloud && (() => retryBuiltin(() => cloud.work(prompt, usePoints))))
    if (member.engine !== 'demo' && result.trim()) countReply(member.id)
    return result
  }
  let running = false
  function advance() {
    if (running) return
    const next = office.tasks.filter(task => task.status === 'queued').at(-1)
    if (!next) return
    try {
      startTask(next)
    } catch {
      // Leave the job queued for the next submit or restart if the disk write failed.
      notify()
    }
  }
  function startTask(task: Task, retryIndex?: number | 'resume') {
    const previous = { ...task }
    running = true
    task.status = 'working'
    delete task.interrupted
    delete task.failure
    try {
      save()
    } catch (error) {
      Object.assign(task, previous)
      running = false
      throw error
    }
    const usePoints = office.profile!.usePoints
    void perform(
      view(), task, (member, prompt, demo) => ask(member, prompt, demo, usePoints), save,
      draft => office.drafts.unshift(draft), retryIndex,
    ).catch(() => {
      task.status = 'problem'
      delete task.phase
      for (const step of task.steps) if (step.status === 'working' || step.status === 'idle') step.status = 'problem'
      try {
        save()
      } catch {
        notify()
      }
    }).finally(() => {
      running = false
      try {
        if (task.scheduleId) {
          mutate(() => settleSchedule(office.shop, task, task.status === 'done'))
        }
        const desktop = host.desktop
        const body = desktop && completionNotice(view(), task, desktop.focused())
        if (body) {
          task.notified = true
          try { save() } catch (error) { delete task.notified; throw error }
          desktop.notify(body)
        }
      } catch {
        // The saved work and queue remain usable if the desktop notification fails.
      } finally {
        advance()
      }
    })
  }
  function enqueue(text: string, memberId?: string, screenshotText?: string, scheduleId?: string) {
    requireValid(office.tasks.filter(task => task.status === 'queued').length < queueLimit)
    const task: Task = {
      id: crypto.randomUUID(), text,
      ...(screenshotText && { screenshotText }), ...(memberId && { directTo: memberId }),
      ...(scheduleId && { scheduleId }),
      ...(office.topic && { topic: office.topic }),
      createdAt: host.now().toISOString(), status: 'queued', steps: [], summary: '',
    }
    office.tasks = [task, ...office.tasks].slice(0, turnLimit)
    const progress = office.profile!.firstDay ??= {}
    progress.submitted = true
    return task.id
  }

  function claim(job: Schedule, now: number, catchUp = false) {
    const date = taipeiDate(now)
    requireValid(!job.paused && !job.pendingTask && (!job.lastRun || job.lastRun < date) &&
      office.members.some(m => m.id === job.memberId))
    job.pendingTask = enqueue(job.text, job.memberId, undefined, job.id)
    job.lastRun = date
    if (catchUp) delete job.missed
  }

  // ponytail: one timer, checked at least hourly to catch changes to the wall clock and sleep.
  const heartbeat = 60 * 60_000
  let timer: ReturnType<typeof setTimeout> | undefined
  let started = false
  let startup = true
  function arm(delay?: number) {
    if (!started || !host.shopDesktop) return
    clearTimeout(timer)
    const now = +host.now()
    const midnight = Date.parse(taipeiDate(now) + 'T00:00:00+08:00') + dayMs
    const due = (office.shop?.schedules ?? []).filter(job => !job.paused)
      .map(job => occurrence(job, Math.max(job.since, office.shop?.checkedAt ?? 0), 1))
    timer = setTimeout(tick, delay ?? Math.max(0, Math.min(heartbeat, midnight - now, ...due.map(at => at - now))))
  }
  function tick() {
    const now = +host.now()
    let deferred = false
    try {
      if (office.profile && office.shop?.schedules?.length) mutate(() => {
        const shop = office.shop!
        const date = taipeiDate(now)
        let checked = now
        for (const job of shop.schedules!) {
          const due = occurrence(job, now, -1)
          if (job.paused || due <= Math.max(job.since, shop.checkedAt ?? 0) ||
            (job.lastRun && job.lastRun >= taipeiDate(due))) continue
          const canQueue = office.tasks.filter(task => task.status === 'queued').length < queueLimit
          if (startup || taipeiDate(due) !== date) job.missed = true
          else if (job.pendingTask || !canQueue) {
            deferred = true
            checked = Math.min(checked, due - 1)
          } else claim(job, now)
        }
        shop.checkedAt = Math.max(checked, shop.checkedAt ?? 0)
      })
      else notify()
      startup = false
      advance()
    } catch {
      // ponytail: retry a failed disk write in one minute without starting unsaved work.
      arm(60_000)
      return
    }
    // ponytail: retry a due job in one minute when the normal task queue is full.
    arm(deferred ? 60_000 : undefined)
  }
  function stop() {
    started = false
    clearTimeout(timer)
  }

  const actions: Omit<API, 'line' | 'checkUpdate' | 'installUpdate' | 'backup'> = {
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async read() {
      return structuredClone(view())
    },
    async shop(action) {
      requireValid(office.profile)
      mutate(() => {
        const shop = office.shop ??= {}
        const now = +host.now()
        switch (action.type) {
          case 'schedule': {
            requireValid(host.shopDesktop && (shop.schedules?.length ?? 0) < scheduleLimit)
            const input = scheduleInput(action.input, office.members)
            requireValid(memberRole(office.members.find(m => m.id === input.memberId)!, officeView().cloud?.packs))
            const schedules = shop.schedules ??= []
            schedules.push({ ...input, id: crypto.randomUUID(), since: now })
            break
          }
          case 'pauseSchedule':
          case 'deleteSchedule':
          case 'runMissed': {
            requireValid(host.shopDesktop)
            const job = shop.schedules?.find(job => job.id === action.id)
            requireValid(job)
            if (action.type === 'deleteSchedule') shop.schedules = shop.schedules!.filter(item => item !== job)
            else if (action.type === 'runMissed') {
              requireValid(job.missed)
              claim(job, now, true)
            } else if (action.type === 'pauseSchedule') {
              requireValid(typeof action.paused === 'boolean')
              job.paused = action.paused
              if (!job.paused) { job.failures = 0; job.since = now }
            }
            break
          }
          case 'skipMissed':
            requireValid(host.shopDesktop)
            for (const job of shop.schedules ?? []) delete job.missed
            break
          case 'todo': {
            const items = shop.todos ??= []
            const input = todoInput(action.input, office.members)
            const item = items.find(item => item.id === action.id)
            requireValid(action.id === undefined || item)
            if (item) {
              requireValid(!item.taskId || item.memberId === input.memberId)
              Object.assign(item, input)
            } else {
              requireValid(items.filter(item => !item.done).length < openTodoLimit)
              items.unshift({ ...input, id: crypto.randomUUID() })
            }
            break
          }
          case 'checkTodo':
          case 'assignTodo':
          case 'deleteTodo': {
            const item = shop.todos?.find(item => item.id === action.id)
            requireValid(item)
            if (action.type === 'deleteTodo') shop.todos = shop.todos!.filter(todo => todo !== item)
            else if (action.type === 'checkTodo') {
              requireValid(typeof action.done === 'boolean' && (action.done || !item.done ||
                shop.todos!.filter(todo => !todo.done).length < openTodoLimit))
              item.done = action.done
            } else {
              requireValid(!item.done && !item.taskId && item.memberId &&
                office.members.some(m => m.id === item.memberId && memberRole(m, officeView().cloud?.packs)))
              item.taskId = enqueue(item.text, item.memberId)
            }
            break
          }
          case 'document': {
            const documents = shop.documents ??= []
            const input = documentInput(action.input, [...office.members, ...(office.formerMembers ?? [])])
            const doc = documents.find(doc => doc.id === action.id)
            requireValid(action.id === undefined || doc)
            if (doc) {
              documents.splice(documents.indexOf(doc), 1)
              documents.unshift({ ...input, id: doc.id, editedAt: now })
            } else {
              requireValid(documents.length < documentLimit)
              documents.unshift({ ...input, id: crypto.randomUUID(), editedAt: now })
            }
            break
          }
          case 'deleteDocument':
            requireValid(shop.documents?.some(doc => doc.id === action.id))
            shop.documents = shop.documents!.filter(doc => doc.id !== action.id)
            break
          case 'today':
            requireValid(typeof action.open === 'boolean')
            shop.todayOpen = action.open
            break
          case 'dismissBackup':
            requireValid(host.shopDesktop)
            shop.backupDismissedAt = now
            break
          default: throw Error('Invalid shop action')
        }
      })
      arm()
      advance()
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
        firstDay: {},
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
      if (host.shopDesktop) office.shop = { backupSince: +host.now() }
    }),
    settings: persist((language, engine, usePoints, notifyOnCompletion) => {
      requireValid(office.profile && ['en', 'zh-TW'].includes(language) && enabled(engine))
      requireValid(usePoints === undefined || (cloud && typeof usePoints === 'boolean'))
      requireValid(notifyOnCompletion === undefined || typeof notifyOnCompletion === 'boolean')
      if (office.profile.defaultEngine !== engine)
        for (const member of office.members) if (member.engine === undefined) delete member.model
      office.profile = { ...office.profile, language, defaultEngine: engine, ...(usePoints !== undefined && { usePoints }),
        ...(notifyOnCompletion !== undefined && { notifyOnCompletion }) }
    }),
    member: persist((data, id) => {
      requireValid(office.profile)
      const h = validate(data, office.profile)
      const i = office.members.findIndex((m) => m.id === id)
      requireValid(
        (id === undefined || i !== -1) &&
          (h.roleId === 'assistant') === !!office.members[i]?.isAssistant,
      )
      requireValid(!h.customPosition || office.members.every(m => m.id === id || m.roleId !== h.roleId))
      if (id === undefined) hire(h)
      else {
        const { desk, isAssistant } = office.members[i]
        office.members[i] = { ...h, id, desk, isAssistant }
      }
    }),
    leaveMember: persist((id, replacement) => {
      const member = office.members.find(m => m.id === id)
      requireValid(member && !member.isAssistant)
      const duties = heldDuties(view(), id)
      requireValid((!duties.length && replacement === undefined) ||
        (replacement !== id && office.members.some(m => m.id === replacement)))
      const assistant = office.members.find(m => m.isAssistant)!
      for (const duty of ['line', 'payments'] as const) {
        if (duties.includes(duty) || office.dutyOwners?.[duty] === id)
          (office.dutyOwners ??= {})[duty] = replacement ?? assistant.id
      }
      if (office.shop) {
        for (const job of office.shop.schedules ?? []) if (job.memberId === id) job.memberId = assistant.id
        for (const item of office.shop.todos ?? []) if (item.memberId === id) item.memberId = undefined
      }
      office.formerMembers = [...(office.formerMembers ?? []), member]
      office.members = office.members.filter(m => m !== member)
      office.tasks = office.tasks.map(task => task.status === 'queued' && task.directTo === id
        ? { ...task, originalRecipient: id, directTo: assistant.id } : task)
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
      const draft = office.drafts.some(d => d.id === id && !d.revising) || inbox?.items.some(i => i.id === id)
      requireValid((draft || inbox?.sent.some(i => i.id === id)) && typeof body === 'string' && body.trim())
      await host.copy(body)
      if (draft && !office.profile?.firstDay?.reviewed) await persist(markReviewed)()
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
      if (status === 'approved') {
        markReviewed()
        const item = office.shop?.todos?.find(todo => todo.taskId === d.taskId)
        if (item) item.done = true
      }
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
      const teammate = [...data.members, ...(data.formerMembers ?? [])].find(m => m.id === draft?.memberId)
      requireValid(profile && draft && !draft.revising && teammate && memberRole(teammate, data.cloud?.packs) &&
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
        const request = async (retry: boolean) => {
          const { prompt, omitted } = revisionPrompt(data, member, task, body, guidance, retry)
          const next = readyDraft(await ask(member, prompt, () => translate(profile.language, 'demoRevision'), profile.usePoints))
          if (!next.body) throw new EngineError('engineEmpty')
          return { next, omitted }
        }
        const normalized = (text: string) => text.trim().replace(/\s+/g, ' ')
        let result = await request(false)
        if (normalized(result.next.body) === normalized(body)) {
          // ponytail: retry an unchanged draft once through the same engine and charging path.
          result = await request(true)
          if (normalized(result.next.body) === normalized(body)) throw new EngineError('unchanged')
        }
        const { next, omitted } = result
        await persist(() => {
          const draft = current()
          const previous = draft.versions ?? []
          draft.versions = [...previous, draft.body, ...(body !== draft.body && !previous.includes(body) ? [body] : [])]
            .slice(-versionLimit)
          draft.body = next.body
          draft.questions = next.questions
          draft.omittedDocuments = omitted
          draft.status = 'new'
          markReviewed()
          delete draft.revising
        })()
        return true
      } catch (error) {
        try {
          await persist(() => {
            const draft = current()
            draft.revisionFailure = failure(member, error)
            if (guidance.answers && draft.revisionFailure.kind === 'unchanged') draft.questions = questions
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
    dismissFirstDay: persist(() => {
      requireValid(office.profile)
      const progress = office.profile.firstDay ??= {}
      progress.dismissed = true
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
    async submit(value, screenshotText, memberId) {
      requireValid(office.profile && (memberId === undefined ||
        office.members.some(m => m.id === memberId && memberRole(m, officeView().cloud?.packs))))
      const text = clean(value)
      const transcript = attachment(screenshotText)
      if (office.tasks.filter(task => task.status === 'queued').length >= queueLimit) {
        advance()
        return 'queueFull'
      }
      mutate(() => enqueue(text, memberId, transcript))
      advance()
    },
    newTopic: persist(() => {
      requireValid(office.profile)
      const current = office.topic ?? 0
      if (!office.tasks.some(task => (task.topic ?? 0) === current)) return
      requireValid(Number.isSafeInteger(current + 1))
      office.topic = current + 1
    }),
    cancelTask: persist(id => {
      requireValid(office.tasks.some(task => task.id === id && task.status === 'queued'))
      office.tasks = office.tasks.filter(task => task.id !== id)
      const schedule = office.shop?.schedules?.find(job => job.pendingTask === id)
      if (schedule) delete schedule.pendingTask
      const todo = office.shop?.todos?.find(item => item.taskId === id)
      if (todo) delete todo.taskId
    }),
    async redoTask(id) {
      const task = office.tasks.find(task => task.id === id)
      requireValid(!running && task?.status === 'problem' && task.interrupted)
      startTask(task, task.steps.length ? 'resume' : undefined)
    },
    async retryStep(taskId, index) {
      requireValid(office.profile && Number.isSafeInteger(index) && index >= 0 && !running)
      const task = office.tasks.find(task => task.id === taskId)
      requireValid(task?.status === 'problem' && !task.interrupted && task.steps[index]?.status === 'problem')
      startTask(task, index)
    },
  }

  function markReviewed() {
    const profile = office.profile!
    const progress = profile.firstDay ??= {}
    progress.reviewed = true
  }

  // Keep mutations synchronous through persistence, so a failed write can roll back
  // without overwriting a later edit. Jobs persist their own intermediate steps.
  function mutate(change: () => void) {
    const previous = { ...office, ...structuredClone({
      profile: office.profile, members: office.members, furniture: office.furniture, drafts: office.drafts,
      dutyOwners: office.dutyOwners, shop: office.shop,
    }) }
    try {
      change()
      save()
    } catch (error) {
      office = previous
      throw error
    }
  }
  function persist<Args extends unknown[]>(change: (...args: Args) => void) {
    return async (...args: Args) => mutate(() => change(...args))
  }

  function start() {
    if (host.shopDesktop) {
      started = true
      tick()
    } else {
      notify()
      advance()
    }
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
  const snapshot = () => structuredClone(office)
  const busy = () => running || office.drafts.some(draft => draft.revising)
  const markBackup = persist(() => {
    if (office.profile) (office.shop ??= {}).backupAt = +host.now()
  })
  function restore(next: Office) {
    requireValid(!busy())
    const oldDuties = office.dutyOwners
    if (next.profile) {
      const shop = next.shop ??= {}
      shop.backupAt = +host.now()
      next.dutyOwners = Object.fromEntries(Object.entries(oldDuties ?? {}).filter(([, id]) =>
        next.members.some(member => member.id === id)))
    }
    mutate(() => { office = next })
    startup = true
    tick()
  }
  return { actions, officeView, lineOffice: officeView, notify, start, stop, receipt, countReply,
    loadOffice, snapshot, restore, markBackup, busy }
}
