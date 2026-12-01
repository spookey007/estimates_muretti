import { motion } from "framer-motion";
import type { ReactNode } from "react";

export type IconName =
  | "eye" | "eyeOff" | "lock" | "unlock" | "undo" | "redo" | "upload" | "spark"
  | "fitWidth" | "fitPage" | "zoomIn" | "zoomOut" | "panels" | "list" | "rotate" | "vertex"
  | "chevronLeft" | "chevronRight" | "trash" | "plus" | "pencil" | "copy" | "check" | "x"
  | "folder" | "image" | "ruler" | "pen" | "mouse" | "hand" | "scan" | "split"
  | "type" | "highlight" | "message" | "arrow" | "line" | "square" | "circle" | "cloud"
  | "hexagon" | "link" | "frame" | "map" | "pin" | "group" | "note" | "download"
  | "print" | "bids" | "sheet" | "table" | "layers" | "open";

export function Icon({ name, className = "h-4 w-4" }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {GLYPH[name]}
    </svg>
  );
}

export function IconButton({
  label,
  onClick,
  active,
  name,
  danger,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  name: IconName;
  danger?: boolean;
}) {
  return (
    <motion.button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      whileHover={{ y: -1, scale: 1.06 }}
      whileTap={{ scale: 0.94 }}
      transition={{ duration: 0.12 }}
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${
        active ? "bg-[#1e4d7b] text-white" : danger ? "text-[#9f1239] hover:bg-[#fff1f2]" : "text-[#334155] hover:bg-white"
      }`}
    >
      <Icon name={name} />
    </motion.button>
  );
}

const GLYPH: Record<IconName, ReactNode> = {
  eye: <><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z" /><circle cx="12" cy="12" r="2.5" /></>,
  eyeOff: <><path d="M3 3l18 18" /><path d="M10.6 6.2A10 10 0 0 1 12 6c6.5 0 10 6 10 6a18 18 0 0 1-3.2 3.8" /><path d="M6.1 6.8C3.5 8.6 2 12 2 12s3.5 6 10 6c1.3 0 2.5-.2 3.6-.6" /><path d="M9.9 9.9a2.5 2.5 0 0 0 3.2 3.2" /></>,
  lock: <><rect x="5" y="11" width="14" height="9" rx="1.5" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  unlock: <><rect x="5" y="11" width="14" height="9" rx="1.5" /><path d="M8 11V8a4 4 0 0 1 7.5-2" /></>,
  undo: <path d="M8 8H4v4M4.6 8.6A8 8 0 1 1 6 17.5" />,
  redo: <path d="M16 8h4v4M19.4 8.6A8 8 0 1 0 18 17.5" />,
  upload: <><path d="M12 16V5" /><path d="M8 8l4-4 4 4" /><path d="M5 19h14" /></>,
  spark: <path d="M12 3l1.4 4.6L18 9l-4.6 1.4L12 15l-1.4-4.6L6 9l4.6-1.4L12 3zM18 14l.7 2.3L21 17l-2.3.7L18 20l-.7-2.3L15 17l2.3-.7L18 14z" />,
  fitWidth: <><path d="M4 8v8M20 8v8M8 12H4M16 12h4M10 9l-2 3 2 3M14 9l2 3-2 3" /></>,
  fitPage: <><rect x="5" y="4" width="14" height="16" rx="1" /><path d="M9 8h6M9 12h6M9 16h4" /></>,
  zoomIn: <><circle cx="11" cy="11" r="6" /><path d="M20 20l-3.5-3.5M11 8v6M8 11h6" /></>,
  zoomOut: <><circle cx="11" cy="11" r="6" /><path d="M20 20l-3.5-3.5M8 11h6" /></>,
  panels: <><rect x="3" y="4" width="18" height="16" rx="1.5" /><path d="M9 4v16" /></>,
  list: <path d="M8 7h12M8 12h12M8 17h12M4 7h.01M4 12h.01M4 17h.01" />,
  rotate: <><path d="M20 12a8 8 0 1 1-2.3-5.7" /><path d="M20 4v5h-5" /></>,
  vertex: <><path d="M5 19L12 5l7 14" /><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" /></>,
  chevronLeft: <path d="M14 6l-6 6 6 6" />,
  chevronRight: <path d="M10 6l6 6-6 6" />,
  trash: <><path d="M4 7h16" /><path d="M9 7V5h6v2" /><path d="M7 7l1 13h8l1-13" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  pencil: <path d="M4 20l4.2-1.1L19 8.1 15.9 5 5.1 15.8 4 20z" />,
  copy: <><rect x="8" y="8" width="11" height="11" rx="1.5" /><path d="M5 15V5.5A1.5 1.5 0 0 1 6.5 4H15" /></>,
  check: <path d="M5 12.5l4.2 4.2L19 7" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  folder: <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5v-10z" />,
  image: <><rect x="4" y="5" width="16" height="14" rx="1.5" /><circle cx="9" cy="10" r="1.4" /><path d="M7 17l4-4 3 3 2-2 3 3" /></>,
  ruler: <path d="M4 16l8-8 8 8M8 12l1.2 1.2M11 9l1.2 1.2M14 6l1.2 1.2" />,
  pen: <path d="M4 20l3.2-.8L19 7.4 16.6 5 4.8 16.8 4 20z" />,
  mouse: <><rect x="7" y="3" width="10" height="16" rx="5" /><path d="M12 7v3" /></>,
  hand: <path d="M8 11V6.5a1.5 1.5 0 0 1 3 0V11M11 10V5.5a1.5 1.5 0 0 1 3 0V11M14 10.5V7a1.5 1.5 0 0 1 3 0v7.5c0 3-2 5.5-5.2 5.5H10c-2.2 0-4-1.4-4-3.6V13" />,
  scan: <><path d="M4 8V5h3M16 5h3v3M20 16v3h-3M8 19H5v-3" /><circle cx="12" cy="12" r="2.5" /></>,
  split: <path d="M5 5l14 14M14 5h5v5M5 14v5h5" />,
  type: <path d="M5 6h14M12 6v13M9 19h6" />,
  highlight: <path d="M5 16l8-8 4 4-8 8H5v-4zM13 8l3-3 4 4-3 3" />,
  message: <path d="M5 6h14v9H8l-3 3V6z" />,
  arrow: <path d="M5 19L19 5M19 5H9M19 5v10" />,
  line: <path d="M5 19L19 5" />,
  square: <rect x="5" y="5" width="14" height="14" rx="1.5" />,
  circle: <circle cx="12" cy="12" r="7" />,
  cloud: <path d="M7 17h10a4 4 0 0 0 .4-8 5 5 0 0 0-9.6-1A3.5 3.5 0 0 0 7 17z" />,
  hexagon: <path d="M8 4h8l4 8-4 8H8L4 12 8 4z" />,
  link: <path d="M10 13a4 4 0 0 0 6 0l2-2a4 4 0 0 0-6-6l-1 1M14 11a4 4 0 0 0-6 0l-2 2a4 4 0 0 0 6 6l1-1" />,
  frame: <><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4" /></>,
  map: <><path d="M9 5l-5 2v12l5-2 6 2 5-2V5l-5 2-6-2z" /><path d="M9 5v12M15 7v12" /></>,
  pin: <><path d="M12 21s6-5.2 6-10a6 6 0 1 0-12 0c0 4.8 6 10 6 10z" /><circle cx="12" cy="11" r="1.6" /></>,
  group: <><rect x="3" y="7" width="10" height="10" rx="1" /><rect x="11" y="3" width="10" height="10" rx="1" /></>,
  note: <path d="M6 4h8l4 4v12H6V4zM14 4v4h4" />,
  download: <><path d="M12 5v11" /><path d="M8 12l4 4 4-4" /><path d="M5 19h14" /></>,
  print: <><path d="M7 8V4h10v4" /><rect x="5" y="8" width="14" height="8" rx="1" /><path d="M8 16h8v4H8z" /></>,
  bids: <><path d="M4 6h16M4 12h16M4 18h10" /></>,
  open: <><path d="M14 4h6v6" /><path d="M20 4l-7 7" /><path d="M5 8.5V19h11" /><path d="M5 13V8.5h6" /></>,
  sheet: <path d="M7 3h7l5 5v13H7V3zM14 3v5h5" />,
  table: <><rect x="4" y="5" width="16" height="14" rx="1" /><path d="M4 10h16M10 10v9" /></>,
  layers: <path d="M12 4l8 4-8 4-8-4 8-4zM4 12l8 4 8-4M4 16l8 4 8-4" />,
};
