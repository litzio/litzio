import { useId, useLayoutEffect, useState, type RefObject } from "react";
import { Clock, Globe, Search, Star } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { webAddress, withoutCredentials } from "../../shared/web-tab.ts";
import type { WebLibrary } from "../preferences.ts";
import { FieldError } from "../ui/primitives.tsx";
import { WebRow } from "./WebStart.tsx";
import { webSuggestions } from "./web-library.ts";

export function WebAddress({ input, url, library, navigate }: {
  input: RefObject<HTMLInputElement | null>; url: string; library: WebLibrary; navigate(url: string): void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [draft, setDraft] = useState<string>();
  const [invalid, setInvalid] = useState<"file" | "invalid">();
  const [selected, select] = useState<number>();
  const target = webAddress(draft ?? url);
  const hits = selected !== undefined && draft && "url" in target ? webSuggestions(library, draft) : [];
  const current = Math.min(selected ?? 0, hits.length);
  const active = hits.length ? id + "-" + current : undefined;
  useLayoutEffect(() => {
    if (active) document.getElementById(active)?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const choose = (index: number) => {
    select(undefined);
    if (target.kind === "empty") return;
    if (!("url" in target)) { setInvalid(target.kind); return; }
    setDraft(undefined);
    setInvalid(undefined);
    navigate(hits[index - 1]?.url ?? target.url);
  };
  const search = target.kind === "search";
  return <>
    <div className="web-address">
      <Input ref={input} role="combobox" aria-expanded={!!hits.length} aria-autocomplete="list"
        aria-controls={hits.length ? id : undefined} aria-activedescendant={active}
        aria-label={t("Search or enter a web address")} placeholder={t("Search Google or enter a web address")}
        autoComplete="off" spellCheck={false} value={draft ?? url} onFocus={event => event.currentTarget.select()}
        onBlur={() => { select(undefined); if (!draft?.trim()) setDraft(undefined); }}
        aria-invalid={!!invalid} aria-describedby={invalid ? id + "-error" : undefined}
        onChange={event => {
          setDraft((event.nativeEvent as InputEvent).isComposing ? event.target.value : withoutCredentials(event.target.value));
          setInvalid(undefined);
          select(0);
        }}
        onCompositionEnd={event => setDraft(withoutCredentials(event.currentTarget.value))}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === "Escape") {
            if (hits.length) { event.preventDefault(); event.stopPropagation(); select(undefined); }
            else { setDraft(undefined); setInvalid(undefined); select(undefined); }
          } else if (hits.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            select((current + (event.key === "ArrowDown" ? 1 : hits.length)) % (hits.length + 1));
          } else if (event.key === "Enter") {
            event.preventDefault();
            choose(current);
          }
        }} />
      {!!hits.length && <div className="web-suggestions z-50" role="listbox" id={id} onMouseDown={event => event.preventDefault()}>
        {[undefined, ...hits].map((entry, index) =>
          <Button variant="ghost" role="option" key={entry?.url ?? ""} id={id + "-" + index} tabIndex={-1}
            className="web-link" aria-selected={current === index} onClick={() => choose(index)}>
            {entry ? <>
              <WebRow entry={entry} icons={library.icons} />
              {library.favorites.includes(entry) ? <Star aria-label={t("Favorites")} /> : <Clock aria-label={t("Recent visits")} />}
            </> : <>
              {search ? <Search /> : <Globe />}
              <span className="type-body truncate">{draft}</span>
              <span className="type-helper truncate">{search ? t("Search Google") : t("Open web page")}</span>
            </>}
          </Button>)}
      </div>}
    </div>
    {invalid && <FieldError id={id + "-error"} side="top">{t(invalid === "file"
      ? "Local paths cannot be opened or searched in a web tab." : "This address cannot be opened.")}</FieldError>}
  </>;
}
