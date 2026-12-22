import type { ReactNode } from 'react'
import { departments, type Department } from '../../shared/departments'

function DeskProp({ department }: { department?: Department }) {
  switch (department) {
    case 'support':
      return (
        <>
          <path d="M97 23V48M89 48H105" stroke="#344752" strokeWidth="3" />
          <path d="M86 38V32a11 11 0 0 1 22 0v6" fill="none" strokeWidth="3.5" />
          <rect x="84" y="32" width="7" height="11" rx="3" fill="#79d4c2" />
          <rect x="103" y="32" width="7" height="11" rx="3" fill="#79d4c2" />
        </>
      )
    case 'marketing':
      return (
        <>
          <path d="M88 37h7l3 11h-6z" fill="#e55b37" />
          <path d="M84 31H94L107 23V46L94 39H84Z" fill="#fff8de" />
          <path d="M84 31h9v8h-9z" fill="#ff9152" />
          <ellipse cx="107" cy="34.5" rx="4" ry="11.5" fill="#fc8255" />
          <path d="M107 32v5" strokeWidth="3" />
        </>
      )
    case 'sales':
      return (
        <>
          <path d="M89 31h16l5 14q1 4-3 4H87q-4 0-3-4Z" fill="#f37683" />
          <path d="M84 29q0-6 13-6t13 6v4h-7l-1-4H92l-1 4h-7Z" fill="#ffd4bf" />
          <circle cx="97" cy="40" r="5" fill="#fff8de" />
          <circle cx="97" cy="40" r="1.5" fill="currentColor" />
        </>
      )
    case 'commerce':
      return (
        <>
          <path d="M84 30l12-5 14 5v16l-14 4-12-4Z" fill="#e6a05a" />
          <path d="M84 30l12 4 14-4-14-5Z" fill="#ffd592" />
          <path d="M96 34v16M90 28l13 4v6" fill="none" />
          <path d="M87 37l6 2v5l-6-2Z" fill="#fff8de" stroke="none" />
        </>
      )
    case 'finance':
      return (
        <g transform="rotate(8 97 37)">
          <rect x="87" y="23" width="20" height="26" rx="3" fill="#a9d37e" />
          <rect x="90" y="26" width="14" height="6" rx="1" fill="#fff8de" />
          <path d="M91 36h12M91 41h12M91 46h7" strokeWidth="2.6" strokeDasharray="1 4" />
          <path d="M102 41v5" stroke="#b5411b" strokeWidth="3" />
        </g>
      )
    case 'design':
      return (
        <>
          <path d="M94 49C80 48 80 28 97 26S114 41 106 41H101Q97 41 99 45T94 49Z" fill="#fff4d4" />
          <circle cx="89" cy="39" r="2" fill="#f86650" stroke="none" />
          <circle cx="93" cy="33" r="2" fill="#ffaf16" stroke="none" />
          <circle cx="100" cy="31" r="2" fill="#19b293" stroke="none" />
          <circle cx="105" cy="35" r="2" fill="#4670cb" stroke="none" />
          <circle cx="94" cy="43" r="2" fill="#ffce8b" />
        </>
      )
    case 'engineering':
      return (
        <>
          <path d="M97 40v8m-7 0h14" stroke="#344752" strokeWidth="3" />
          <rect x="82" y="20" width="30" height="22" rx="3" fill="#344752" stroke="#344752" />
          <path d="M92 26l-5 5 5 5M102 26l5 5-5 5M99 25l-4 12" fill="none" stroke="#8bfff0" strokeWidth="2.3" />
        </>
      )
    case 'operations':
      return (
        <g transform="rotate(8 97 37)">
          <rect x="87" y="23" width="20" height="26" rx="2" fill="#7ca8be" />
          <path d="M90 27h14v19H90Z" fill="#fff8de" stroke="none" />
          <rect x="93" y="21" width="8" height="7" rx="2" fill="#ffce68" />
          <path d="M92 33l2 2 3-4M99 34h3M92 40l2 2 3-4M99 41h3" fill="none" />
        </g>
      )
    case 'personal':
      return (
        <>
          <path d="M104 35q-12-2-10-12 9 0 10 9 1-12 10-12 1 12-10 15Z" fill="#8ec969" stroke="#376826" />
          <path d="M97 34h14l-2 12H99Z" fill="#f29467" />
          <path d="M83 35h14l4 15H86Z" fill="#f5b0a2" />
          <path d="M87 35l3 15M91 40h4" fill="none" />
        </>
      )
    default:
      return (
        <>
          <path d="M102 37Q113 36 107 44L102 45" fill="none" />
          <path d="M90 35H103V45Q96 50 90 45Z" fill="#fff8de" />
          <ellipse cx="96.5" cy="35" rx="6.5" ry="2.5" fill="#93542f" />
          <path d="M94 41H99" stroke="#ee7847" strokeWidth="3" />
        </>
      )
  }
}

export function DeskArt({
  children,
  department,
  front = false,
  working = false,
}: {
  children: ReactNode
  department?: Department
  front?: boolean
  working?: boolean
}) {
  const edge = front ? '#235e5c' : '#874f39'
  return (
    <div className="desk-art" aria-hidden="true">
      <svg className="chair" viewBox="0 0 120 94">
        <ellipse cx="61" cy="82" rx="56" ry="9" fill="#79411c" opacity=".17" />
        <g stroke="#374854" strokeWidth="2.5">
          <rect x="39" y="5" width="49" height="55" rx="13" fill="#526b7e" />
          <rect x="44" y="10" width="39" height="36" rx="9" fill="#829da5" />
          <path
            d="M32 41h6v16h50V41h6M63 62v12m-17 4 17-4 17 4"
            fill="none"
            strokeWidth="5"
            strokeLinecap="round"
          />
        </g>
      </svg>
      {children}
      <svg className="desk-top" viewBox="0 0 120 94" stroke={edge} strokeWidth="2" strokeLinejoin="round">
        <path fill={front ? '#438d82' : '#c28250'} d="M10 54H110V80H89V66H24V80H10Z" />
        <rect x="87" y="59" width="23" height="20" rx="3" fill={front ? '#94d6bc' : '#f3b879'} />
        <path d="M88 69H110M95 64H102M95 74H102" />
        <path fill={front ? '#449388' : '#d6874e'} d="M4 53H116V61Q116 65 111 65H9Q4 65 4 61Z" />
        <path fill="#ffce8b" d="M13 36H107L116 54Q117 58 112 58H8Q3 58 4 54Z" />
        <path d="M11 54H109" stroke="#ffe6ac" strokeLinecap="round" />
        <g stroke="#344752">
          <path d="M30 38V48M20 48H40" strokeWidth="4" strokeLinecap="round" />
          <rect x="9" y="15" width="42" height="28" rx="4" fill="#536673" />
          <rect
            className={working ? 'lit' : ''}
            x="12"
            y="18"
            width="36"
            height="21"
            rx="2"
            stroke="none"
            fill={working ? '#84fff4' : '#a5d6d9'}
          />
          <path d="M16 34L26 23M24 35L30 28" stroke="#edffff" opacity=".65" />
          <path d="M51 45H78L81 53H48Z" fill="#fffcef" strokeWidth="1.4" />
          <path d="M53 48H77M52 51H78" strokeDasharray="2 1" strokeWidth="1.3" />
        </g>
        <g stroke={department ? departments[department].color : edge} strokeWidth="1.8" strokeLinecap="round">
          <DeskProp department={department} />
        </g>
        {front && <path d="M28 57H85L89 77H24Z" fill="#21766d" />}
      </svg>
    </div>
  )
}
