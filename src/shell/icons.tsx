// Line icons drawn in currentColor, so they take the theme from the text around them.

const base = {
  width: 24,
  height: 24,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

export const MenuIcon = () => (
  <svg {...base}>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </svg>
);

export const CloseIcon = () => (
  <svg {...base}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

export const ChevronRightIcon = () => (
  <svg {...base}>
    <path d="M10 6l6 6-6 6" />
  </svg>
);

// A circle half filled, as the mobile app's theme icon.
export const ThemeIcon = () => (
  <svg {...base}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" />
  </svg>
);

export const DocumentIcon = () => (
  <svg {...base}>
    <path d="M7 3h7l4 4v14H7z" />
    <path d="M14 3v4h4M10 12h5M10 16h5" />
  </svg>
);

export const PreviousIcon = () => (
  <svg {...base}>
    <path d="M7 6v12M18 6l-8 6 8 6z" />
  </svg>
);

export const NextIcon = () => (
  <svg {...base}>
    <path d="M17 6v12M6 6l8 6-8 6z" />
  </svg>
);
