import { spawnSync } from 'node:child_process'
import { expect, it } from 'vitest'

it('keeps the former product identity out of tracked text files', () => {
  const formerNames = ['Huo' + 'ban', 'huo' + 'ban', '夥伴' + '辦公室', 'HUO' + 'BAN_']
  const result = spawnSync('git', [
    'grep', '-nI', '-F', ...formerNames.flatMap(name => ['-e', name]), '--', '.',
    ':(exclude,glob)**/.cache/**', ':(exclude,glob)**/node_modules/**',
    ':(exclude,glob)**/package-lock.json', ':(exclude,glob)**/npm-shrinkwrap.json',
    ':(exclude,glob)**/pnpm-lock.yaml', ':(exclude,glob)**/*.lock', ':(exclude,glob)**/bun.lockb',
  ], { encoding: 'utf8' })

  if (result.error) throw result.error
  // The relay's HKDF info is a fixed wire constant. Exempt only that literal.
  const matches = result.stdout.replaceAll("'huo" + "ban-line-v1'", "''")
  expect([0, 1], result.stderr).toContain(result.status)
  for (const name of formerNames) expect(matches).not.toContain(name)
})
