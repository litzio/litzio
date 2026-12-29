import { ipcRenderer } from "electron";
import { brand } from "../../../brand.ts";
import type { BootStage } from "./boot-window.ts";

// Same bundled origin and preference keys as the Editor. No bridge in the page world.
function choice(key: string) {
  try { return localStorage.getItem(`${brand.storagePrefix}.${key}`); } catch { return null; }
}
const saved = choice("uiLanguage");
const lang = saved === "ko" || saved === "en" ? saved : /^ko(?:-|$)/i.test(navigator.languages[0] || navigator.language) ? "ko" : "en";
const korean = lang === "ko";
const stages = korean ? {
  checking: "백그라운드 서비스를 확인하는 중", starting: "백그라운드 서비스를 시작하는 중",
  connecting: "서비스에 연결하는 중", opening: "화면을 여는 중",
} : {
  checking: "Checking the background service", starting: "Starting the background service",
  connecting: "Connecting to the service", opening: "Opening the window",
};
const query = new URLSearchParams(location.search);
const start = Number(query.get("start"));
window.addEventListener("DOMContentLoaded", () => {
  const value = choice("theme");
  const theme = value === "dark" || value === null && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.lang = lang;
  document.documentElement.toggleAttribute("data-reduce", query.get("reduce") === "true");
  document.documentElement.dataset.theme = theme;
  document.querySelector("img")!.src = theme === "dark" ? "boot-dark.svg" : "boot.svg";
  document.title = korean ? `${brand.name.ko} 시작` : `Starting ${brand.name.en}`;
  document.querySelector("h1")!.textContent = brand.name[lang];
  const status = document.querySelector("span")!;
  status.textContent = stages[query.get("stage") as BootStage] ?? stages.checking;
  ipcRenderer.on("boot:stage", (_event, stage: BootStage) => { status.textContent = stages[stage]; });
  const time = document.querySelector("time")!;
  const help = document.querySelector("p")!;
  const cancel = document.querySelector("button")!;
  help.textContent = korean ? "보통보다 오래 걸리고 있습니다.\n계속 기다리거나 시작을 취소할 수 있습니다."
    : "This is taking longer than usual.\nYou can keep waiting or cancel.";
  cancel.textContent = korean ? "시작 취소" : "Cancel startup";
  cancel.onclick = () => ipcRenderer.send("boot:cancel");
  function tick() {
    const elapsed = Date.now() - start;
    if (elapsed >= 5_000) {
      time.hidden = false;
      time.textContent = Math.floor(elapsed / 1000) + (korean ? "초" : " s");
    }
    help.hidden = cancel.hidden = elapsed < 20_000;
    setTimeout(tick, 1000 - elapsed % 1000);
  }
  tick();
});
