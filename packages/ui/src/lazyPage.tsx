import { lazy, useState, type ComponentType } from "react";

type Load<P> = () => Promise<ComponentType<P>>;

const pending = new Set<() => Promise<unknown>>();
const RELOAD_KEY = "2m.chunk_reload";

// After a deploy the old page files are gone. One reload fetches the new app at the address the user asked for; a
// second failure within a minute is a real outage, so it goes to the error boundary.
function recover(error: unknown): Promise<never> {
  const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
  if (Date.now() - last < 60_000) throw error;
  sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  window.location.reload();
  return new Promise(() => {});
}

// A page in its own file. Once that file is here (see `preloadPages`) the page renders in the same frame as the click,
// without passing through the Suspense fallback.
export function lazyPage<P extends object = object>(load: Load<P>): ComponentType<P> & { preload: () => Promise<unknown> } {
  let ready: ComponentType<P> | null = null;
  const fetchPage = async () => {
    ready = await load();
    pending.delete(fetchPage);
    return ready;
  };
  const Late = lazy(async () => ({ default: await fetchPage().catch(recover) }));
  pending.add(fetchPage);

  function Page(props: P) {
    // Chosen once per visit: swapping the component type later would remount the page and drop its state.
    const [Current] = useState<ComponentType<P>>(() => ready ?? (Late as unknown as ComponentType<P>));
    return <Current {...props} />;
  }
  return Object.assign(Page, { preload: () => fetchPage().catch(() => undefined) });
}

// Fetches the remaining pages one by one while the browser is idle. Not on a data-saver connection.
export function preloadPages() {
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 300));
  const next = () => {
    const [load] = pending;
    if (!load) return;
    pending.delete(load);
    // A failure here is silent: opening the page tries again.
    void load()
      .catch(() => undefined)
      .then(() => idle(next));
  };
  idle(next);
}
