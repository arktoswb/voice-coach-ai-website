import { useEffect, useState } from "react";
import { config } from "../core/config";

// Keeps an overlay mounted while it animates closed. Opening needs no wait: the CSS
// animates in from @starting-style.
export function usePresence(open: boolean): boolean {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open || !mounted) return;
    const timer = setTimeout(() => setMounted(false), config["system/shell.json"].overlay_transition_ms);
    return () => clearTimeout(timer);
  }, [open, mounted]);
  return open || mounted;
}
