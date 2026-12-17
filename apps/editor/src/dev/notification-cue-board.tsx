// SPIKE: /cue-board shows the production controls in every draft, at 3x and at actual size.
import type { ReactNode } from "react";
import { MessageSquare, Settings } from "lucide-react";
import { NotificationCenter } from "../components/ui/notification-center.tsx";
import { BarItem, IconItem } from "../shell/ActivityBar.tsx";
import { CUE_ITEMS } from "./notification-cue-spike.ts";

const none = () => {};
const bell = (kind: keyof typeof CUE_ITEMS) => <NotificationCenter items={CUE_ITEMS[kind]} />;
const gear = (update: boolean) => <IconItem id="settings" label="설정" tooltip="설정" tabIndex={-1} onClick={none}>
  <span className="settings-entry-icon"><Settings aria-hidden="true" />{update ? <span className="settings-update-dot" /> : null}</span></IconItem>;
const chat = (status?: string, selected = false) => <BarItem id="assistant" label="비서" tabIndex={-1} selected={selected} aria-expanded={selected} onClick={none}>
  <MessageSquare aria-hidden="true" />{status ? <span className="assistant-status agent-dot" data-status={status} /> : null}</BarItem>;

const cells: [string, () => ReactNode][] = [
  ["알림 없음", () => bell("none")], ["정보 1", () => bell("info")], ["경고 2", () => bell("warning")], ["오류 1", () => bell("error")],
  ["설정", () => gear(false)], ["업데이트 있음", () => gear(true)],
  ["비서", () => chat()], ["작업 중", () => chat("working")], ["완료(안 읽음)", () => chat("completed")], ["확인 필요", () => chat("attention")],
  ["패널 열림 + 완료", () => chat("completed", true)],
];
const DRAFTS = [["now", "", "현재"], ["a", "", "안 A\n버튼 활성화"], ["b", "orange", "안 B\n시그널 색"], ["ab", "orange", "안 A+B\n결합"]];
const SIGNALS = [["b", "orange", "안 B · 주황"], ["b", "blue", "안 B · 파랑"], ["b", "coral", "안 B · 코랄"],
  ["ab", "orange", "안 A+B · 주황"], ["ab", "blue", "안 A+B · 파랑"], ["ab", "coral", "안 A+B · 코랄"]];

export function CueBoard() {
  const query = new URLSearchParams(window.location.search);
  const rows = query.get("board") === "signals" ? SIGNALS : DRAFTS;
  return <main className="cue-board" data-testid="cue-board">
    <h1>{query.get("title")}</h1>
    <div className="cue-board-row"><span /><div className="cue-board-cells">{cells.map(([name]) => <div key={name} className="cue-board-head">{name}</div>)}</div></div>
    {rows.map(([cue, signal, name]) => <div key={name} className="cue-board-row" data-cue={cue} data-signal={signal}>
      <strong>{name}</strong>
      <div className="cue-board-cells">{cells.map(([label, render]) => <div key={label}>
        <div className="activity-bar cue-board-large">{render()}</div><div className="activity-bar">{render()}</div></div>)}</div>
    </div>)}
  </main>;
}
