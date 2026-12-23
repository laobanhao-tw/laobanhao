import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { canPlace, firstFree, floorSize, free, visitPath } from '../../src/core/grid'
import { features, freshSeed, Person } from '../../src/renderer/look/Person'
import { departments, isDepartment } from '../../src/shared/departments'
import { channelLabel } from '../../src/shared/i18n'
import { engines, freeSeats, furnishings, kindGroups, kinds, migrateBusinessKind, seatLimit, shirts, type Member, type Office, type Task } from '../../src/shared/model'
import { customInstructions, role, roles, suggested, validateRole } from '../../src/shared/roles'
import { EngineError } from '../../src/main/engines'
import { demoPlan, getPlan, parsePlan, perform } from '../../src/core/tasks'
import en from '../../resources/locales/en.json'
import zh from '../../resources/locales/zh-TW.json'

it('starts at 6 by 4 and grows without moving existing coordinates', () => {
  expect(floorSize(0)).toEqual({ cols: 6, rows: 4 })
  expect(floorSize(10)).toEqual(floorSize(0))
  for (let count = 1; count < 300; count++) {
    const { cols, rows } = floorSize(count)
    expect(cols * rows - count).toBeGreaterThanOrEqual(count + 4)
    expect(cols).toBeGreaterThanOrEqual(floorSize(count - 1).cols)
    expect(rows).toBeGreaterThanOrEqual(floorSize(count - 1).rows)
  }
})
it('uses the first empty desk and rejects occupied, fractional and outside tiles', () => {
  const desks = [
    { x: 0, y: 0 },
    { x: 2, y: 0 },
  ]
  const members = desks.map(desk => ({ desk }))
  expect(firstFree(members, 'member')).toEqual({ x: 1, y: 0 })
  for (const tile of [...desks, { x: 1.5, y: 0 }, { x: 6, y: 0 }, { x: 1, y: -1 }, { x: 3, y: 4 }])
    expect(canPlace(tile, members, 'member')).toBe(false)
  for (let i = 0; i < 60; i++) {
    const desk = firstFree(members, 'member')
    members.push({ desk })
    expect(canPlace(desk, members, members.at(-1)!)).toBe(true)
  }
})
it('keeps head room clear through 14 consecutive hires with corner furniture', () => {
  const furniture = [0, 5].flatMap(x => [0, 3].map(y => ({ kind: 'plant', desk: { x, y } })))
  const members: { desk: Member['desk'] }[] = []
  for (let i = 1; i <= 14; i++) {
    const desk = firstFree([...members, ...furniture], 'member')
    for (const other of members) {
      if (other.desk.x === desk.x) expect(Math.abs(other.desk.y - desk.y)).toBeGreaterThan(1)
    }
    for (const piece of furniture) {
      expect(piece.desk).not.toEqual(desk)
      expect(piece.desk).not.toEqual({ x: desk.x, y: desk.y - 1 })
    }
    members.push({ desk })
  }
})
it('scans beyond a floor where every empty tile conflicts with head room', () => {
  const members = [1, 3].flatMap(y => Array.from({ length: 6 }, (_, x) => ({ desk: { x, y } })))
  expect(floorSize(members.length + 1)).toEqual({ cols: 6, rows: 5 })
  expect(firstFree(members, 'member')).toEqual({ x: 0, y: 5 })
})
it('lets a teammate move one tile down and back up', () => {
  const member = { desk: { x: 1, y: 0 } }
  expect(canPlace({ x: 1, y: 1 }, [member], member)).toBe(true)
  member.desk.y++
  expect(canPlace({ x: 1, y: 0 }, [member], member)).toBe(true)
})
it('reserves the tile above a teammate and rejects seating below any item', () => {
  const member = { desk: { x: 1, y: 1 } }
  const plant = { kind: 'plant', desk: { x: 0, y: 0 } }
  const items = [plant, member]
  const above = { x: 1, y: 0 }
  expect(firstFree(items, 'member')).toEqual({ x: 2, y: 0 })
  expect(firstFree(items, 'furniture')).toEqual({ x: 2, y: 0 })
  expect(canPlace(above, items, plant)).toBe(false)
  expect(canPlace(above, items, 'member')).toBe(false)
  expect(canPlace({ x: 0, y: 1 }, items, member)).toBe(false)
  expect(canPlace({ x: 1, y: 2 }, items, 'member')).toBe(false)
  expect(canPlace({ x: 1, y: 2 }, items, plant)).toBe(true)
})
it('counts furniture for growth and keeps occupied edge tiles reachable after removal', () => {
  const tiles = Array.from({ length: 10 }, (_, i) => ({ x: i % 6, y: Math.floor(i / 6) }))
  const piece = firstFree(tiles.map(desk => ({ desk })), 'furniture')
  expect(floorSize(tiles.length + 1).rows).toBe(5)
  expect(free(piece, [...tiles, piece])).toBe(false)
  const edge = { x: 2, y: 4 }
  expect(floorSize(10, [...tiles.slice(1), edge]).rows).toBe(5)
  expect(free({ x: 3, y: 4 }, [...tiles.slice(1), edge])).toBe(true)
})
it('visits a free neighbor using only open, consecutive tiles and stays home if trapped', () => {
  const home = { x: 0, y: 0 }
  const goal = { x: 3, y: 0 }
  const blocked = [home, goal, { x: 1, y: 0 }]
  const path = visitPath(home, goal, blocked)
  expect(path).toHaveLength(4)
  let last = home
  for (const tile of path) {
    expect(free(tile, blocked)).toBe(true)
    expect(Math.abs(tile.x - last.x) + Math.abs(tile.y - last.y)).toBe(1)
    last = tile
  }
  expect(Math.abs(last.x - goal.x) + Math.abs(last.y - goal.y)).toBe(1)
  expect(visitPath(home, goal, [...blocked, { x: 0, y: 1 }])).toEqual([])
})
it('renders deterministic people with varied hair and accessories', () => {
  const look = { seed: 93, shirt: shirts[4] }
  const draw = () => renderToStaticMarkup(createElement(Person, look))
  expect(draw()).toBe(draw())
  expect(draw()).toContain(look.shirt)
  const people = Array.from({ length: 400 }, (_, i) => features(i))
  expect(new Set(people.map((x) => x.cut)).size).toBeGreaterThanOrEqual(10)
  expect(new Set(people.map((x) => x.accessory)).size).toBe(5)
  expect(new Set(people.map(x => x.skin)).size).toBe(6)
  expect(new Set(people.map(x => x.hair)).size).toBe(8)
  expect(new Set(people.map(x => x.outfit)).size).toBe(5)
  expect(new Set(shirts).size).toBe(10)
})
it('varies 30 random looks and skips occupied wardrobe combinations', () => {
  const tuple = (seed: number) => {
    const { cut, hair, outfit, accessory } = features(seed)
    return [cut, hair, outfit, accessory]
  }
  const looks = Array.from({ length: 30 }, () => tuple(Math.floor(Math.random() * 1e8)).join())
  expect(new Set(looks).size).toBeGreaterThanOrEqual(20)
  const used = [12, 13, 14]
  const next = freshSeed(used, 12 + 480)
  expect(used.map(seed => tuple(seed).slice(0, 3))).not.toContainEqual(tuple(next).slice(0, 3))
})
it('keeps matching, nonempty translations and interpolation fields', () => {
  expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort())
  for (const key of Object.keys(en) as (keyof typeof en)[]) {
    for (const text of [en[key], zh[key]]) {
      expect(text.trim(), key).not.toBe('')
      expect(text).not.toContain('\u2014')
    }
    expect(en[key].match(/{{\w+}}/g)?.sort()).toEqual(zh[key].match(/{{\w+}}/g)?.sort())
  }
})
it('names all business kinds, furnishings and setup actions in both languages', () => {
  for (const kind of kinds) {
    expect(suggested[kind]).toHaveLength(freeSeats)
    expect(new Set(suggested[kind]).size).toBe(freeSeats)
    expect(new Set(suggested[kind].map(id => role(id).department)).size).toBeGreaterThanOrEqual(2)
    for (const id of suggested[kind]) expect(role(id).id).not.toBe('assistant')
  }
  for (const locale of [en, zh]) {
    for (const key of [...kindGroups.map(([group]) => group), ...kinds, ...furnishings])
      expect(locale[key].trim()).toBeTruthy()
    for (const id of engines) {
      if (id === 'demo' || id === 'builtin') continue
      expect(locale[`open_${id}`].trim()).toBeTruthy()
      expect(locale[`help_${id}`].split('\n').length).toBeGreaterThanOrEqual(2)
    }
    expect(Object.values(locale).join(' ')).not.toMatch(/終端機|命令列|\b(terminal|CLI|PATH|API)\b/i)
  }
})
it('lists marketing, content and design as the fourth group with bilingual labels', () => {
  expect(kindGroups).toHaveLength(4)
  expect(kindGroups[3]).toEqual(['marketingAndCreative', ['marketing', 'creator', 'productdesign', 'webbrand']])
  expect([zh.marketingAndCreative, en.marketingAndCreative]).toEqual(['行銷、創作與設計', 'Marketing, content and design'])
  expect([zh.marketing, en.marketing]).toEqual(['行銷', 'Marketing'])
  expect([zh.creator, en.creator]).toEqual(['自媒體（YouTube、Podcast、社群）', 'Creators (YouTube, podcast, social)'])
  expect([zh.productdesign, en.productdesign]).toEqual(['產品設計', 'Product design'])
  expect([zh.webbrand, en.webbrand]).toEqual(['網頁與品牌', 'Websites and branding'])
  expect([zh.freelance, en.freelance]).toEqual(['接案工作者', 'Freelancers'])
})
it('migrates saved online and Shopee offices to e-commerce and preserves current kinds', () => {
  expect(kinds).not.toContain('online')
  expect(kinds).not.toContain('shopee')
  expect(migrateBusinessKind('online')).toBe('ecommerce')
  expect(migrateBusinessKind('shopee')).toBe('ecommerce')
  for (const kind of kinds) expect(migrateBusinessKind(kind)).toBe(kind)
  expect(suggested.ecommerce).toEqual(['shopee', 'orders', 'social'])
})
it('uses the free allowance as a floor and counts only complete seats', () => {
  expect(freeSeats).toBe(3)
  for (const seats of [undefined, 0, 2, 3, 4.5, Infinity, NaN]) expect(seatLimit(seats)).toBe(3)
  expect(seatLimit(4)).toBe(4)
  expect(seatLimit(10)).toBe(10)
})
it('localizes stored channel names without changing brand names or custom channels', () => {
  for (const [source, label] of [['LINE Official Account', 'LINE 官方帳號'], ['Facebook Page', 'Facebook 粉絲專頁'],
    ['Shopee', '蝦皮購物'], ['WeChat', '微信'], ['Instagram', 'Instagram'], ['Custom', 'Custom']]) {
    expect(channelLabel(source, 'zh-TW')).toBe(label)
    expect(channelLabel(source, 'en')).toBe(source)
  }
})
it('gives every department distinct artwork, an accessible accent and at least three teammates', () => {
  const all = Object.values(departments)
  expect(all).toHaveLength(9)
  expect(new Set(all.map(d => d.color)).size).toBe(all.length)
  expect(new Set(all.map(d => d.path)).size).toBe(all.length)
  function luminance(hex: string) {
    const [r, g, b] = hex.slice(1).match(/../g)!.map(pair => {
      const c = parseInt(pair, 16) / 255
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  for (const [id, dept] of Object.entries(departments)) {
    expect(roles.filter(r => r.department === id).length).toBeGreaterThanOrEqual(3)
    expect((luminance('#fffbed') + 0.05) / (luminance(dept.color) + 0.05)).toBeGreaterThanOrEqual(4.5)
    expect(dept.name.en && dept.name['zh-TW']).toBeTruthy()
  }
})
it('loads all required roles and rejects incomplete languages in nested items', () => {
  const original = 'assistant line facebook instagram messenger threads x wechat whatsapp discord shopee orders marketing books admin'.split(' ')
  const added = 'campaign social seo ads outreach proposal followup billing report visual brand web automation it hr purchasing listing planner writer study travel money career secretary aftersales shipping quality director security tax layout'.split(' ')
  expect(roles.map(r => r.id).sort()).toEqual([...original, ...added].sort())
  for (const id of added) {
    const instructions = role(id).instructions['zh-TW']
    expect(instructions.match(/\p{Script=Han}/gu)!.length).toBeGreaterThanOrEqual(150)
    expect(instructions.length).toBeLessThanOrEqual(300)
    expect(instructions).toContain('待確認')
    expect(instructions).toContain('草稿')
  }
  for (const r of roles) {
    expect(validateRole(r)).toBe(r)
    expect(JSON.stringify(r)).not.toContain('\u2014')
    expect(isDepartment(r.department)).toBe(r.id !== 'assistant')
    if (r.id !== 'assistant') expect(zh).toHaveProperty('desk_' + r.id)
    if (r.department !== 'support' || !r.channel) expect(zh).toHaveProperty('sample_' + r.id)
    for (const field of ['name', 'instructions', 'summary'])
      expect(() => validateRole({ ...r, [field]: { en: 'English' } })).toThrow()
    for (const field of ['does', 'wontDo'])
      expect(() => validateRole({ ...r, [field]: [{ 'zh-TW': '文字', en: ' ' }] })).toThrow()
  }
})
it('omits the role default from member storage and validates custom text', () => {
  const defaults = role('secretary').instructions['zh-TW']
  expect(JSON.stringify({ instructions: customInstructions(defaults, defaults) })).toBe('{}')
  expect(customInstructions('這是店內說明', defaults)).toBe('這是店內說明')
  expect(() => customInstructions('字'.repeat(2001), defaults)).toThrow()
  expect(() => customInstructions(123, defaults)).toThrow()
})
describe('delegation', () => {
  const assignment = { to: 'a', instruction: 'reply' }
  it('accepts only known members with a nonempty instruction', () => {
    expect(parsePlan(JSON.stringify([assignment]), ['a'])).toEqual([assignment])
    for (const value of [
      '[]',
      'null',
      'bad',
      JSON.stringify(assignment),
      '[null]',
      ...[{ to: 'b' }, { instruction: ' ' }, { extra: 1 }].map((m) =>
        JSON.stringify([{ ...assignment, ...m }]),
      ),
    ])
      expect(() => parsePlan(value, ['a'])).toThrow()
  })
  it('uses the second valid plan', async () => {
    let count = 0
    expect(
      await getPlan(
        async () => (++count === 1 ? 'bad' : JSON.stringify([assignment])),
        ['a'],
        'boss',
        'request',
      ),
    ).toEqual([assignment])
    expect(count).toBe(2)
  })
  it('stops after one retry and assigns the original job to the assistant', async () => {
    let count = 0
    expect(
      await getPlan(
        async () => {
          count++
          return '[]'
        },
        ['a'],
        'boss',
        'request',
      ),
    ).toEqual([{ to: 'boss', instruction: 'request' }])
    expect(count).toBe(2)
  })
  const team: Member[] = ['assistant', 'line', 'books'].map((id, x) => ({
    id,
    name: id,
    roleId: id,
    isAssistant: !x,
    engine: 'demo',
    desk: { x, y: 0 },
    look: { seed: x, shirt: shirts[x] },
  }))
  it.each([
    [1, 'engineMissing', 0],
    [2, 'engineTimeout', 1],
    [4, 'engineEmpty', 2],
  ] as const)('preserves the failure at call %i and keeps successful drafts', async (at, kind, count) => {
    const task: Task = { id: 't', text: 'hello', createdAt: '', steps: [], summary: '', status: 'working' }
    const office: Office = {
      members: team.map((m) => ({ ...m, engine: 'claude' })),
      tasks: [task],
      furniture: [],
      drafts: [],
      profile: { ownerName: 'A', businessName: 'B', businessKind: 'other', language: 'en', defaultEngine: 'claude' },
    }
    let calls = 0
    await perform(office, task, async (_member, _prompt, demo) => {
      if (++calls === at) throw new EngineError(kind)
      return demo()
    }, () => {})
    expect(task.status).toBe('problem')
    expect(at === 2 ? task.steps[0].failure : task.failure).toEqual({ engine: 'claude', kind })
    expect(office.drafts).toHaveLength(count)
  })
  it('sends custom work instructions followed by required limits to the selected engine', async () => {
    const task: Task = { id: 't', text: '請整理發票', createdAt: '', steps: [], summary: '', status: 'working' }
    const custom = '使用春日雜貨店的表頭，按月份整理。'
    const job = role('tax')
    const office: Office = {
      members: [
        { ...team[0], engine: undefined },
        { ...team[1], id: 'tax', roleId: 'tax', engine: 'demo', instructions: custom },
      ],
      profile: { ownerName: 'Mei', businessName: 'Bloom', businessKind: 'retail', language: 'zh-TW', defaultEngine: 'claude' },
      tasks: [task],
      furniture: [],
      drafts: [],
    }
    const calls: string[] = []
    await perform(office, task, async (member, prompt, demo) => {
      calls.push(member.engine)
      if (member.roleId === 'tax') {
        expect(prompt.startsWith(custom + '\n')).toBe(true)
        expect(prompt).not.toContain(job.instructions['zh-TW'])
        for (const limit of job.wontDo) expect(prompt.indexOf(limit['zh-TW'])).toBeGreaterThan(custom.length)
      }
      return demo()
    }, () => {})
    expect(calls).toEqual(['claude', 'demo', 'claude'])
    expect(task.status).toBe('done')
  })
  it('routes personal demo requests to the suggested roles', () => {
    const personal = suggested.personal.map(id => ({ ...team[1], roleId: id, id }))
    for (const [text, id] of [['下週行程', 'planner'], ['幫我寫信', 'secretary'], ['電腦連不上網路', 'it']]) {
      expect(JSON.parse(demoPlan(personal, text))).toEqual([{ to: id, instruction: text }])
    }
  })
  it('routes channel work to the requested teammate', () => {
    expect(JSON.parse(demoPlan(team, 'LINE 回覆'))).toEqual([{ to: 'line', instruction: 'LINE 回覆' }])
  })
  it.each(['zh-TW', 'en'] as const)(
    'uses role and business context and collects drafts and summary in %s',
    async (language) => {
      const task: Task = { id: 't', text: 'hello', createdAt: '', steps: [], summary: '', status: 'working' }
      const office: Office = {
        members: team,
        tasks: [task],
        furniture: [],
        drafts: [],
        profile: {
          ownerName: 'Mei',
          businessName: 'Bloom',
          businessKind: 'retail',
          language,
          defaultEngine: 'demo',
        },
      }
      const calls: string[] = []
      await perform(
        office,
        task,
        async (m, prompt, demo) => {
          calls.push(m.id)
          expect(prompt).toContain(role(m.id).instructions[language])
          expect(prompt).toContain('Bloom')
          return demo()
        },
        () => {},
      )
      expect(calls).toEqual(['assistant', 'line', 'books', 'assistant'])
      expect(task.status).toBe('done')
      expect(task.summary).toContain('2')
      expect(office.drafts).toHaveLength(2)
      expect(office.drafts[1].channel).toBe('LINE Official Account')
      expect(office.drafts[1].body).toContain(language === 'en' ? 'Thanks' : '謝謝')
    },
  )
})
