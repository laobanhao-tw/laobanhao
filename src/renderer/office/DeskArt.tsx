import type { ReactNode } from 'react'

export function DeskArt({
  children,
  front = false,
  working = false,
}: {
  children: ReactNode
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
        <g strokeWidth="1.6">
          <path d="M102 37Q113 36 107 44L102 45" fill="none" />
          <path d="M90 35H103V45Q96 50 90 45Z" fill="#fff8de" />
          <ellipse cx="96.5" cy="35" rx="6.5" ry="2.5" fill="#93542f" />
          <path d="M94 41H99" stroke="#ee7847" strokeWidth="3" />
        </g>
        {front && <path d="M28 57H85L89 77H24Z" fill="#21766d" />}
      </svg>
    </div>
  )
}
