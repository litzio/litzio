import type { ReactNode } from "react";
import type { ScreenLayoutBack } from "@litzio/plugin-sdk";
import { ScreenBack } from "../components/ui/screen-parts.tsx";

export const settingsCategoryTitleId = (category: string) => `settings-category-${category}`;

/** The one title of the settings content. A screen one step in shows its own title after the way back, not its category's. */
export function SettingsCategoryHeader({ category, title, back, details, actions }: {
  category: string; title: ReactNode; back?: ScreenLayoutBack; details?: ReactNode; actions?: ReactNode;
}) {
  return <header className="settings-category-header">
    <div className="settings-category-title">
      {back ? <ScreenBack {...back} /> : null}
      <h2 id={settingsCategoryTitleId(category)}>{title}</h2>
      {details ? <span className="type-helper">{details}</span> : null}
      {actions ? <div className="settings-category-actions">{actions}</div> : null}
    </div>
  </header>;
}
