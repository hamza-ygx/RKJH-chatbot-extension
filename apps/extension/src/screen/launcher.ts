import { isSenseworksUrl } from "@rkjh/shared";

const HOST_ID = "rkjh-launcher-host";
const HIDDEN_KEY = "rkjh-launcher-hidden";

let host: HTMLElement | null = null;

const CSS = `
:host { all: initial; }
.wrap { display: flex; align-items: center; gap: 4px; font: 600 13px/1 system-ui, -apple-system, "Segoe UI", sans-serif; }
.open { display: flex; align-items: center; gap: 8px; background: #1F4E79; color: #fff; border: 0; border-radius: 999px;
  padding: 10px 14px; cursor: pointer; box-shadow: 0 4px 14px rgba(0,0,0,.25); font: inherit; }
.open:hover { background: #163a5a; }
.open:focus-visible, .x:focus-visible { outline: 2px solid #fff; outline-offset: 2px; box-shadow: 0 0 0 4px #1F4E79; }
.dot { width: 8px; height: 8px; border-radius: 50%; background: #7dd3a3; box-shadow: 0 0 0 3px rgba(125,211,163,.3); }
.x { background: #fff; color: #374151; border: 1px solid #d1d5db; border-radius: 999px; width: 24px; height: 24px;
  cursor: pointer; font: 600 14px/1 system-ui, sans-serif; display: none; }
.wrap:hover .x, .x:focus-visible { display: block; }
`;

export function mountLauncher() {
  if (document.getElementById(HOST_ID) || window.top !== window || !isSenseworksUrl(location.href)) return;
  try {
    if (sessionStorage.getItem(HIDDEN_KEY) === "1") return;
  } catch {}
  host = document.createElement("div");
  host.id = HOST_ID;
  host.setAttribute("data-rkjh-ui", "launcher");
  Object.assign(host.style, { position: "fixed", right: "18px", bottom: "18px", zIndex: "2147483646" });
  const root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = CSS;
  const wrap = document.createElement("div");
  wrap.className = "wrap";
  const x = document.createElement("button");
  x.className = "x";
  x.type = "button";
  x.title = "Dölj knappen för den här fliken";
  x.setAttribute("aria-label", "Dölj RKJH-knappen");
  x.textContent = "×";
  const open = document.createElement("button");
  open.className = "open";
  open.type = "button";
  open.setAttribute("aria-label", "Öppna RKJH Chatbot i sidopanelen");
  const dot = document.createElement("span");
  dot.className = "dot";
  open.append(dot, document.createTextNode("Fråga RKJH"));
  open.addEventListener("click", () => {
    void browser.runtime.sendMessage({ type: "open_panel" }).catch(() => {});
  });
  x.addEventListener("click", () => {
    try {
      sessionStorage.setItem(HIDDEN_KEY, "1");
    } catch {}
    host?.remove();
    host = null;
  });
  wrap.append(x, open);
  root.append(style, wrap);
  (document.body ?? document.documentElement).appendChild(host);
}

export function setLauncherVisible(visible: boolean) {
  if (host) host.style.visibility = visible ? "visible" : "hidden";
}
