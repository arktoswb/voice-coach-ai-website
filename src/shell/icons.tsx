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

export const ChevronUpIcon = () => (
  <svg {...base}>
    <path d="M6 14l6-6 6 6" />
  </svg>
);

export const ChevronDownIcon = () => (
  <svg {...base}>
    <path d="M6 10l6 6 6-6" />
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

export const BackIcon = () => (
  <svg {...base}>
    <path d="M14 6l-6 6 6 6" />
  </svg>
);

export const ListIcon = () => (
  <svg {...base}>
    <path d="M9 7h11M9 12h11M9 17h11M4 7h1M4 12h1M4 17h1" />
  </svg>
);

export const ClockIcon = () => (
  <svg {...base}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </svg>
);

// A light bulb.
export const IdeaIcon = () => (
  <svg {...base}>
    <path d="M9 17c0-2.5-3-3.5-3-7.5a6 6 0 0 1 12 0c0 4-3 5-3 7.5zM10 20.5h4" />
  </svg>
);

export const MailIcon = () => (
  <svg {...base}>
    <path d="M4 6h16v12H4zM4 7l8 6 8-6" />
  </svg>
);

export const LogoutIcon = () => (
  <svg {...base}>
    <path d="M14 4H6v16h8M11 12h9M17 9l3 3-3 3" />
  </svg>
);

export const EditIcon = () => (
  <svg {...base}>
    <path d="M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4" />
  </svg>
);

export const ImageIcon = () => (
  <svg {...base}>
    <path d="M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4" />
    <circle cx="15" cy="9" r="1.2" />
  </svg>
);

export const VideoIcon = () => (
  <svg {...base}>
    <path d="M3 6h12v12H3zM15 10.5l6-3.5v10l-6-3.5" />
  </svg>
);

export const DeleteIcon = () => (
  <svg {...base}>
    <path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v5M14 11v5" />
  </svg>
);

export const PlayIcon = () => (
  <svg {...base}>
    <path d="M8 5l11 7-11 7z" />
  </svg>
);

export const StopIcon = () => (
  <svg {...base}>
    <path d="M7 7h10v10H7z" />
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

// The coach's transport buttons: filled, to be seen from across a room.
const filled = { ...base, fill: "currentColor", strokeWidth: 2 };

export const PlayGlyph = () => (
  <svg {...filled}>
    <path d="M7.5 5v14L19 12z" />
  </svg>
);

export const PauseGlyph = () => (
  <svg {...filled}>
    <path d="M7 5.5h2v13H7zM15 5.5h2v13h-2z" />
  </svg>
);

export const SkipGlyph = () => (
  <svg {...filled}>
    <path d="M5 6v12l9.5-6zM18 6v12" />
  </svg>
);

export const RepeatGlyph = () => (
  <svg {...base} strokeWidth={2.6}>
    <path d="M15.6 6.3a7.2 7.2 0 1 1-8.2.7" />
    <path d="M14.8 2.6l4.6 3.6-5.2 2z" fill="currentColor" strokeWidth={1} />
  </svg>
);

export const CheckGlyph = () => (
  <svg {...base} strokeWidth={2.9}>
    <path d="M5 12.5l5 5L19.5 7" />
  </svg>
);
