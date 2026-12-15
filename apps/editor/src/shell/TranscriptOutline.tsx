import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip.tsx";
import type { AssistantConversation } from "../../shared/assistant.ts";
import { i18n } from "../i18n.ts";

export function outlineRanges(messages: number, capacity: number) {
  const count = messages < 2 ? 0 : Math.min(messages, capacity);
  const boundary = (index: number) => Math.floor(index * messages / count);
  return Array.from({ length: count }, (_, index) => {
    const start = boundary(index);
    return { start, more: boundary(index + 1) - start - 1 };
  });
}

export function currentOutlineTick(tops: number[], scrollTop: number) {
  // scrollTop can round a fractional message position down to the nearest pixel.
  return Math.max(0, tops.findLastIndex(top => top <= scrollTop + 1));
}

type Tick = { target: HTMLElement; label: string; more: number };

export function TranscriptOutline({ turns, transcript, content, readPosition }: {
  turns: AssistantConversation["turns"];
  transcript: RefObject<HTMLDivElement | null>; content: RefObject<HTMLDivElement | null>;
  readPosition(): void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [ticks, setTicks] = useState<Tick[]>([]);
  const [current, setCurrent] = useState(0);
  const [stop, setStop] = useState(0);

  useLayoutEffect(() => {
    const bar = rail.current, viewport = transcript.current, column = content.current;
    if (!bar || !viewport || !column) return;
    let tops: number[] = [];
    const track = () => setCurrent(currentOutlineTick(tops, viewport.scrollTop));
    const measure = () => {
      const rect = bar.getBoundingClientRect();
      const fits = rect.right <= column.getBoundingClientRect().left;
      const capacity = fits ? Math.floor(rect.height / parseFloat(getComputedStyle(bar).gridAutoRows)) : 0;
      const messages = capacity ? column.querySelectorAll<HTMLElement>("[data-outline-message]") : [];
      const next = outlineRanges(messages.length, capacity).map(({ start, more }) => {
        const target = messages[start]!;
        const label = target.dataset.outlineMessage || target.querySelector(".assistant-reference")?.textContent || i18n.t("Your message");
        return { target, label, more };
      });
      const origin = viewport.getBoundingClientRect().top - viewport.scrollTop;
      tops = next.map(tick => tick.target.getBoundingClientRect().top - origin);
      setTicks(next);
      track();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    observer.observe(viewport);
    observer.observe(column);
    viewport.addEventListener("scroll", track);
    return () => { observer.disconnect(); viewport.removeEventListener("scroll", track); };
  }, [turns, transcript, content]);

  const jump = (target: HTMLElement) => {
    const viewport = transcript.current!, column = content.current!;
    const top = target.getBoundingClientRect().top;
    // Changing the range can clamp scrollTop, so resolve the destination first.
    const destination = viewport.scrollTop + top - viewport.getBoundingClientRect().top;
    // Even the last short reply needs enough scroll range to put its prompt at the top.
    // The viewport's bottom padding leaves the reader just short of following.
    column.style.minHeight = `${top - column.getBoundingClientRect().top + viewport.clientHeight}px`;
    viewport.scrollTop = destination;
    readPosition();
  };

  return <div ref={rail} className="assistant-outline" role={ticks.length ? "toolbar" : undefined}
    aria-orientation={ticks.length ? "vertical" : undefined} aria-label={ticks.length ? i18n.t("Your messages") : undefined}
    onKeyDown={event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const buttons = event.currentTarget.querySelectorAll("button");
      const index = Array.from(buttons).indexOf(event.target as HTMLButtonElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
        : event.key === "ArrowUp" ? (index + buttons.length - 1) % buttons.length
        : event.key === "ArrowDown" ? (index + 1) % buttons.length : undefined;
      if (next === undefined) return;
      event.preventDefault();
      buttons[next]?.focus();
    }}>
    {ticks.map(({ target, label, more }, index) => <Tooltip key={index}>
      <TooltipTrigger render={<Button variant="ghost" size="icon" aria-label={label}
        aria-current={current === index ? "location" : undefined} tabIndex={index === Math.min(stop, ticks.length - 1) ? 0 : -1}
        onFocus={() => setStop(index)} onClick={() => jump(target)} />} />
      <TooltipContent side="right"><span className="truncate">{label}</span>
        {more > 0 && <span className="shrink-0">{i18n.t("and {{n}} more", { n: more })}</span>}
      </TooltipContent>
    </Tooltip>)}
  </div>;
}
