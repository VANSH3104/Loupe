interface LayoutIconProps {
  active?: boolean;
  className?: string;
}

export function ToggleLeftSidebarIcon({ active = true, className = "w-4 h-4" }: LayoutIconProps) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.25">
      <rect x="1.5" y="2" width="13" height="12" rx="2" />
      <path d="M5.5 2v12" />
      {active && (
        <path
          d="M1.5 4a2 2 0 012-2H5.5v12H3.5a2 2 0 01-2-2V4z"
          fill="currentColor"
          fillOpacity="0.35"
        />
      )}
    </svg>
  );
}

export function ToggleTimelineIcon({ active = true, className = "w-4 h-4" }: LayoutIconProps) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.25">
      <rect x="1.5" y="2" width="13" height="12" rx="2" />
      <path d="M1.5 10h13" />
      {active && (
        <path
          d="M1.5 10h13v2a2 2 0 01-2 2h-9a2 2 0 01-2-2v-2z"
          fill="currentColor"
          fillOpacity="0.35"
        />
      )}
    </svg>
  );
}

export function ToggleRightSidebarIcon({ active = true, className = "w-4 h-4" }: LayoutIconProps) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.25">
      <rect x="1.5" y="2" width="13" height="12" rx="2" />
      <path d="M10.5 2v12" />
      {active && (
        <path
          d="M10.5 2h2a2 2 0 012 2v8a2 2 0 01-2 2h-2V2z"
          fill="currentColor"
          fillOpacity="0.35"
        />
      )}
    </svg>
  );
}

export function ToggleFullHeightSidebarIcon({ active = false, className = "w-4 h-4" }: LayoutIconProps) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.25">
      <rect x="1.5" y="2" width="13" height="12" rx="2" />
      {/* Left sidebar spanning 100% full height */}
      <path d="M5.5 2v12" />
      {/* Bottom timeline line that starts AFTER the left sidebar */}
      <path d="M5.5 10h9" />
      {active && (
        <path
          d="M1.5 4a2 2 0 012-2H5.5v12H3.5a2 2 0 01-2-2V4z"
          fill="currentColor"
          fillOpacity="0.4"
        />
      )}
    </svg>
  );
}
