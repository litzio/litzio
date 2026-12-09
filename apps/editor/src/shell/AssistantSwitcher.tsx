// Spike #2339 only: two drafts of a one-click conversation switcher inside the Assistant panel.
// Synthetic data, no Host requests. Enabled in the dev server with `?assistantSwitcher=a|b` (optionally `&assistantConversations=8`).
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Status } from "@/components/ui/status.tsx";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip.tsx";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu.tsx";

export type SwitcherState = "waiting" | "failed" | "working" | "unread" | "quiet";
export type SwitcherConversation = { id: string; title: string; state: SwitcherState; gist: string; ask: string; answer?: string };
export type SwitcherDraft = "a" | "b";

const STATE_LABEL: Record<SwitcherState, string> = { waiting: "나를 기다림", failed: "실패", working: "작업 중", unread: "끝났고 안 봄", quiet: "" };

// Ordered by the last message the user sent, newest first. Archived conversations are never listed.
const BASE: SwitcherConversation[] = [
  { id: "c1", title: "시뮬레이션 결과 정리", state: "working", gist: "결과 표 세 개를 문서 끝에 정리하는 중",
    ask: "시뮬레이션 결과 파일 세 개를 읽고 조건별 결과를 표로 정리해 줘.", answer: "결과 파일 세 개를 읽었습니다. 조건별로 최대값과 평균을 모아 표로 정리하고 있습니다." },
  { id: "c2", title: "보고서 변환", state: "waiting", gist: "표 머리글을 두 줄로 둘까요, 한 줄로 합칠까요?",
    ask: "가져온 보고서를 리치오 문서로 바꾸고 표 서식을 원본과 맞춰 줘.", answer: "본문과 그림 번호는 원본과 맞췄습니다. 표 머리글 처리 방식을 정해 주세요." },
  { id: "c3", title: "참고 자료 조사: 지난 분기 시험 기록과 공개 자료를 비교해 차이 나는 항목과 근거를 정리하고 다음 회의 전에 확인할 목록까지 따로 만들기", state: "working", gist: "자료 12개 가운데 7개를 읽는 중",
    ask: "지난 분기 시험 기록과 공개 자료를 비교해서 차이 나는 항목을 정리해 줘.", answer: "공개 자료 목록을 모았고 하나씩 읽으며 차이를 표시하고 있습니다." },
  { id: "c4", title: "회의록 요약", state: "unread", gist: "결정 사항 네 가지와 담당을 문서 머리에 정리했습니다.",
    ask: "오늘 회의록에서 결정 사항과 할 일을 뽑아 줘.", answer: "결정 사항 네 가지와 담당을 문서 머리에 정리했습니다. 할 일은 표로 아래에 두었습니다." },
  { id: "c5", title: "표 서식 맞추기", state: "quiet", gist: "모든 표의 머리글과 숫자 열 정렬을 맞췄습니다.",
    ask: "이 문서의 표 서식을 하나로 맞춰 줘.", answer: "모든 표의 머리글과 숫자 열 정렬을 맞췄습니다." },
];
const MORE: SwitcherConversation[] = [
  { id: "c6", title: "용어 통일", state: "failed", gist: "공급자 연결이 끊겨 답을 받지 못했습니다.",
    ask: "문서 전체에서 같은 뜻의 용어를 하나로 통일해 줘." },
  { id: "c7", title: "그림 번호 다시 매기기", state: "quiet", gist: "그림 18개의 번호와 본문 참조를 다시 맞췄습니다.",
    ask: "그림 번호가 섞였어. 순서대로 다시 매겨 줘.", answer: "그림 18개의 번호와 본문 참조를 다시 맞췄습니다." },
  { id: "c8", title: "문서 구조 점검", state: "quiet", gist: "제목 단계가 건너뛴 곳 두 군데를 고쳤습니다.",
    ask: "제목 단계가 맞는지 점검해 줘.", answer: "제목 단계가 건너뛴 곳 두 군데를 고쳤습니다." },
];

export function switcherSetup(): { draft: SwitcherDraft; conversations: SwitcherConversation[] } | undefined {
  if (!import.meta.env.DEV) return undefined;
  const query = new URLSearchParams(window.location.search);
  let draft = query.get("assistantSwitcher"), count = query.get("assistantConversations");
  try { draft ??= localStorage.getItem("spike.assistantSwitcher"); count ??= localStorage.getItem("spike.assistantConversations"); } catch { /* query only */ }
  if (draft !== "a" && draft !== "b") return undefined;
  // Mixed order: the overflow set inserts the extra rows between existing ones by last-sent time.
  const conversations = count === "8" ? [BASE[0]!, MORE[0]!, BASE[1]!, BASE[2]!, BASE[3]!, MORE[1]!, BASE[4]!, MORE[2]!] : BASE;
  return { draft, conversations };
}

/** One indicator slot for every state, so titles start on the same line. Quiet keeps the slot empty. */
function Mark({ state }: { state: SwitcherState }) {
  if (state === "quiet") return <span className="assistant-switch-mark" aria-hidden="true" />;
  const tone = state === "waiting" ? "warning" : state === "failed" ? "error" : state === "working" ? "progress" : "neutral";
  return <span className="assistant-switch-mark" data-state={state}><Status variant="plain" tone={tone} label={<span className="sr-only">{STATE_LABEL[state]}</span>} /></span>;
}

function summary(conversations: SwitcherConversation[]) {
  const counts = (["waiting", "failed", "working", "unread"] as const).map(state => [state, conversations.filter(value => value.state === state).length] as const).filter(([, count]) => count);
  return counts.map(([state, count]) => `${STATE_LABEL[state]} ${count}`).join(" · ");
}

/** Draft A: a collapsible short list between the panel header and the transcript. */
export function SwitcherList({ conversations, selected, onSelect, onHistory }: { conversations: SwitcherConversation[]; selected: string | null; onSelect(id: string): void; onHistory(): void }) {
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem("spike.assistantSwitcherCollapsed") === "true"; } catch { return false; } });
  const rest = summary(conversations);
  const name = `대화 ${conversations.length}`;
  return <section className="assistant-switch-list" aria-label="대화 전환">
    <div className="assistant-switch-head">
      <Tooltip><TooltipTrigger render={<Button variant="ghost" size="sm" className="assistant-switch-toggle" aria-expanded={!collapsed} aria-controls="assistant-switch-rows" />}
        onClick={() => setCollapsed(value => !value)}>
        {collapsed ? <ChevronRight aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
        <span className="type-item-name">{name}</span>
        {collapsed && rest ? <span className="assistant-switch-summary type-helper">{rest}</span> : null}
      </TooltipTrigger><TooltipContent>{collapsed ? `대화 목록 펼치기${rest ? ` · ${rest}` : ""}` : "대화 목록 접기"}</TooltipContent></Tooltip>
      <Button variant="ghost" size="sm" className="assistant-switch-history" onClick={onHistory}>전체 기록</Button>
    </div>
    {collapsed ? null : <ul id="assistant-switch-rows" className="assistant-switch-rows">
      {conversations.map(value => <li key={value.id}>
        <Button variant="ghost" className="assistant-switch-row" aria-current={value.id === selected ? "true" : undefined} title={value.title} onClick={() => onSelect(value.id)}>
          <Mark state={value.state} />
          <span className="assistant-switch-title type-item-name">{value.title}</span>
          <span className="assistant-switch-gist type-helper">{value.gist}</span>
        </Button>
      </li>)}
    </ul>}
  </section>;
}

/** Draft B: a conversation tab row below the panel header, following the document tab row's overflow menu. */
export function SwitcherTabs({ conversations, selected, onSelect }: { conversations: SwitcherConversation[]; selected: string | null; onSelect(id: string): void }) {
  const row = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const reveal = (id: string | null) => {
    const list = row.current, item = list?.querySelector<HTMLElement>(`[data-conversation-id="${id}"]`);
    if (!list || !item) return;
    const bounds = list.getBoundingClientRect(), rect = item.getBoundingClientRect();
    if (rect.left < bounds.left) list.scrollLeft -= Math.ceil(bounds.left - rect.left);
    else if (rect.right > bounds.right) list.scrollLeft += Math.ceil(rect.right - bounds.right);
  };
  useLayoutEffect(() => {
    const list = row.current;
    if (!list) return;
    const measure = () => {
      if (!list.clientWidth) return;
      const bounds = list.getBoundingClientRect();
      const ids = [...list.querySelectorAll<HTMLElement>("[data-conversation-id]")].filter(item => {
        const rect = item.getBoundingClientRect();
        return rect.left < bounds.left - 1 || rect.right > bounds.right + 1;
      }).map(item => item.dataset.conversationId!);
      setHidden(previous => JSON.stringify(previous) === JSON.stringify(ids) ? previous : ids);
    };
    const observer = new ResizeObserver(() => { reveal(selected); measure(); });
    observer.observe(list);
    list.addEventListener("scroll", measure);
    reveal(selected); measure();
    return () => { observer.disconnect(); list.removeEventListener("scroll", measure); };
  }, [selected, conversations]);
  const tip = (value: SwitcherConversation): ReactNode => <span className="assistant-switch-tip">
    <strong>{value.title}</strong>
    <span>{[STATE_LABEL[value.state], value.gist].filter(Boolean).join(" · ")}</span>
  </span>;
  return <div className="document-tab-row assistant-switch-tabs">
    <div ref={row} className="document-tabs" role="tablist" aria-label="대화">
      {conversations.map((value, index) => <div className="document-tab" key={value.id} data-conversation-id={value.id} data-selected={value.id === selected} role="presentation">
        <Tooltip><TooltipTrigger render={<button type="button" role="tab" aria-selected={value.id === selected} tabIndex={value.id === selected || !selected && index === 0 ? 0 : -1}
          aria-label={[value.title, STATE_LABEL[value.state]].filter(Boolean).join(", ")}
          onClick={() => onSelect(value.id)}
          onKeyDown={event => {
            const next = event.key === "ArrowRight" ? (index + 1) % conversations.length : event.key === "ArrowLeft" ? (index + conversations.length - 1) % conversations.length
              : event.key === "Home" ? 0 : event.key === "End" ? conversations.length - 1 : null;
            if (next === null) return;
            event.preventDefault();
            onSelect(conversations[next]!.id);
            event.currentTarget.closest('[role="tablist"]')?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus({ preventScroll: true });
          }} />}>
          <Mark state={value.state} />
          <span className="document-tab-name"><span className="document-tab-file assistant-switch-tab-title">{value.title}</span></span>
        </TooltipTrigger><TooltipContent side="bottom">{tip(value)}</TooltipContent></Tooltip>
      </div>)}
    </div>
    {hidden.length > 0 ? <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="document-tabs-overflow" aria-label={`숨은 대화 ${hidden.length}개`} title={`숨은 대화 ${hidden.length}개`} />}>
        <ChevronDown className="size-3" aria-hidden="true" /><span>{hidden.length}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {conversations.filter(value => hidden.includes(value.id)).map(value => <DropdownMenuItem key={value.id} onClick={() => { onSelect(value.id); reveal(value.id); }}>
          <Mark state={value.state} /><span className="document-tabs-menu-name">{value.title}</span>
        </DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu> : null}
  </div>;
}

/** Stand-in transcript for the selected synthetic conversation, using the panel's existing message classes. */
export function SwitcherTranscript({ conversation }: { conversation: SwitcherConversation }) {
  return <section className="assistant-turn">
    <div className="assistant-user-message"><p className="assistant-user"><span>{conversation.ask}</span></p></div>
    <div role="group" aria-label="비서 응답">
      {conversation.answer ? <div className="assistant-answer"><div className="assistant-markdown"><p>{conversation.answer}</p></div></div> : null}
      {conversation.state === "waiting" ? <div className="assistant-question"><p className="type-item-name">표 머리글</p><p>{conversation.gist}</p></div> : null}
      {conversation.state === "working" ? <p className="assistant-progress type-helper" role="status">생각하는 중…</p> : null}
      {conversation.state === "failed" ? <p role="alert">{conversation.gist}</p> : null}
    </div>
  </section>;
}
