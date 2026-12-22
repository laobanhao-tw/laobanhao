import { web } from './Phone'
import { useEffect, useState } from 'react'
import templates from '../../resources/templates.json'
import type { Account } from '../shared/cloud'
import type { Failure } from '../shared/model'
import type { Key } from '../shared/i18n'
import { act, t, useOffice } from './state'

export function Buy({ packs = false }: { packs?: boolean }) {
  const url = useOffice(s => s.data?.pricing)
  return <button disabled={!url} onClick={() => url && act(window.office.openHelp(url), 'openError')}>
    {t(packs ? 'buyPacks' : 'buyPoints')}
  </button>
}

export function Problem({ failure }: { failure?: Failure }) {
  const cloud = useOffice(s => s.data?.cloud)
  const allowance = failure?.kind === 'allowanceAccount' || failure?.kind === 'allowanceGlobal'
  return <>
    <p role="alert">{failure ? t(failure.kind, { engine: t(failure.engine) }) : t('taskError')}</p>
    {cloud && allowance && <Buy />}
  </>
}

export function Points({ value, change }: { value: boolean; change: (value: boolean) => void }) {
  const lang = useOffice(s => s.lang)
  const failed = useOffice(s => s.data?.cloud?.packError)
  const [account, set] = useState<Account>()
  const [code, edit] = useState('')
  const [loading, wait] = useState(true)
  const [message, show] = useState<Key>()
  async function load(redeem = false) {
    wait(true)
    show(undefined)
    try {
      const result = await (redeem ? window.office.redeem(code) : window.office.account())
      if (typeof result === 'string') show(result === 'engineProvider' ? 'accountError' : result)
      else {
        set(result)
        if (redeem) {
          edit('')
          show('redeemed')
        }
      }
    } catch {
      show('accountError')
    } finally {
      wait(false)
    }
  }
  useEffect(() => { void load() }, [])
  return (
    <section className="points">
      <h3>{t('pointsPacks')}</h3>
      {account && <>
        <dl>
          <dt>{t('freeLeft')}</dt><dd>{account.freeLeftToday} / {account.freeDailyLimit}</dd>
          <dt>{t('points')}</dt><dd>{account.points}</dd>
        </dl>
        <p>{t('owned')} · <strong>{account.packs.map(p => p.name[lang]).join(lang === 'en' ? ', ' : '、') || t('noPacks')}</strong></p>
      </>}
      {failed && <p role="alert">{t('packError')}</p>}
      <form onSubmit={e => { e.preventDefault(); if (code.trim() && !loading) void load(true) }}>
        <label htmlFor="code">{t('code')}</label>
        <div className="row">
          <input id="code" autoComplete="off" spellCheck={false} placeholder={t('codeExample')}
            value={code} disabled={loading} onChange={e => { edit(e.target.value); show(undefined) }} />
          <button type="submit" disabled={!code.trim() || loading}>{t('redeem')}</button>
        </div>
      </form>
      <div role="status">{loading ? t('loadingAccount') : message && t(message)}</div>
      <button className="plain preference" role="switch" aria-checked={value} onClick={() => change(!value)}>
        {t(web ? 'phonePriority' : 'usePoints')}<span aria-hidden="true" />
      </button>
      <p>{t('billing')}</p>
      <Buy packs />
      <p>{t('cloudPrivacy')}</p>
    </section>
  )
}

export function Jobs({ fill }: { fill: (text: string) => void }) {
  const { data, lang } = useOffice()
  const cloud = data?.cloud
  if (!cloud) return null
  const jobs = data.profile?.businessKind === 'personal' ? templates.filter(job => job.id === 'weekly-list') : templates
  const groups = [{ id: '', name: t('jobs'), templates: jobs },
    ...cloud.packs.filter(p => p.templates.length).map(p => ({ ...p, name: p.name[lang] }))]
  return (
    <div className="jobs">
      {groups.map(group => (
        <div role="group" aria-label={group.name} key={group.id}>
          <strong>{group.name}</strong>
          {group.templates.map(job => (
            <button key={job.id} className="small" title={job.title[lang]} onClick={() => fill(job.prompt[lang])}>
              <span>{job.title[lang]}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}
