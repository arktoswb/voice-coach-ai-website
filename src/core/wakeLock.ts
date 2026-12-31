/** Keeps the screen on, where the browser can, until the returned function is called. */
export function keepScreenOn(): () => void {
  let released = false;
  let lock: WakeLockSentinel | null = null;
  // The browser drops the lock with every hide of the page, so it is taken again after one.
  const take = async () => {
    if (released || document.visibilityState !== "visible" || !("wakeLock" in navigator)) return;
    try {
      lock = await navigator.wakeLock.request("screen");
      if (released) void lock.release();
    } catch {
      // Refused, as on a low battery: the screen turns off as it always does.
    }
  };
  const onShow = () => void take();
  document.addEventListener("visibilitychange", onShow);
  void take();
  return () => {
    released = true;
    document.removeEventListener("visibilitychange", onShow);
    void lock?.release().catch(() => undefined);
  };
}
