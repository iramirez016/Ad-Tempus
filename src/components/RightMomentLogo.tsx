import React from 'react'

export default function RightMomentLogo({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="48" height="48" rx="11" fill="#11110f" />
      <circle cx="24" cy="24" r="20" fill="none" stroke="#dfb74f" strokeWidth="2.2" />
      <path
        d="M24 7v3M41 24h-3M24 41v-3M7 24h3"
        stroke="#dfb74f"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M19 15v18l15-9-15-9Z"
        fill="#dfb74f"
        fillOpacity=".16"
        stroke="#dfb74f"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path
        d="M19 15v9h15"
        fill="none"
        stroke="#dfb74f"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="19" cy="24" r="2" fill="#dfb74f" />
    </svg>
  )
}
