// This is the only code in the dashboard context. The isolated panel owns
// the key, plaintext and file pickers. IndexedDB holds sealed blobs only.
const host = document.getElementById("privateTools");
const breath = document.getElementById("takeBreath");
const screen = document.getElementById("screensCar");
let panel,
  db,
  generation = 0,
  active = false,
  savedFocus,
  known;
export const panelOpen = () => active;
const errors = new Set(["QuotaExceededError", "Conflict", "Blocked"]);
function openDB(name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("vault");
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject({ name: "Blocked" });
  });
}
// Every patch, media change or full restore commits with its metadata.
// A second tab with an older snapshot may never overwrite a newer one.
// Some WebKit storage modes reject Blob values in IndexedDB. Convert
// ciphertext before opening the transaction so it cannot auto-commit early.
async function transaction(database, command, arg) {
  if (command === "save" || command === "restore") {
    arg.head.body = await arg.head.body.arrayBuffer();
    for (const entry of arg.files || []) {
      const file = entry[1],
        chunks = [];
      for (let start = 0; start < file.size; start += 4194304) {
        chunks.push(await file.slice(start, start + 4194304).arrayBuffer());
      }
      entry[1] = chunks;
    }
  }
  return new Promise((resolve, reject) => {
    const writing = ["save", "erase", "restore"].includes(command);
    const tx = database.transaction("vault", writing ? "readwrite" : "readonly");
    const store = tx.objectStore("vault");
    let result,
      conflict = false;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(conflict ? { name: "Conflict" } : tx.error);
    const read = store.get("head");
    read.onsuccess = () => {
      const head = read.result || null;
      if (head) head.body = new Blob([head.body]);
      if (command === "head") {
        result = head;
        return;
      }
      if ((head?.rev ?? null) !== arg.rev) {
        conflict = true;
        tx.abort();
        return;
      }
      if (command === "get") {
        const get = store.get("file:" + arg.id);
        get.onsuccess = () => {
          result = get.result && new Blob(get.result);
        };
      } else if (command === "all") {
        result = [];
        const all = store.openCursor();
        all.onsuccess = () => {
          const cursor = all.result;
          if (!cursor) return;
          if (cursor.key.startsWith("file:")) result.push([cursor.key.slice(5), new Blob(cursor.value)]);
          cursor.continue();
        };
      } else if (writing) {
        if (command !== "save") store.clear();
        if (command === "erase") return;
        store.put(arg.head, "head");
        for (const [id, blob] of arg.files || []) store.put(blob, "file:" + id);
        for (const id of arg.removed || []) store.delete("file:" + id);
      }
    };
  });
}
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
export function mountPanel(user, refresh, legacyValue) {
  const token = ++generation;
  expand(false);
  db?.then((conn) => conn.close()).catch(() => {});
  db = null;
  breath.disabled = true;
  breath.onclick = null;
  host.replaceChildren();
  screen.disabled = true;
  known = undefined;
  screen.onchange = null;

  panel = document.createElement("iframe");
  panel.title = "Dashboard tools and My Calendar";
  panel.setAttribute("sandbox", "allow-scripts allow-downloads");
  panel.setAttribute("allow", "camera 'none'; microphone 'none'; geolocation 'none'; autoplay 'none'");
  panel.referrerPolicy = "no-referrer";
  panel.src = "./pause/index.html";
  let channel;
  const send = (message) => channel?.postMessage(message);
  const name = user && "journey-private-v1-" + user.uid;
  if (user) {
    db = openDB(name);
    db.catch(() => {});
  }
  function receive(event) {
    if (
      token !== generation ||
      event.source !== panel.contentWindow ||
      event.origin !== "null" ||
      event.data !== "pause-ready"
    )
      return;
    window.removeEventListener("message", receive);
    const pipe = new MessageChannel();
    channel = pipe.port1;
    channel.onmessage = async ({ data: { id, command, arg } }) => {
      if (token !== generation) return;
      try {
        let result;
        if (command === "layout") {
          if (!arg.open)
            host.style.setProperty("--panel-height", Math.ceil(Math.min(360, arg.height)) + "px");
          if (arg.open !== active) expand(arg.open);
        } else if (command === "check") {
          // A visual mirror only. Never dispatch a cloud checklist event.
          known = arg.value;
          screen.disabled = !arg.unlocked;
          screen.checked = known ?? legacyValue();
          refresh();
        } else if (command === "firstName") {
          const first = user?.displayName?.trim().split(/\s+/)[0];
          result = first && !first.includes("@") ? first.slice(0, 40) : "";
        } else if (command === "space") {
          const estimate = await navigator.storage?.estimate?.();
          result =
            estimate && Number.isFinite(estimate.quota - estimate.usage)
              ? Math.max(0, estimate.quota - estimate.usage)
              : null;
        } else if (command === "persist") {
          result = (await navigator.storage?.persist?.()) || false;
        } else if (user && ["head", "save", "erase", "restore", "get", "all"].includes(command)) {
          result = await transaction(await db, command, arg);
        } else throw new Error();
        if (token === generation && id) send({ id, result });
      } catch (err) {
        if (id) send({ id, error: errors.has(err?.name) ? err.name : "Unavailable" });
      }
    };
    panel.contentWindow.postMessage({ type: "pause-port", signedIn: Boolean(user) }, "*", [pipe.port2]);
    breath.disabled = false;
    breath.onclick = () => {
      if (!active && token === generation) send({ start: true });
    };
    screen.onchange = () => {
      const checked = screen.checked;
      screen.checked = known ?? legacyValue();
      if (!screen.disabled) send({ toggle: checked });
    };
  }
  window.addEventListener("message", receive);
  host.append(panel);
}
export function localCheckbox(legacy) {
  return known ?? legacy;
}
