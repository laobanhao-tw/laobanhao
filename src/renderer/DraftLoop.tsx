import { useState } from 'react'
import { learnedTextLimit } from '../shared/business'
import type { OwnerQuestion, Revision } from '../shared/model'
import { type Key } from '../shared/i18n'
import { act, t } from './state'

export function OpenQuestions({ questions, disabled, skip, send }: {
  questions: OwnerQuestion[]
  disabled: boolean
  skip: () => Promise<void>
  send: (revision: Revision) => void
}) {
  const [answers, set] = useState<string[]>(() => questions.map(() => ''))
  function answer(index: number, value: string) {
    set(current => current.map((text, i) => i === index ? value : text))
  }
  return (
    <section className="draft-questions" aria-label={t('needsAnswer')}>
      <h3>{t('needsAnswer')}</h3>
      {questions.map(({ q, options, suggested }, i) => (
        <fieldset key={i}>
          <legend>{q}</legend>
          {!!options.length && <div className="draft-options">
            {options.map(option => (
              <button key={option} disabled={disabled} type="button" aria-pressed={answers[i] === option}
                title={option} onClick={() => answer(i, option)}>
                <span>{answers[i] === option && '✓ '}{option}</span>
                {option === suggested && <small>{t('suggestedOption')}</small>}
              </button>
            ))}
          </div>}
          <input aria-label={q + ' · ' + t('answerText')} placeholder={t('answerText')} disabled={disabled}
            value={answers[i] ?? ''} maxLength={learnedTextLimit} onChange={event => answer(i, event.target.value)} />
        </fieldset>
      ))}
      <div className="actions">
        <button disabled={disabled} onClick={() => act(skip())}>{t('skipAnswers')}</button>
        <button className="primary" disabled={disabled || !answers.some(answer => answer.trim())}
          onClick={() => send({ answers })}>{t('sendAnswers')}</button>
      </div>
    </section>
  )
}

const choices = ['reviseShorter', 'reviseFriendlier', 'reviseFormal', 'reviseEmoji', 'reviseEnglish'] as const
export function ReviseField({ disabled, revise }: {
  disabled: boolean
  revise: (instruction: string, typed: boolean) => Promise<boolean>
}) {
  const [text, set] = useState('')
  const [choice, choose] = useState<Key>()
  const hint = t('revisionInput')
  return (
    <form className="revise-field" onSubmit={async e => {
      e.preventDefault()
      if (disabled || !text.trim()) return
      if (await revise(text.trim(), choice === undefined)) {
        set('')
        choose(undefined)
      }
    }}>
      <input aria-label={hint} placeholder={hint} value={text} maxLength={learnedTextLimit} disabled={disabled}
        onChange={event => { set(event.target.value); choose(undefined) }} />
      <div className="draft-options">
        {choices.map(key => (
          <button key={key} type="button" className="small" aria-pressed={key === choice} disabled={disabled}
            onClick={() => { set(t(key)); choose(key) }}>{key === choice && '✓ '}{t(key)}</button>
        ))}
      </div>
      <button className="primary" disabled={disabled || !text.trim()}>{t('reviseDraft')}</button>
    </form>
  )
}

export function RememberPrompt({ memberId, instruction, close }: {
  memberId: string
  instruction: string
  close: () => void
}) {
  const typedRevision = !!instruction
  const [rule, set] = useState(instruction)
  return (
    <section className="remember-prompt">
      <p>{t(typedRevision ? 'rememberRevision' : 'rememberHandEdit')}</p>
      {!typedRevision && <input aria-label={t('memoryInput')} placeholder={t('memoryInput')}
        value={rule} maxLength={learnedTextLimit} onChange={event => set(event.target.value)} />}
      <div className="actions">
        <button disabled={!rule.trim()} onClick={async () => {
          if (await act(window.office.remember(memberId, rule))) close()
        }}>{t('rememberRule')}</button>
        <button className="plain" onClick={close}>{t(typedRevision ? 'justThisTime' : 'noRule')}</button>
      </div>
    </section>
  )
}
