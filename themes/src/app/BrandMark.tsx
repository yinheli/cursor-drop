export function BrandMark({ className = '' }: { className?: string }) {
  return (
    <svg
      className={'brand-mark' + (className ? ' ' + className : '')}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M9.4 6.6h8.2M13.5 6.6v18.8M9.4 25.4h8.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.65"
        strokeLinecap="round"
      />
      <circle className="brand-dot" cx="23.9" cy="22.3" r="3.2" />
    </svg>
  );
}
