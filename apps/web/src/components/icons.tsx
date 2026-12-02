// Inline SVG, no icon library (DESIGN-BRIEF §4). Decorative: callers put the meaning in text.
const base = {
  width: '1em',
  height: '1em',
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
  focusable: false,
} as const;

export const Check = ({ className = '' }: { className?: string }) => (
  <svg {...base} className={`inline-block shrink-0 ${className}`}>
    <path d="M3 8.5l3.2 3L13 4.5" />
  </svg>
);

export const Cross = ({ className = '' }: { className?: string }) => (
  <svg {...base} className={`inline-block shrink-0 ${className}`}>
    <path d="M4 4l8 8M12 4l-8 8" />
  </svg>
);

export const Alert = ({ className = '' }: { className?: string }) => (
  <svg {...base} className={`inline-block shrink-0 ${className}`}>
    <path d="M8 2.5l6 11H2z" />
    <path d="M8 6.5v3M8 11.6v.1" />
  </svg>
);
