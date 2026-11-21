export function PanelCollapseLeftIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2.5" y="2" width="3.5" height="12" rx="1" />
      <path d="M13.5 8H8" />
      <path d="M10.5 5.5L8 8l2.5 2.5" />
    </svg>
  );
}

export function PanelExpandLeftIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2.5" y="2" width="3.5" height="12" rx="1" />
      <path d="M8 8h5.5" />
      <path d="M11 5.5L13.5 8 11 10.5" />
    </svg>
  );
}

export function PanelCollapseRightIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="10" y="2" width="3.5" height="12" rx="1" />
      <path d="M2.5 8H8" />
      <path d="M5.5 5.5L8 8l-2.5 2.5" />
    </svg>
  );
}

export function PanelExpandRightIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="10" y="2" width="3.5" height="12" rx="1" />
      <path d="M8 8H2.5" />
      <path d="M5 5.5L2.5 8 5 10.5" />
    </svg>
  );
}
