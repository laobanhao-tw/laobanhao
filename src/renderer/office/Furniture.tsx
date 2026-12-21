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
    </>
  )
}
