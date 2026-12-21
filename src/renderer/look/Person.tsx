import type { Look } from '../../shared/model'

const haircuts = [
  'M14 32Q8 6 32 7Q56 4 50 32L43 21Q30 27 21 21Z',
  'M13 38Q5 5 32 7Q60 7 51 43L45 42L44 23L35 23L33 18L32 23H19L18 41Z',
  'M14 32Q7 21 13 15Q10 7 23 9Q26 0 36 7Q51 4 50 15Q58 22 50 32L45 26Q37 27 35 20Q28 26 23 21L19 30Z',
  'M13 34Q7 7 32 8Q57 7 51 35L45 23Q31 22 28 16Q26 24 18 25L17 34Z',
  'M13 33Q5 6 32 8Q54 5 51 34L46 31L45 18Q37 28 19 24L18 32Z',
  'M14 31Q11 7 32 7Q53 7 50 31L45 23L42 17Q32 14 21 17L18 26Z',
  'M12 44Q6 4 32 6Q59 5 52 44L46 43L45 25Q33 21 32 16Q29 24 19 25L18 44Z',
]
export function features(seed: number) {
  let n = seed >>> 0
  function pick<T>(choices: T[]) {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0
    return choices[(n >>> 8) % choices.length]
  }
  return {
    skin: pick(['#ffd4a4', '#eeb783', '#d39160', '#aa6b46', '#f8c49a']),
    hair: pick(['#423330', '#292e34', '#70412e', '#483836', '#845237', '#61514a']),
    cut: pick(haircuts),
    accessory: pick(['glasses', 'none', 'cap', 'earrings']),
    detail: pick(['freckles', 'blush', 'smile']),
  }
}
export function Person({ seed, shirt }: Look) {
  const { skin, hair, cut, accessory, detail } = features(seed)
  return (
    <svg aria-hidden="true" viewBox="0 0 64 68" className="person" data-seed={seed}>
      <path fill={shirt} d="M8 65Q6 44 24 42H40Q58 44 56 65Q32 71 8 65Z" />
      <path
        d="M22 44L32 55L42 44M18 65V57M46 65V57"
        stroke="#000"
        opacity=".17"
        strokeWidth="2.5"
        fill="none"
      />
      <path fill="#fff9ea" d="M23 43L32 49L25 53L20 45M41 43L32 49L39 53L44 45" />
      <rect x="26" y="36" width="12" height="13" rx="6" fill={skin} />
      {cut === haircuts[3] && <circle cx="32" cy="10" r="10" fill={hair} />}
      <g fill={skin}>
        <ellipse cx="32" cy="28" rx="18" ry="18" />
        <circle cx="15" cy="32" r="4" />
        <circle cx="49" cy="32" r="4" />
      </g>
      <path fill={hair} d={cut} />
      <g fill="#302a29">
        <ellipse cx="25" cy="30" rx="1.65" ry="2.1" />
        <ellipse cx="39" cy="30" rx="1.65" ry="2.1" />
      </g>
      <path
        d={detail === 'smile' ? 'M28 36Q32 42 36 36' : 'M29 37Q32 39 35 37'}
        stroke="#773d32"
        fill="none"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {detail === 'blush' && (
        <g fill="#e57461" opacity=".5">
          <ellipse cx="21" cy="35" rx="4" ry="2" />
          <ellipse cx="43" cy="35" rx="4" ry="2" />
        </g>
      )}
      {detail === 'freckles' && <path d="M20 35h2m1 1h2m14 0h2m1-1h2" stroke="#995643" strokeWidth="1.5" />}
      {accessory === 'glasses' && (
        <g fill="none" stroke="#363334" strokeWidth="1.7">
          <circle cx="24" cy="30" r="6" />
          <circle cx="40" cy="30" r="6" />
          <path d="M30 29h4" />
        </g>
      )}
      {accessory === 'cap' && (
        <>
          <path fill={shirt} d="M12 20Q12 3 32 3Q49 3 52 20Z" />
          <rect fill="#22373c" x="10" y="17" width="43" height="5" rx="2.5" />
        </>
      )}
      {accessory === 'earrings' && (
        <g fill="#ffda66" stroke="#92542a">
          <circle cx="14" cy="37" r="2.6" />
          <circle cx="50" cy="37" r="2.6" />
        </g>
      )}
    </svg>
  )
}
export function DeskArt(look: Look) {
  return (
    <div className="desk-art" aria-hidden="true">
      <div className="chair" />
      <Person {...look} />
      <svg className="desk-top" viewBox="0 0 108 42">
        <rect width="106" height="40" x="1" y="2" rx="7" fill="#b48050" />
        <rect width="106" height="37" x="1" rx="7" fill="#edc18a" stroke="#ae8057" />
        <path d="M6 10H38M80 28h21M60 33H10" stroke="#dca974" strokeLinecap="round" strokeWidth="2" />
        <g transform="rotate(-10 20 18)">
          <rect x="11" y="7" width="17" height="22" rx="2" fill="#fff9eb" />
          <path d="M14 13h11m-11 4h8m-8 4h10" stroke="#8b9d95" strokeWidth="1.5" />
        </g>
        <rect x="35" y="5" width="39" height="24" rx="4" fill="#426163" />
        <rect x="36" y="4" width="37" height="21" rx="3" fill="#799593" />
        <circle cx="54" cy="14" r="2.5" fill="#ebf1dd" />
        <path d="M34 28h41" stroke="#324647" strokeWidth="3" strokeLinecap="round" />
        <circle cx="89" cy="14" r="7" fill="#fff9e8" />
        <circle cx="89" cy="14" r="4.5" fill="#89502c" />
        <path d="M94 14h4" stroke="#fff9e8" strokeWidth="4" strokeLinecap="round" />
      </svg>
    </div>
  )
}
