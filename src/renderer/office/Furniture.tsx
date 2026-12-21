export function Furniture() {
  return (
    <>
      <g id="tree">
        <ellipse rx="24" ry="21" cy="6" fill="#ab7747" opacity=".25" />
        <circle r="21" fill="#bd7249" />
        <circle r="17" fill="#644932" />
        {[0, 72, 144, 216, 288].map((angle, i) => (
          <g key={i} transform={`rotate(${angle})`}>
            <path
              d="M0 2Q-23-13-6-32Q14-27 0 2"
              fill={['#3a8c70', '#287861', '#54935c', '#2f735a', '#69a16b'][i]}
            />
            <path d="M0-2L-5-24" stroke="#acd085" strokeWidth="2" />
          </g>
        ))}
      </g>
      <g id="shelf">
        <rect width="97" height="37" rx="5" fill="#ac7447" />
        <rect width="97" height="32" rx="5" fill="#d69e61" />
        <rect x="5" y="5" width="87" height="23" rx="2" fill="#855534" />
        {['#517c79', '#edd8ae', '#d87450', '#edbe65', '#74998e', '#fff0cf', '#b45131', '#548687'].map(
          (fill, i) => (
            <rect key={i} x={8 + i * 10} y={(i % 3) + 7} width="9" height="18" rx="1" fill={fill} />
          ),
        )}
      </g>
      <use id="plant" href="#tree" x="50" y="52" />
      <use id="bookshelf" href="#shelf" transform="translate(9 35) scale(.84)" />
      <g id="sofa" stroke="#396b64" strokeWidth="2">
        <rect x="8" y="22" width="84" height="57" rx="12" fill="#589487" />
        <rect x="18" y="36" width="64" height="36" rx="6" fill="#92c8b3" />
        <path d="M50 36v36" />
        <rect x="12" y="25" width="76" height="14" rx="7" fill="#74b29e" />
        {[7, 80].map((x) => <rect key={x} x={x} y="36" width="13" height="39" rx="6" fill="#74b29e" />)}
        <rect x="25" y="42" width="15" height="15" rx="4" transform="rotate(-12 32 50)" fill="#ffdc93" />
      </g>
      <g id="dispenser">
        <rect x="23" y="18" width="54" height="67" rx="10" fill="#879b98" />
        <rect x="25" y="16" width="50" height="61" rx="9" fill="#fffdf4" />
        <circle cx="50" cy="39" r="21" fill="#a3d9e7" stroke="#43869b" strokeWidth="3" />
        <path d="M36 39q0-12 12-14" fill="none" stroke="#e9ffff" strokeWidth="4" strokeLinecap="round" />
        <path d="M35 67h12" stroke="#c95638" strokeWidth="6" />
        <path d="M53 67h12" stroke="#43869b" strokeWidth="6" />
      </g>
      <g id="whiteboard">
        <rect x="8" y="21" width="84" height="55" rx="5" fill="#fffef9" stroke="#68827a" strokeWidth="4" />
        <path d="M19 34h28m-28 9h17m-17 9h23m9 7 10-14 8 6 12-18" fill="none" stroke="#337b73" strokeWidth="3" />
        <path d="M17 76h66" stroke="#9faea2" strokeWidth="7" />
        <path d="M53 71h16" stroke="#d76440" strokeWidth="4" />
      </g>
      <g id="rug">
        {[12, 88].map((x) => <path key={x} d={`M${x} 25v50`} stroke="#bb804c" strokeWidth="10" strokeDasharray="3 3" />)}
        <rect x="15" y="21" width="70" height="58" rx="3" fill="#ba583a" />
        <path d="M21 27h58v46H21zM24 50l26-19 26 19-26 19z" fill="none" stroke="#f6c789" strokeWidth="3" />
        <path d="M37 50l13-10 13 10-13 10z" fill="#ffe0a9" />
      </g>
    </>
  )
}
