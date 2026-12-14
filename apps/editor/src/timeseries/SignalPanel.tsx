import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { brand } from "../../../../brand.ts";
import { PanelResize } from "../shell/PanelResize.tsx";
import { i18n } from "../i18n.ts";

// Viewer tabs stay mounted. Share changes within the window as well as across reloads.
export function useSignalPreference(name?: string) {
  const key = name && brand.storagePrefix + ".signals." + name;
  function read() {
    try { return key ? localStorage.getItem(key) ?? "" : ""; }
    catch { return ""; }
  }
  const [value, setValue] = useState(read);
  useEffect(() => {
    if (!key) return;
    const receive = (event: Event) => setValue((event as CustomEvent<string>).detail);
    window.addEventListener(key, receive);
    return () => window.removeEventListener(key, receive);
  }, [key]);
  function remember(next: string) {
    if (!key) return setValue(next);
    window.dispatchEvent(new CustomEvent(key, { detail: next }));
    try {
      if (next) localStorage.setItem(key, next);
      else localStorage.removeItem(key);
    } catch { /* Keep the current window usable. */ }
  }
  return [value, remember] as const;
}

export function SignalPanel({ open, children }: { open: boolean; children: ReactNode }) {
  const panel = useRef<HTMLElement>(null);
  const [saved, remember] = useSignalPreference("width");
  const [available, setAvailable] = useState(0);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setAvailable(entry.contentRect.width));
    observer.observe(panel.current!.parentElement!);
    return () => observer.disconnect();
  }, []);
  const min = 168;
  const max = Math.max(min, Math.min(560, available - 400));
  const width = Number(saved);
  const basis = width >= min && width <= 560 ? Math.min(max, width) : undefined;
  return (
    <aside ref={panel} hidden={!open} style={{ flexBasis: basis }}>
      {children}
      {open && max > min && (
        <PanelResize label={i18n.t("Signal panel width")} side="left" min={min} max={max} preview
          onWidth={value => remember(String(value))} onReset={() => remember("")} />
      )}
    </aside>
  );
}
