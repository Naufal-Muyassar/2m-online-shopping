import { useEffect, useState } from "react";

const SHOW_AFTER_MS = 4_000;

/**
 * Render it while a request is pending. The free-tier API sleeps when idle and needs up to a minute to answer the first
 * request; without this the wait looks like a broken page.
 */
export function WakingNotice() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SHOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!slow) return null;
  return (
    <p role="status" className="notice animate-rise">
      Server sedang bangun, tunggu sebentar. Biasanya kurang dari satu menit.
    </p>
  );
}
