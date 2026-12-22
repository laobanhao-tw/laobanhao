import type { Look } from '../../shared/model'

const cuts = [
  'short',
  'long',
  'bun',
  'pony',
  'curls',
  'bald',
  'cap',
  'bob',
  'spikes',
  'twins',
  'sweep',
  'puffs',
]
const colors = ['#352b36', '#704033', '#b76537', '#e8ac55', '#605561', '#ad5082', '#397e88', '#7756ac']
const outfits = ['shirt', 'hoodie', 'blazer', 'apron', 'dress']
const combinations = cuts.length * colors.length * outfits.length

// A permutation of the wardrobe makes every combination reachable in a bounded search.
function wardrobe(seed: number) {
  return (((seed >>> 0) % combinations) * 137) % combinations
}
export function freshSeed(used: number[], start = Math.floor(Math.random() * 1e8)) {
  const taken = new Set(used.map(wardrobe))
  for (let i = 0; i < combinations; i++) {
    if (!taken.has(wardrobe(start + i))) return start + i
  }
  return start
}
export function features(seed: number) {
  let n = seed >>> 0
  function pick<T>(choices: T[]) {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0
    return choices[(n >>> 8) % choices.length]
  }
  const look = wardrobe(seed)
  return {
    skin: pick(['#ffdfbd', '#f6bf91', '#e39c6d', '#bd794f', '#955738', '#714231']),
    cut: cuts[look % cuts.length],
    hair: colors[Math.floor(look / cuts.length) % colors.length],
    outfit: outfits[Math.floor(look / (cuts.length * colors.length))],
    accessory: pick(['headphones', 'scarf', 'tie', 'clip', 'none']),
    detail: pick(['freckles', 'blush', 'glasses', 'beard', 'smile']),
    eyes: pick(['round', 'happy', 'oval']),
    build: pick([0.89, 1, 1.16]),
  }
}

const fringe: Record<string, string> = {
  short: 'M12 31Q5 16 18 10L16 5L28 8Q52 2 52 29L44 20L41 25L30 19Q26 25 17 23L15 32Z',
  long: 'M9 52Q3 4 32 7Q60 6 54 52L47 48L46 25Q35 22 31 15Q28 23 17 26L16 49Z',
  curls:
    'M12 32Q2 30 8 20Q4 11 16 11Q17 2 27 6Q33-2 40 6Q49 3 50 12Q61 13 56 22Q61 31 51 32L47 23Q40 27 36 20Q28 28 22 21L16 25Z',
  bob: 'M9 42Q4 5 32 6Q60 5 55 42L45 44L46 24H35L32 18L31 24H18L19 44Z',
  spikes: 'M12 33L5 16L15 18L11 6L26 11L29 1L37 9L49 4L47 13L58 10L52 33L44 21L38 25L32 18L18 26Z',
  sweep: 'M11 32Q1 13 21 11Q32-2 56 11L50 13Q57 23 51 32L42 19Q28 33 13 26Z',
}
export function Person({ seed, shirt }: Look) {
  const { skin, hair, cut, accessory, detail, outfit, eyes, build } = features(seed)
  const ink = '#382c35'
  const cream = '#fff8df'
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 64 84"
      className="person"
      data-seed={seed}
      data-shirt={shirt}
      stroke={ink}
      strokeWidth="1.5"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <g fill={hair}>
        {cut === 'long' && <rect x="10" y="25" width="44" height="36" rx="10" />}
        {cut === 'bun' && <circle cx="33" cy="10" r="9" />}
        {cut === 'pony' && <path d="M44 17Q61 6 60 28Q58 39 63 43Q46 44 48 24Z" />}
        {['twins', 'puffs'].includes(cut) &&
          [11, 53].map((x) => (
            <ellipse key={x} cx={x} cy={cut === 'twins' ? 34 : 15} rx="9" ry={cut === 'twins' ? 15 : 10} />
          ))}
      </g>
      {[21, 34].map((x) => (
        <g className="leg" key={x}>
          <rect x={x} y="63" width="9" height="16" rx="4" fill="#43506a" />
          <rect x={x - 1} y="75" width="12" height="7" rx="3" fill={cream} />
        </g>
      ))}
      <g transform={`translate(32 0) scale(${build} 1) translate(-32 0)`}>
        <path
          fill={shirt}
          d={
            outfit === 'dress'
              ? 'M23 43H41L51 69Q32 74 13 69Z'
              : 'M17 65Q16 42 26 42H38Q48 42 47 65Q32 69 17 65Z'
          }
        />
        {outfit === 'apron' && <path d="M22 44V65H42V44H38V50H26V44Z" fill={cream} />}
        {outfit === 'hoodie' && (
          <path d="M21 44Q32 54 43 44M28 49V55M36 49V55M23 63L26 59H38L41 63" fill="none" stroke={cream} />
        )}
        {outfit === 'shirt' && <path fill={cream} d="M21 44L27 53L32 48L37 53L43 44" />}
        {outfit === 'blazer' && <path fill={cream} d="M21 45L27 47L24 51L32 62L40 51L37 47L43 45" />}
        {outfit === 'dress' && <path d="M20 55H44" stroke={cream} strokeWidth="4" />}
        {accessory === 'tie' && <path d="M28 46H36L34 51L36 58L32 62L28 58L30 51Z" fill="#ffad34" />}
        {accessory === 'scarf' && (
          <path d="M20 44L43 43L44 50L40 51L44 60L37 62L34 51L20 50Z" fill="#fc6543" />
        )}
        {[0, 1].map((i) => (
          <g key={i} transform={i ? 'translate(64 0) scale(-1 1)' : undefined}>
            <g className={'arm arm-' + i}>
              <path d="M21 47Q14 47 13 59L21 61L24 52" fill={shirt} />
              <circle cx="17" cy="61" r="4.5" fill={skin} />
            </g>
          </g>
        ))}
      </g>
      <g fill={skin}>
        <circle cx="12" cy="34" r="4" />
        <circle cx="52" cy="34" r="4" />
        <rect x="12" y="10" width="40" height="37" rx="17" />
      </g>
      {cut !== 'bald' && (
        <path fill={hair} d={fringe[cut] ?? 'M12 32Q4 8 32 8Q57 7 52 32L45 25Q34 24 28 17Q26 23 16 26Z'} />
      )}
      {cut === 'cap' && (
        <g fill={shirt}>
          <path d="M9 22Q10 4 32 4Q51 4 53 22Z" />
          <rect x="18" y="18" width="40" height="6" rx="3" />
        </g>
      )}
      {detail === 'beard' && (
        <path d="M13 34Q17 43 26 39H38Q46 44 51 34Q50 49 32 50Q14 49 13 34Z" fill={hair} />
      )}
      <path d="M29 39Q32 42 35 39" fill="none" stroke={detail === 'beard' ? cream : ink} strokeWidth="1.8" />
      {[23, 41].map((x) => (
        <g key={x} transform={`translate(${x} 32)`}>
          {eyes === 'happy' ? (
            <path d="M-3 1Q0-5 3 1" fill="none" strokeWidth="2.3" />
          ) : (
            <g stroke="none">
              <ellipse rx="2.4" ry={eyes === 'round' ? 2.6 : 3.8} fill="#251c27" />
              <circle cx=".7" cy="-1" r=".9" fill="white" />
            </g>
          )}
          {detail === 'glasses' && <circle r="7" strokeWidth="2" fill="#ffffff24" />}
          {detail === 'freckles' && <path d="M-3 5h.2M0 6h.2M3 5h.2" stroke="#844835" />}
          {detail === 'blush' && <ellipse cy="5" rx="4.5" ry="2.5" fill="#ff796e" stroke="none" />}
        </g>
      ))}
      {detail === 'glasses' && <path d="M30 32H34" />}
      {accessory === 'clip' && <path d="M41 16L49 20M40 20L47 24" stroke="#ffe173" strokeWidth="3" />}
      {accessory === 'headphones' && (
        <g fill="#ffd559">
          <path d="M9 30Q6 5 32 5T55 30" fill="none" strokeWidth="4" />
          {[5, 50].map((x) => (
            <rect key={x} x={x} y="25" width="9" height="15" rx="4" />
          ))}
        </g>
      )}
    </svg>
  )
}
