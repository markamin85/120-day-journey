// The dashboard handles only sealed records. Both private views keep
// passphrases, plaintext and file pickers out of the dashboard.
import { errors, openStore } from "./storage.js?v=mobile3";
const direct = document.getElementById("directTools");
const fullPage = new URLSearchParams(location.search).get("tools") === "full";
const handoff = "journey-tools-launch-v1";
const host = document.getElementById("privateTools");
const breath = document.getElementById("takeBreath");
const screen = document.getElementById("screensCar");
const status = document.getElementById("toolsStatus");
const normalNote = document.querySelector(".private-note").textContent;
const help = document.getElementById("toolsHelp");
let panel,
  waitingForAuth,
  loadTimer,
  tapTimer,
  previousListener,
  closeStore,
  currentPort,
  generation = 0,
  active = false,
  savedFocus,
  known;
export const panelOpen = () => active;
function expand(open) {
  if (open && !active) savedFocus = document.activeElement;
  active = open;
  document.documentElement.classList.toggle("private-open", open);
  for (const el of document.body.children) {
    if (el !== host && el.tagName !== "SCRIPT") {
      if (open && !el.inert) {
        el.inert = true;
        el.dataset.panelInert = "yes";
      }
      if (!open && el.dataset.panelInert) {
        el.inert = false;
        delete el.dataset.panelInert;
      }
    }
  }
  if (!open && savedFocus?.isConnected) savedFocus.focus({ preventScroll: true });
}
// Load the isolated UI independently of the remote auth and chart modules.
// The first auth result can arrive before or after the frame is ready.
export function mountPanel(user, refresh, legacyValue) {
  if (waitingForAuth) {
    waitingForAuth(user, refresh, legacyValue);
    return;
  }
  createPanel(user, refresh, legacyValue);
}
function createPanel(user, refresh, legacyValue) {
  const token = ++generation;
  expand(false);
  clearTimeout(loadTimer);
  clearTimeout(tapTimer);
  if (previousListener) window.removeEventListener("message", previousListener);
  currentPort?.close();
  closeStore?.();
  panel?.remove();
  let store = openStore(user?.uid),
    channel,
    ready = false,
    requested = false;
  let pendingTarget, authTimer;
  function profileName() {
    const first = user?.displayName?.trim().split(/\s+/)[0];
    return first && !first.includes("@") ? first.slice(0, 40) : "";
  }
  function launch(target) {
    if (token !== generation || active) return;
    if (user === undefined && pendingTarget === undefined) {
      pendingTarget = target;
      authTimer = setTimeout(() => launch(target), 3500);
      status.firstElementChild.textContent = "Checking sign-in…";
      status.hidden = false;
      return;
    }
    clearTimeout(authTimer);
    try {
      // One use, in this tab. Never put identity or actions in a URL.
      sessionStorage.setItem(
        handoff,
        JSON.stringify({ uid: user?.uid || null, first: profileName(), target, at: Date.now() }),
      );
    } catch {
      status.firstElementChild.textContent = "Tab storage is unavailable. Try a regular Safari tab.";
      status.hidden = false;
      if (target === "pause") help.hidden = false;
      return;
    }
    location.assign("./tools.html?v=mobile3");
  }
  function useFullPage() {
    if (token !== generation || active) return;
    clearTimeout(loadTimer);
    clearTimeout(tapTimer);
    window.removeEventListener("message", receive);
    currentPort?.close();
    panel?.remove();
    status.hidden = true;
    direct.hidden = false;
    breath.onclick = () => launch("pause");
    screen.disabled = true;
    document.querySelector(".private-note").textContent =
      "Tap Open above to unlock, mark your plan and review last night.";
    if (requested) launch("pause");
  }
  direct.onclick = (event) => {
    const button = event.target.closest("button[data-target]");
    if (button) launch(button.dataset.target);
  };
  status.firstElementChild.textContent = "Loading tools…";
  status.hidden = false;
  direct.hidden = true;
  breath.onclick = () => {
    if (active) return;
    requested = true;
    if (!ready) {
      useFullPage();
      return;
    }
    clearTimeout(tapTimer);
    tapTimer = setTimeout(useFullPage, 2000);
    send({ start: true });
  };
  screen.disabled = true;
  document.querySelector(".private-note").textContent = normalNote;
  known = undefined;
  screen.onchange = null;

  panel = document.createElement("iframe");
  panel.title = "Dashboard tools and My Calendar";
  panel.setAttribute("sandbox", "allow-scripts allow-downloads");
  panel.setAttribute("allow", "camera 'none'; microphone 'none'; geolocation 'none'; autoplay 'none'");
  panel.referrerPolicy = "no-referrer";

  const send = (message) => channel?.postMessage(message);
  const authState = () => (user === undefined ? null : Boolean(user));
  if (user === undefined) {
    waitingForAuth = (account, update, legacy) => {
      waitingForAuth = null;
      user = account;
      store = openStore(user?.uid);
      if (pendingTarget !== undefined) {
        launch(pendingTarget);
        return;
      }
      refresh = update;
      legacyValue = legacy;
      send({ signedIn: authState() });
    };
  }
  closeStore = () => store.close();
  function receive(event) {
    if (token !== generation || event.source !== panel.contentWindow || event.origin !== "null") return;
    if (event.data === "pause-error") {
      useFullPage();
      return;
    }
    if (event.data !== "pause-ready") return;
    window.removeEventListener("message", receive);
    const pipe = new MessageChannel();
    currentPort = channel = pipe.port1;
    channel.onmessage = async ({ data: { id, command, arg } }) => {
      if (token !== generation) return;
      try {
        let result;
        if (command === "layout") {
          if (!ready) {
            ready = true;
            clearTimeout(loadTimer);
            status.hidden = true;
          }
          if (arg.open) {
            requested = false;
            clearTimeout(tapTimer);
            help.hidden = true;
            status.hidden = true;
          }
          if (!arg.open)
            host.style.setProperty("--panel-height", Math.ceil(Math.min(360, arg.height)) + "px");
          if (arg.open !== active) expand(arg.open);
        } else if (command === "reload" && user === undefined && active) {
          location.reload();
        } else if (user && command === "check") {
          // A visual mirror only. Never dispatch a cloud checklist event.
          known = arg.value;
          screen.disabled = !arg.unlocked;
          screen.checked = known ?? legacyValue();
          refresh();
        } else if (command === "firstName") {
          result = profileName();
        } else result = await store.request(command, arg);
        if (token === generation && id) send({ id, result });
      } catch (err) {
        if (id) send({ id, error: errors.has(err?.name) ? err.name : "Unavailable" });
      }
    };
    panel.contentWindow.postMessage({ type: "pause-port", signedIn: authState() }, "*", [pipe.port2]);
    screen.onchange = () => {
      const checked = screen.checked;
      screen.checked = known ?? legacyValue();
      if (!screen.disabled) send({ toggle: checked });
    };
  }
  if (fullPage || !window.MessageChannel) {
    useFullPage();
    return;
  }
  loadTimer = setTimeout(useFullPage, 3500);
  previousListener = receive;
  window.addEventListener("message", receive);
  panel.src = "./pause/index.html?v=mobile3";
  host.append(panel);
}
export function localCheckbox(legacy) {
  return known ?? legacy;
}

createPanel();
