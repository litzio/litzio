import { createElement, useSyncExternalStore } from "react";
import {
  LayoutDashboard,
  Table,
  ChartColumn,
  FileText,
  Folder,
  createLucideIcon,
  type LucideIcon,
  type LucideProps,
} from "lucide-react";

const bundled = new Map<string, LucideIcon>(Object.entries({ LayoutDashboard, Table, ChartColumn, FileText, Folder }));

// Every other Lucide shape is in one separate chunk, read once when a drawn icon first needs it.
let library: typeof import("virtual:lucide-shapes") | undefined;
let loading: Promise<void> | undefined;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  loading ??= import("virtual:lucide-shapes").then(
    module => { library = module; for (const notify of listeners) notify(); },
    // The default icon stays. The next icon drawn reads the chunk again.
    () => { loading = undefined; },
  );
  return () => { listeners.delete(listener); };
}
const current = () => library;

function libraryIcon({ shapes, aliases }: NonNullable<typeof library>, name: string): LucideIcon | undefined {
  const shape = Object.hasOwn(aliases, name) ? aliases[name]! : name;
  if (!Object.hasOwn(shapes, shape)) return undefined;
  // The chunk leaves out the React keys.
  return createLucideIcon(shape, shapes[shape]!.map(([tag, attributes], key) => [tag, { ...attributes, key }]));
}

/** One component per name and default, so a redraw keeps the drawn icon. */
const deferred = new Map<string, LucideIcon>();
function iconFor(name: string, fallback: LucideIcon): LucideIcon {
  const ready = bundled.get(name);
  if (ready) return ready;
  const key = `${fallback.displayName}:${name}`;
  let icon = deferred.get(key);
  if (!icon) {
    let resolved: LucideIcon | undefined;
    const DeferredIcon = (props: LucideProps) => {
      const loaded = useSyncExternalStore(subscribe, current, current);
      if (loaded) resolved ??= libraryIcon(loaded, name) ?? fallback;
      return createElement(resolved ?? fallback, props);
    };
    icon = DeferredIcon as unknown as LucideIcon;
    deferred.set(key, icon);
  }
  return icon;
}

/** Icon a plugin declares for itself or a screen: any Lucide name. */
export const viewScreenIcon = (name: string) => iconFor(name, LayoutDashboard);

/** Icon a plugin declares for a file action: any Lucide name. */
export const viewFileActionIcon = (name: string) => iconFor(name, FileText);
