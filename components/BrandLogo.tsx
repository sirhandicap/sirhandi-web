export function BrandLogo() {
  return (
    <svg
      width="34"
      height="34"
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0"
      aria-label="Sir Handicap Logo"
    >
      <path
        d="M18 2L31 7.5V17.5C31 25.5 25.3 31.2 18 34C10.7 31.2 5 25.5 5 17.5V7.5L18 2Z"
        fill="#101520"
        stroke="url(#sh_gold)"
        strokeWidth="1.5"
      />
      <path
        d="M18 8L20.2 19.5L18 27L15.8 19.5L18 8Z"
        fill="url(#sh_silver)"
      />
      <path
        d="M13 19.5H23"
        stroke="url(#sh_gold)"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <circle cx="18" cy="28.5" r="1.3" fill="#D4AF37" />
      <defs>
        <linearGradient id="sh_gold" x1="5" y1="2" x2="31" y2="34" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F3DA83" />
          <stop offset="1" stopColor="#9E7C22" />
        </linearGradient>
        <linearGradient id="sh_silver" x1="15.8" y1="8" x2="20.2" y2="27" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F1F5F9" />
          <stop offset="1" stopColor="#94A3B8" />
        </linearGradient>
      </defs>
    </svg>
  );
}
