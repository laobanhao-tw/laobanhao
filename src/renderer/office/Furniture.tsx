export function Wall() {
  return (
    <svg className="wall" viewBox="0 0 840 100" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor="#81cee9" />
          <stop offset="1" stopColor="#fff9ce" />
        </linearGradient>
        <pattern id="panels" width="28" height="30" patternUnits="userSpaceOnUse">
          <rect width="28" height="30" fill="#a8d3bd" />
          <path d="M1 0V30" stroke="#85b79f" strokeWidth="2" />
        </pattern>
      </defs>
      <path fill="#fff1cd" d="M0 0H840V100H0Z" />
      <path fill="url(#panels)" d="M0 68H840V95H0Z" />
      <path stroke="#a86e48" strokeWidth="4" d="M0 68H840M0 96H840" />
      <path stroke="#d29961" strokeWidth="4" d="M0 92H840" />
      {[45, 278, 495].map((x) => (
        <g key={x} transform={`translate(${x} 9)`}>
          <rect width="168" height="62" y="3" rx="5" fill="#bc9260" />
          <rect width="168" height="60" rx="5" fill="#fffdf1" stroke="#a47353" strokeWidth="2.5" />
          <path fill="url(#sky)" d="M6 6H162V54H6Z" />
          <path
            fill="#fffef4"
            d="M20 25Q19 18 27 18Q37 1 49 17Q61 15 61 25ZM110 31Q112 23 120 24Q127 9 140 25Q150 24 151 31Z"
          />
          <path fill="#8ec3c7" d="M6 54V42H18V32H36V44H58V37H71V54M97 54V40H117V47H142V35H162V54" />
          <path
            fill="#73b486"
            d="M6 54V46Q19 29 31 44Q48 34 57 54M108 54Q112 41 126 47Q132 32 149 44Q155 37 162 43V54"
          />
          <path stroke="#fffcf0" strokeWidth="5" d="M56 4V55M112 4V55M5 16H163" />
          <path stroke="white" opacity=".34" strokeWidth="9" d="M71 52L98 7M125 52L151 7" />
          <rect x="-5" y="58" width="178" height="7" rx="3" fill="#f9c880" stroke="#ae724a" strokeWidth="2" />
        </g>
      ))}
      <g stroke="#87563c" strokeWidth="3">
        <path d="M717 98V11Q717 6 723 6H790Q796 6 796 11V98Z" fill="#c38b57" />
        <path fill="#e9a961" d="M724 98V13H789V98Z" />
        <rect x="733" y="21" width="47" height="34" rx="5" fill="#b1e2e3" />
        <path d="M740 47L757 29M753 47L770 29" stroke="#edffff" />
        <circle cx="778" cy="72" r="5" fill="#ffe26e" />
        <circle cx="246" cy="33" r="21" fill="#fffdf1" stroke="#37766b" strokeWidth="5" />
        <path d="M246 20V33L255 38" fill="none" strokeLinecap="round" />
      </g>
      {[17, 469, 690, 817].map((x) => (
        <g key={x} transform={`translate(${x} 0)`}>
          <path stroke="#775742" strokeWidth="3" d="M0 0V21" />
          <circle cy="32" r="7" fill="#ffcf56" />
          <path d="M-13 31Q-10 16 0 16Q10 16 13 31Z" fill="#378c7d" stroke="#2b6259" strokeWidth="2" />
        </g>
      ))}
    </svg>
  )
}

export function Furniture() {
  return (
    <g strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <ellipse id="shade" cx="51" cy="87" rx="41" ry="8" fill="#945831" opacity=".19" />
      <g id="plant">
        <use href="#shade" />
        <path d="M27 56H73L67 84Q50 94 33 84Z" fill="#e88857" stroke="#985335" />
        <rect x="24" y="52" width="52" height="12" rx="5" fill="#ffb878" stroke="#985335" />
        <path d="M41 70L43 80" stroke="#ffd494" strokeWidth="5" />
        {[-72, 65, -37, 32, 0].map((angle, i) => (
          <g key={angle} transform={`rotate(${angle} 50 56)`}>
            <path
              d="M50 56Q24 29 50 7Q76 29 50 56Z"
              fill={['#469c72', '#67b26d', '#87c65f', '#479e69', '#99ce66'][i]}
              stroke="#387955"
            />
            <path d="M50 56V25M50 43L43 36" stroke="#347e54" fill="none" />
          </g>
        ))}
      </g>
      <g id="bookshelf" stroke="#844f37">
        <use href="#shade" />
        <path d="M10 19L18 9H82L90 19V88H10Z" fill="#d79858" />
        <path d="M18 22H82V80H18Z" fill="#905c41" />
        {[47, 78].map((y, row) => (
          <g key={y}>
            {['#5cb4a5', '#f5cd64', '#ee7752', '#fff0cd', '#8199c3', '#52ad89', '#eaae56'].map((fill, i) => {
              const h = 16 + ((i + row) % 3) * 3
              return (
                <g key={i} transform={`translate(${20 + 9 * i} ${y - h})`}>
                  <rect width="8" height={h} fill={fill} strokeWidth="1" rx="1" />
                  <path d="M2 5H6" stroke="#ffefd0" strokeWidth="2" />
                </g>
              )
            })}
            <rect x="14" y={y} width="72" height="5" fill="#f8c17f" rx="2" />
          </g>
        ))}
        <rect x="7" y="15" width="86" height="7" rx="3" fill="#ffd292" />
      </g>
      <g id="sofa" stroke="#2f685f">
        <use href="#shade" />
        <path d="M17 73V87M83 73V87" stroke="#865038" strokeWidth="7" />
        <rect x="9" y="21" width="82" height="60" rx="12" fill="#4b9885" />
        {[15, 50].map((x) => (
          <rect key={x} x={x} y="25" width="35" height="35" rx="9" fill="#87ceac" />
        ))}
        <path d="M22 53H78L88 69H12Z" fill="#a1dfb9" />
        {[4, 80].map((x) => (
          <rect key={x} x={x} y="45" width="16" height="34" rx="7" fill="#6ebba4" />
        ))}
        <rect
          x="24"
          y="38"
          width="20"
          height="20"
          rx="5"
          transform="rotate(-14 34 48)"
          fill="#ffd477"
          stroke="#ae724a"
        />
      </g>
      <g id="dispenser" stroke="#48728a">
        <use href="#shade" />
        <rect x="32" y="5" width="36" height="42" rx="12" fill="#8fd2ed" />
        <path d="M39 23V16L44 12M33 29H67" stroke="#d9ffff" strokeWidth="4" fill="none" />
        <rect x="26" y="35" width="48" height="54" rx="6" fill="#f8ffff" />
        <rect x="33" y="45" width="34" height="26" rx="4" fill="#95b9c4" />
        <path d="M41 47V53" stroke="#e44f37" strokeWidth="6" />
        <path d="M59 47V53" stroke="#127ec8" strokeWidth="6" />
        <path d="M36 67H48M39 80H61" />
      </g>
      <g id="whiteboard" stroke="#4d6265">
        <use href="#shade" />
        <path d="M22 61L16 87M78 61L84 87" strokeWidth="6" />
        <rect x="6" y="13" width="88" height="56" rx="5" fill="#fffef6" strokeWidth="4" />
        <path
          d="M16 25H46M16 35H36M16 45H42M54 53L65 37L73 43L84 23"
          strokeWidth="4"
          fill="none"
          stroke="#278579"
        />
        <path d="M18 63H36M56 25H62" stroke="#ed6943" strokeWidth="5" />
      </g>
      <g id="rug">
        <path d="M9 47L5 80M91 47L95 80" stroke="#b97b4e" strokeWidth="9" strokeDasharray="2 5" />
        <path d="M13 41H87L92 85H8Z" stroke="#ad543c" fill="#df7150" />
        <path d="M19 47H81L85 79H15ZM27 63L50 51L73 63L50 75Z" stroke="#ffe2a8" fill="none" />
        <path d="M40 63L50 58L60 63L50 68Z" fill="#ffe2a8" />
      </g>
    </g>
  )
}
