import { departments, isDepartment } from '../shared/departments'

export function DepartmentIcon({ department }: { department: string }) {
  if (!isDepartment(department)) return null
  const { color, path } = departments[department]
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      stroke={color}
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    >
      <path d={path} />
    </svg>
  )
}
