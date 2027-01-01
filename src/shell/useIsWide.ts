import { useLayoutEffect, useState, type RefObject } from "react";

/**
 * Whether the element is at least this wide, for what a stylesheet cannot decide. It is
 * the app's frame that counts, not the window, so a replay has the layout the user had.
 */
export function useIsWide(ref: RefObject<HTMLElement | null>, minWidth: number): boolean {
  const [isWide, setIsWide] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current!;
    const measure = () => setIsWide(element.clientWidth >= minWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, minWidth]);
  return isWide;
}
