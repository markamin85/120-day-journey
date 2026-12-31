"use strict";
const M = CalendarModel;
const $ = (selector) => document.querySelector(selector);
const home = $("#home"),
  view = $("#view"),
  topbar = $("header"),
  main = $("main"),
  foot = $("footer");
const requests = new Map();
let port,
  signedIn,
  seq = 0,
  head,
  key,
  data,
  persistent = false;
let firstName = "";
let directStore;
let page = "home",
  returnTo = "home",
  session,
  month,
  afterUnlock,
  showing = 0;
let busy = Promise.resolve(),
  playURL,
  player,
  noticeTimer;
const moods = [
  "Lonely",
  "Missing someone",
  "Jealous",
  "Bored",
  "Anxious",
  "Exhausted",
  "Tempted",
  "Discouraged",
  "Unsure",
];
const errors = {
  QuotaExceededError: "Not enough storage. Free space or choose a smaller file, then retry.",
  Blocked: "Storage didn’t respond. Close other dashboard tabs, then retry here. Keep your site data.",
  Conflict: "Another tab changed your records. Lock and unlock again to refresh.",
  Unavailable: "Local storage is unavailable. Check your browser settings and try again.",
};
function send(command, arg) {
  if (directStore) {
    if (command === "check") {
      $("#plan").hidden = !arg.unlocked;
      $("#planCheck").checked = Boolean(arg.value);
    }
    return;
  }
  port.postMessage({ command, arg });
}
function rpc(command, arg) {
  if (directStore) {
    if (command === "firstName") return Promise.resolve(directStore.profile);
    return directStore.request(command, arg).catch((error) => {
      throw new Error(errors[error?.name] || errors.Unavailable);
    });
  }
  return new Promise((resolve, reject) => {
    const id = ++seq;
    requests.set(id, { resolve, reject });
    port.postMessage({ command, id, arg });
  });
}
function showError(error) {
  const msg = error?.constructor === Error ? error.message : "That did not work. Please retry.";
  notice(msg);
}
function notice(message) {
  const note = $("#notice");
  note.textContent = message;
  note.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (note.hidden = true), 6500);
}
function check(ok, message) {
  if (!ok) throw new Error(message);
}
function el(tag, cls = "", ...children) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const child of children) if (child !== undefined && child !== null) e.append(child);
  return e;
}
const line = (...args) => el("div", "line", ...args);
const card = (...args) => el("section", "card", ...args);
const hint = (text) => el("p", "hint", text);
const heading = (text) => el("h2", "", text);
const label = (name, field) => {
  field.setAttribute("aria-label", name);
  return el("label", "field", name, field);
};
function input(type, value = "") {
  const e = el("input");
  e.type = type;
  e.value = value;
  e.autocomplete = "off";
  return e;
}
function select(options, value) {
  const e = el("select");
  for (const option of options) e.append(new Option(option, option));
  e.value = value;
  return e;
}
function btn(text, action, cls = "", aria) {
  const b = el("button", cls, text);
  b.type = "button";
  if (aria) b.setAttribute("aria-label", aria);
  b.onclick = async () => {
    if (b.disabled) return;
    b.disabled = true;
    try {
      await action();
    } catch (err) {
      showError(err);
    } finally {
      b.disabled = false;
    }
  };
  return b;
}
function icon(name) {
  const paths = {
    import: "M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4",
    library: "M4 4v16M8 4v16M12 4v16M16 4l4 16",
    privacy: "M12 2 4 5v6q0 7 8 11 8-4 8-11V5ZM9 11l2 2 4-4",
    lock: "M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5ZM12 15v2",
    unlocked: "M7 10V7a5 5 0 0 1 10 0M5 10h14v11H5ZM12 15v2",
    month:
      "M3 6q0-2 2-2h14q2 0 2 2v13q0 2-2 2H5q-2 0-2-2ZM3 9h18M8 2v4M16 2v4M8 13h1M13 13h1M8 17h1M13 17h1",
    moon: "M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11ZM18 3v6M15 6h6",
    close: "M6 6l12 12M18 6 6 18",
    left: "M15 5l-7 7 7 7",
    right: "M9 5l7 7-7 7",
    yes: "M5 12l5 5 9-10",
    smile: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M8 9h.1M16 9h.1M7 14q5 7 10 0",
    sad: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M8 9h.1M16 9h.1M7 17q5-7 10 0",
  };
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", paths[name]);
  svg.append(path);
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  return svg;
}
function updatePlan(checked) {
  const night = M.now().night;
  return save((d) => {
    if (checked) M.pending(d, night, M.now().today);
    else d.nights[night] = { answer: "unknown", asked: true };
  });
}
function mirror() {
  const n = data?.nights[M.now().night];
  send("check", { value: n ? n.answer === "pending" : null, unlocked: Boolean(key) });
}
function save(change, files = [], removed = []) {
  const owner = key;
  const work = busy.then(async () => {
    check(owner && owner === key, "Please unlock again.");
    const next = structuredClone(data);
    change(next);
    const nextHead = await Vault.seal(next, key, head.salt);
    await rpc("save", { rev: head.rev, head: nextHead, files, removed });
    if (owner !== key) return;
    data = next;
    head = nextHead;
    mirror();
  });
  busy = work.catch(() => {});
  return work;
}
function stop(release = true) {
  if (player) {
    player.pause();
    if (release) {
      player.removeAttribute("src");
      player.load();
      player = null;
    }
  }
  if (release && playURL) {
    URL.revokeObjectURL(playURL);
    playURL = null;
  }
}
function layout() {
  if (port) send("layout", { open: page !== "home", height: home.hidden ? 114 : home.offsetHeight });
}
function screen(name, title, back = closePanel) {
  stop();
  showing++;
  page = name;
  $("#notice").hidden = true;
  home.hidden = true;
  view.hidden = false;
  view.className = name;
  topbar.replaceChildren(
    line(icon("moon"), el("h1", "", title)),
    btn(
      icon("close"),
      back,
      "icon",
      back === closePanel || (back === leaveCalendar && returnTo === "home") ? "Close" : "Back",
    ),
  );
  main.replaceChildren();
  foot.replaceChildren();
  main.scrollTop = 0;
  layout();
  main.focus({ preventScroll: true });
}
function closePanel() {
  $("#notice").hidden = true;
  stop();
  showing++;
  page = "home";
  session = null;
  afterUnlock = null;
  view.hidden = true;
  home.hidden = false;
  main.replaceChildren();
  topbar.replaceChildren();
  foot.replaceChildren();
  drawHome();
  layout();
}
function drawHome() {
  const toolbar = el("nav", "toolbar");
  toolbar.setAttribute("aria-label", "Dashboard tools");
  function tool(name, symbol, action, cls = "", visible = name) {
    const button = btn(visible, action, cls, name);
    button.prepend(icon(symbol));
    button.title = name;
    toolbar.append(button);
  }
  if (signedIn) {
    if (key) tool("Lock private tools", "unlocked", lock, "", "Lock");
    else if (head === undefined) tool("Open private tools", "lock", () => enter("home"), "", "Open");
    else
      tool(
        head ? "Unlock private tools" : "Set up private tools",
        "lock",
        () => enter("home"),
        "",
        head ? "Unlock" : "Set up",
      );
  }
  tool("Import", "import", () => enter("import"));
  tool("Library", "library", () => enter("library"));
  tool("Nights", "moon", () => enter("nights"));
  tool("Privacy", "privacy", () => enter("privacy"));
  tool("My Calendar", "month", () => enter("calendar"), "cal", "Calendar");
  home.replaceChildren(toolbar);
  if (key && M.due(data, M.now())) home.append(btn("Review last night", morning, "unlock"));
  layout();
}
function lock() {
  firstName = "";
  key = null;
  data = null;
  persistent = false;
  queue = [];
  mirror();
  closePanel();
}
async function enter(target) {
  const title = target === "pause" ? "Take a breath" : "Private tools";
  if (!signedIn) {
    const pending = signedIn === null;
    afterUnlock = target;
    screen(pending ? "waiting" : "guest", title);
    main.append(
      heading(target === "pause" ? "Take a moment." : "Your private tools"),
      hint(
        pending
          ? "Waiting for sign-in. If this continues, check your connection and reload the dashboard."
          : "Sign in with Google on the dashboard to use your private calendar and library.",
      ),
      btn("Back to dashboard", directStore?.exit || closePanel, "wide"),
    );
    if (pending) main.append(btn("Reload dashboard", () => send("reload"), "wide"));
    if (target === "pause") offlineActions();
    return;
  }
  if (!key) {
    afterUnlock = target;
    screen("setup", title);
    const token = showing;
    main.append(hint("Opening private storage…"));
    if (target === "pause") offlineActions();
    try {
      const current = await rpc("head");
      if (token !== showing) return;
      head = current;
    } catch (err) {
      if (token !== showing) return;
      main.replaceChildren(
        heading("Private storage unavailable"),
        hint(err.message),
        btn("Retry storage", () => enter(target), "primary wide"),
      );
      if (target === "pause")
        main.append(hint("You can still put your phone down. Nothing will be saved."));
      return;
    }
    unlockView();
    return;
  }
  if (target === "pause") {
    session = { night: M.now().night, seen: new Set(), step: "start", mood: null };
    month = M.now().today.slice(0, 7);
    pauseView();
  } else if (target === "calendar") {
    month = M.now().today.slice(0, 7);
    returnTo = "home";
    fullCalendar();
  } else if (target === "library") library();
  else if (target === "import") importer();
  else if (target === "nights") nights();
  else if (target === "privacy") privacy();
  else {
    closePanel();
    await morning();
  }
}
// On a locked or unavailable device, leaving must still be immediate.
function offlineActions() {
  foot.replaceChildren(
    el("strong", "", "Screens away?"),
    btn(
      "Yes",
      () => {
        screen("done", "Take a breath");
        main.append(
          el("div", "success", icon("yes"), heading("You made a good choice.")),
          el("div", "dark", heading("Lock your phone now.")),
        );
        foot.append(hint("Private storage locked or unavailable. No night saved."));
      },
      "primary wide",
    ),
    btn(
      "No",
      () => {
        screen("pause", "Take a breath");
        main.append(
          heading("Stand up."),
          el("p", "reading", "Leave your phone outside the bedroom. Take three slow breaths."),
          hint("Call someone you trust if you need support. Keep urgent calls within earshot."),
          btn("Leave this screen", closePanel, "wide"),
        );
        offlineActions();
        foot.lastChild.onclick = closePanel;
      },
      "wide",
    ),
  );
}
function unlockView() {
  screen("setup", head ? "Unlock private tools" : "Private on this device");
  if (afterUnlock === "pause") offlineActions();
  const pass = input("password"),
    confirm = input("password");
  pass.autocomplete = head ? "current-password" : "new-password";
  confirm.autocomplete = "new-password";
  const box = card(
    heading(head ? "Welcome back" : "Choose a private passphrase"),
    hint(
      head
        ? "Unlock once for this visit. Your passphrase stays inside this panel."
        : "Use at least 12 characters. Save it somewhere safe. Losing it means losing access, including to backups. Never use your Google password.",
    ),
    label("Passphrase", pass),
  );
  if (!head) box.append(label("Repeat passphrase", confirm));
  const go = btn(
    head ? "Unlock" : "Create private storage",
    async () => {
      const token = showing;
      let unlocked;
      if (head) unlocked = await Vault.unlock(head, pass.value);
      else {
        check(
          pass.value.length >= 12 && pass.value === confirm.value,
          "Use 12 or more characters and match both fields.",
        );
        const salt = Array.from(Vault.random(16));
        unlocked = { key: await Vault.derive(pass.value, salt), data: M.empty() };
        const created = await Vault.seal(unlocked.data, unlocked.key, salt);
        if (token !== showing) return;
        await rpc("save", { rev: null, head: created });
        head = created;
      }
      if (token !== showing) return;
      firstName = await rpc("firstName");
      if (token !== showing) return;
      key = unlocked.key;
      data = unlocked.data;
      rpc("persist")
        .then((value) => (persistent = value))
        .catch(() => {});
      mirror();
      await enter(afterUnlock);
    },
    "primary wide",
  );
  for (const field of [pass, confirm])
    field.onkeydown = (e) => {
      if (e.key === "Enter") go.click();
    };
  box.append(go);
  main.append(
    box,
    hint(
      "Clearing site data or losing this device can erase your copy. Keep originals and save encrypted backups in Privacy. No sync.",
    ),
    btn("Restore a backup", restoreView, "wide"),
  );
}
async function exportBackup() {
  await busy;
  const current = head;
  const files = await rpc("all", { rev: current.rev });
  check(
    files.length === data.items.filter((i) => i.mime).length,
    "A recording is missing. Keep the original files.",
  );
  const url = URL.createObjectURL(Vault.backup(current, files));
  const a = el("a");
  a.download = "private-backup.pause";
  a.href = url;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
const backupButton = () => btn("Export backup", exportBackup, "link");
function restoreView() {
  screen("setup", "Restore backup", key ? privacy : unlockView);
  const file = input("file"),
    pass = input("password");
  file.accept = ".pause,application/octet-stream";
  main.append(
    card(
      heading("Restore this device"),
      hint(
        "This replaces all private records and media on this device. Your original dashboard history stays separate.",
      ),
      key ? backupButton() : null,
      label("Encrypted backup", file),
      label("Backup passphrase", pass),
      btn(
        "Review backup",
        async () => {
          const token = showing;
          check(file.files[0], "Choose a .pause backup.");
          const restored = await Vault.unpack(file.files[0], pass.value);
          if (token !== showing) return;
          const d = restored.data;
          screen("setup", "Confirm restore", restoreView);
          main.append(
            card(
              heading("Replace local data?"),
              hint(
                Object.keys(d.days).length +
                  " calendar days · " +
                  d.items.length +
                  " items · " +
                  Object.keys(d.nights).length +
                  " nights",
              ),
              hint("Use the backup passphrase from now on."),
              btn(
                "Replace my private data",
                async () => {
                  await busy;
                  await rpc("restore", {
                    rev: head?.rev ?? null,
                    head: restored.head,
                    files: restored.files,
                  });
                  head = restored.head;
                  firstName = await rpc("firstName");
                  key = restored.key;
                  data = d;
                  queue = [];
                  mirror();
                  closePanel();
                  notice("Backup restored.");
                },
                "danger wide",
              ),
            ),
          );
        },
        "primary wide",
      ),
    ),
  );
}
async function showSpace(node) {
  const free = await rpc("space").catch(() => null);
  node.textContent =
    free === null
      ? "Storage estimate unavailable. Keep your originals."
      : "About " + (free / 1048576).toFixed(0) + " MB available to this site. Keep your originals.";
  return free;
}
function privacy() {
  screen("privacy", "Privacy & backup");
  const space = hint("");
  showSpace(space);
  const name = input("text", data.name ?? firstName);
  name.maxLength = 40;
  const reminder = el("textarea");
  reminder.rows = 3;
  reminder.maxLength = 240;
  reminder.value = data.reminder ?? "";
  reminder.placeholder = defaultReminder;
  const preferred = input("text", data.place);
  preferred.maxLength = 80;
  main.append(
    card(
      heading("Bedtime reminder"),
      label("First name", name),
      label("Message above the calendar", reminder),
      hint("Leave the message blank to use the default. Changes stay on this device."),
      btn(
        "Save reminder",
        async () => {
          await save((d) => {
            d.name = name.value.trim();
            d.reminder = reminder.value;
          });
          notice("Reminder saved.");
        },
        "primary wide",
      ),
    ),
    card(
      heading("Where will your phone go?"),
      label("Charging spot", preferred),
      hint(
        "Choose a spot outside the bedroom where you can still hear urgent calls. No location tracking.",
      ),
      btn(
        "Save place",
        async () => {
          check(preferred.value.trim(), "Give the spot a label.");
          await save((d) => (d.place = preferred.value.trim()));
          notice("Charging spot saved.");
        },
        "primary wide",
      ),
    ),
    card(
      heading("Device storage"),
      space,
      hint(persistent ? "Persistent storage granted." : "Storage may be evicted by your browser."),
      hint(
        "Records and media are encrypted in this browser. Clearing site data, losing your device or forgetting your passphrase can erase access. There is no sync. Save backups to a private location on your device.",
      ),
      line(backupButton(), btn("Restore backup", restoreView, "link")),
    ),
    btn("Lock private tools", lock, "wide"),
    btn(
      "Delete private data",
      () => {
        screen("setup", "Delete private data", privacy);
        main.append(
          card(
            heading("Erase this device’s copy?"),
            hint(
              "This permanently removes all private data for this account here. It leaves the original dashboard and your files alone.",
            ),
            backupButton(),
            btn(
              "Erase all private records and media",
              async () => {
                await busy;
                await rpc("erase", { rev: head.rev });
                head = null;
                lock();
              },
              "danger wide",
            ),
          ),
        );
      },
      "danger wide",
    ),
  );
}
function actions() {
  foot.replaceChildren(
    el("strong", "", "Screens away?"),
    btn("Yes", accept, "primary wide"),
    btn("No", nextItem, "wide"),
  );
}
const defaultReminder = "Just get through tonight. These feelings will pass.";
function pauseView() {
  screen("pause", "Take a breath");
  const s = session;
  if (s.step !== "start") topbar.firstChild.append(btn("Calendar", expandCalendar, "link"));
  actions();
  if (s.step === "start") {
    const name = data.name ?? firstName;
    main.append(
      el(
        "section",
        "invitation",
        heading(name ? name + ", take control." : "Take control."),
        el("p", "lead", data.reminder?.trim() ? data.reminder : defaultReminder),
        el("p", "cue", "Look at the calendar."),
      ),
      calendar(true),
      line(
        btn("Expand calendar", expandCalendar, "link"),
        btn(
          "Night of " + shortDate(s.night) + " · Edit",
          editSessionDate,
          "link night-edit",
          "Edit night date",
        ),
      ),
    );
  } else if (s.step === "mood") {
    const grid = el("div", "moods");
    for (const mood of moods)
      grid.append(
        btn(mood, () => {
          s.mood = mood;
          return nextItem();
        }),
      );
    main.append(
      heading("How are you feeling?"),
      hint("Optional. Your answer is forgotten when you leave."),
      btn("Skip", nextItem, "wide skip"),
      grid,
    );
  } else if (s.step === "item") {
    const item = s.item;
    main.append(el("p", "kicker", item.kind + "  ·  " + s.seen.size + " of 3"));
    if (item.title) main.append(heading(item.title));
    if (item.mime)
      displayMedia(item, main).catch(() => {
        if (session === s && s.item === item && page === "pause") {
          s.step = "stand";
          pauseView();
        }
      });
    else main.append(el("div", "reading", item.text));
  } else {
    main.append(
      heading("Stand up."),
      el(
        "p",
        "reading",
        "Leave the phone outside the bedroom. Take three slow breaths. You can put it down even if you still want it.",
      ),
      hint("Keep urgent calls within earshot."),
      btn("I’d like support", support, "wide"),
      btn("Leave this screen", closePanel, "link"),
    );
  }
}
function editSessionDate() {
  screen("pause", "Tonight", pauseView);
  const date = input("date", session.night);
  date.max = M.now().today;
  main.append(
    card(
      label("Night beginning", date),
      hint("Before 5 AM Eastern we use the previous evening."),
      btn(
        "Save",
        () => {
          check(M.validDate(date.value, M.now().today), "Choose a night through today.");
          session.night = date.value;
          pauseView();
        },
        "primary wide",
      ),
    ),
  );
  actions();
}
function nextItem() {
  stop();
  const s = session;
  if (!s) return;
  if (s.step === "stand") return support();
  if (s.step === "support") return closePanel();
  if (!data.items.some((item) => item.enabled)) s.step = "stand";
  else if (s.step === "start") s.step = "mood";
  else {
    const item = M.choose(data.items, s.mood, s.seen, s.item?.kind);
    if (!item) s.step = "stand";
    else {
      s.item = item;
      s.seen.add(item.id);
      s.step = "item";
      save((d) => {
        const current = d.items.find((i) => i.id === item.id);
        if (current) current.shown = Date.now();
      }).catch(showError);
    }
  }
  pauseView();
}
function support() {
  session.step = "support";
  screen("pause", "Reach out");
  main.append(
    heading("Call someone you trust."),
    el("p", "reading", "“Could you stay on the phone with me for a minute while I get ready for bed?”"),
    hint("Use your Phone app, or move to a shared space. You can leave this screen now."),
    btn("Close and get support", closePanel, "wide"),
  );
  actions();
}
async function accept() {
  const s = session;
  if (!s || s.done) return;
  s.done = true;
  screen("done", "Take a breath");
  main.append(
    el("div", "success", icon("yes"), heading("You made a good choice.")),
    el("div", "dark", heading("Lock your phone now.")),
  );
  try {
    await save((d) => M.pending(d, s.night, M.now().today));
  } catch (err) {
    if (session !== s) return;
    s.done = false;
    foot.append(hint("Night not saved. You can still put your phone away."), btn("Retry", accept));
    showError(err);
  }
}
async function morning() {
  if (page !== "home" || !key || document.hidden) return;
  const date = M.due(data, M.now());
  if (!date) return;
  screen("morning", "Morning check-in");
  const mark = save((d) => (d.nights[date].asked = true));
  mark.catch(showError);
  main.append(
    card(
      heading("Did your screens stay out of bed last night?"),
      hint(date + " · Your answer only affects screen-free nights."),
      ...["Yes", "No", "Later"].map((answer) =>
        btn(
          answer,
          async () => {
            if (answer !== "Later")
              await save((d) => M.correct(d, date, date, answer.toLowerCase(), M.now()));
            closePanel();
            notice(
              answer === "Later"
                ? "Still unknown. Answer in Nights anytime."
                : "Saved. You can correct this in Nights.",
            );
          },
          answer === "Yes" ? "primary wide" : "wide",
        ),
      ),
    ),
  );
}
function nights() {
  screen("nights", "Screen-free nights");
  const { points, badges } = M.rewards(data);
  const grid = el("div", "badges");
  for (const n of M.levels) {
    const reward = input("text", data.rewards[n] || "");
    reward.placeholder = "Choose a real-life reward";
    grid.append(label((badges.includes(n) ? "✓ Earned · " : "") + n + " nights", reward));
    reward.dataset.level = n;
  }
  main.append(
    card(
      heading(points === 1 ? "1 point" : points + " points"),
      hint("One point for each confirmed night. A setback does not remove earlier points."),
      grid,
      btn(
        "Save rewards",
        () =>
          save((d) => {
            for (const field of grid.querySelectorAll("input"))
              d.rewards[field.dataset.level] = field.value;
          }).then(() => notice("Rewards saved.")),
        "primary wide",
      ),
    ),
    heading("Night history"),
    hint("Pending and missed nights are unknown. Tap a night to correct it."),
  );
  for (const date of Object.keys(data.nights).sort().reverse()) {
    const n = data.nights[date];
    const name = n.answer === "pending" && date < M.now().night ? "unknown" : n.answer;
    main.append(btn(date + "  ·  " + name, () => editNight(date), "wide"));
  }
}
function editNight(old) {
  screen("nights", "Edit night", nights);
  const date = input("date", old),
    result = select(["pending", "yes", "no", "unknown"], data.nights[old].answer);
  date.max = M.now().today;
  main.append(
    card(
      label("Night beginning", date),
      label("Stayed out of bed", result),
      hint("Confirm after 5 AM Eastern the next day."),
      btn(
        "Save night",
        async () => {
          await save((d) => M.correct(d, old, date.value, result.value, M.now()));
          nights();
        },
        "primary wide",
      ),
      btn(
        "Remove night",
        async () => {
          await save((d) => delete d.nights[old]);
          nights();
        },
        "danger wide",
      ),
    ),
  );
}
function onReturn() {
  if (document.hidden) {
    stop(false);
    return;
  }
  if (!key) return;
  mirror();
  if (page === "done" && session?.night < M.now().night) closePanel();
  morning().catch(showError);
}
document.addEventListener("visibilitychange", onReturn);
window.addEventListener("pagehide", () => stop(false));
window.addEventListener("pageshow", onReturn);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && page !== "home") topbar.lastChild.click();
});
if (window.ResizeObserver) new ResizeObserver(layout).observe(home);
else window.addEventListener("resize", layout);
async function accountReady(state) {
  signedIn = state;
  drawHome();
  if (page === "waiting") {
    await enter(afterUnlock);
    return;
  }
  if (!signedIn) return;
  try {
    const current = await rpc("head");
    if (head === undefined && !key && page === "home") {
      head = current;
      drawHome();
    }
  } catch (err) {
    if (page === "home" && !key) showError(err);
  }
}
window.addEventListener("message", (event) => {
  if (
    window === parent ||
    port ||
    event.source !== parent ||
    event.data?.type !== "pause-port" ||
    !event.ports[0]
  )
    return;
  port = event.ports[0];
  port.onmessage = ({ data: msg }) => {
    if ("signedIn" in msg && signedIn === null) {
      accountReady(msg.signedIn).catch(showError);
      return;
    }
    if (msg.start === true && page === "home") {
      enter("pause").catch(showError);
      return;
    }
    if ("toggle" in msg && key) {
      updatePlan(msg.toggle).catch(showError);
      return;
    }
    const task = requests.get(msg.id);
    if (!task) return;
    requests.delete(msg.id);
    if (msg.error) task.reject(new Error(errors[msg.error] || errors.Unavailable));
    else task.resolve(msg.result);
  };
  accountReady(event.data.signedIn).catch(showError);
});
window.addEventListener("DOMContentLoaded", () => {
  if (document.body.classList.contains("direct")) return;
  // Wait for all deferred scripts, including Calendar and Library, before
  // publishing controls. The host also checks the source and opaque origin.
  if (
    window === parent ||
    (window.origin !== undefined && window.origin !== "null") ||
    !window.isSecureContext ||
    !window.crypto?.subtle
  ) {
    if (window !== parent) parent.postMessage("pause-error", "*");
    home.textContent = "Open private tools from the secure dashboard.";
    return;
  }
  const complete =
    typeof fullCalendar === "function" &&
    typeof library === "function" &&
    typeof Vault !== "undefined" &&
    document.querySelector('link[rel="stylesheet"]').sheet;
  parent.postMessage(complete ? "pause-ready" : "pause-error", "*");
});
