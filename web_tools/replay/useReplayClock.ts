import { useCallback, useEffect, useRef, useState } from "react";

/** A playback position in ms that runs at a speed while playing, and stops at the end. */
export function useReplayClock(duration: number, speed: number) {
  const [position, setPositionState] = useState(0);
  const [playing, setPlaying] = useState(false);
  // The frame loop reads and writes the position here, so it never waits on a render.
  const positionRef = useRef(0);
  const speedRef = useRef(speed);
  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  const setPosition = useCallback(
    (to: number) => {
      positionRef.current = Math.max(0, Math.min(duration, to));
      setPositionState(positionRef.current);
    },
    [duration],
  );

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const next = Math.min(duration, positionRef.current + (now - last) * speedRef.current);
      last = now;
      positionRef.current = next;
      setPositionState(next);
      if (next >= duration) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, duration]);

  return {
    position,
    playing,
    seek: setPosition,
    toggle: () => {
      // Play from the start again once at the end.
      if (!playing && positionRef.current >= duration) setPosition(0);
      setPlaying(!playing);
    },
    pause: () => setPlaying(false),
  };
}
