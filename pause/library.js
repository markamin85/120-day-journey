"use strict";
let queue = [];
const kinds = ["Journal", "Previous log", "Reminder", "Prayer", "NKJV passage"];
const fallback =
  "This video couldn’t play. Choose a compatible MP4 copy (H.264 video and AAC audio) from Files.";
function library() {
  screen("library", "Private library");
  const space = hint("");
  showSpace(space);
  main.append(
    line(
      btn("Import", importer, "primary"),
      btn("Write or paste", () => editItem(draft()), ""),
    ),
    space,
    hint("Only enabled items can appear in Take a breath. Select an item to preview, edit or remove it."),
  );
  const items = [...data.items].sort((a, b) => Number(b.favorite) - Number(a.favorite));
  if (!items.length)
    main.append(
      card(
        heading("Add your first item"),
        hint("Choose a photo, a personal recording or some words you want to remember."),
      ),
    );
  for (const item of items) {
    const b = btn(
      el("b", "", (item.favorite ? "★ " : "") + (item.title || item.kind)),
      () => editItem({ ...item }, true),
      "list-item wide",
    );
    b.append(
      el("span", "hint", [item.kind, item.enabled ? "Enabled" : "Disabled", ...item.tags].join(" · ")),
    );
    main.append(b);
  }
}
const draft = () => ({
  id: Vault.uuid(),
  kind: "Reminder",
  title: "",
  text: "",
  tags: [],
  enabled: true,
  favorite: false,
  shown: 0,
});
function picker(name, accept, handler, multiple = true) {
  const field = input("file");
  field.accept = accept;
  field.multiple = multiple;
  field.onchange = async () => {
    const files = Array.from(field.files);
    field.value = "";
    if (files.length) {
      try {
        await handler(files);
      } catch (error) {
        showError(error);
      }
    }
  };
  return label(name, field);
}
function importer() {
  screen("library", "Import", library);
  const space = hint("");
  showSpace(space);
  const add = (files) => {
    queue.push(...files);
    reviewNext();
  };
  main.append(
    card(
      heading("Choose from your device"),
      hint(
        "Select one or more items. Review each one before saving. Video length is limited to 6 minutes.",
      ),
      picker("Photos and videos", "image/*,video/*", add),
      picker(
        "Files, voice memos or plain text",
        ".txt,text/plain,audio/*,.m4a,.mp3,.wav,.mp4,.mov,image/*,video/*",
        add,
      ),
      btn("Write or paste text", () => editItem(draft()), "wide"),
    ),
    space,
  );
  if (queue.length)
    main.append(
      btn("Resume review (" + queue.length + ")", reviewNext, "wide"),
      btn(
        "Discard unsaved selection",
        () => {
          queue = [];
          importer();
        },
        "danger wide",
      ),
    );
}
function classify(file) {
  const ext = file.name.toLowerCase().split(".").pop();
  const aliases = {
    m4a: "audio/mp4",
    wav: "audio/wav",
    mp3: "audio/mpeg",
    mp4: "video/mp4",
    mov: "video/quicktime",
    txt: "text/plain",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    heic: "image/heic",
    webp: "image/webp",
  };
  const mime = (file.type && file.type !== "application/octet-stream" ? file.type : aliases[ext]) || "";
  if (mime === "text/plain") return { kind: "Journal" };
  if (/^image\/(jpeg|png|gif|webp|avif|heic|heif|bmp)$/.test(mime)) return { kind: "Photo", mime };
  if (/^audio\//.test(mime) && !/mpegurl/i.test(mime)) return { kind: "Voice memo", mime };
  if (/^video\//.test(mime) && !/mpegurl/i.test(mime)) return { kind: "Video", mime };
  throw new Error("Unsupported file. Try a JPEG, MP4, M4A or plain UTF-8 text file.");
}
async function reviewNext() {
  if (!queue.length) {
    library();
    return;
  }
  const file = queue[0];
  try {
    check(file.size, "This file is empty. Choose another.");
    const item = { ...draft(), ...classify(file) };
    if (!item.mime) {
      try {
        item.text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      } catch {
        throw new Error("Choose a plain UTF-8 text file.");
      }
      check(!item.text.includes("\0"), "This file does not contain plain text.");
    }
    if (queue[0] === file) editItem(item, false, file);
  } catch (error) {
    screen("library", "Cannot import", importer);
    main.append(
      hint(error.message),
      btn("Skip file", skipFile, "wide"),
      btn("Choose different files", importer, "wide"),
    );
  }
}
function skipFile() {
  queue.shift();
  return reviewNext();
}
function previewMedia(item, blob, box, ready, problem) {
  stop();
  const token = showing;
  const url = (playURL = URL.createObjectURL(blob.slice(0, blob.size, item.mime)));
  const live = () => token === showing && playURL === url;
  const elem = el(item.kind === "Photo" ? "img" : item.kind === "Video" ? "video" : "audio", "preview");
  box.append(elem);
  if (item.kind === "Photo") {
    elem.alt = item.title || "Private photo";
    elem.src = url;
    elem
      .decode()
      .then(() => {
        if (live() && elem.naturalWidth > 0) ready();
      })
      .catch(() => {
        if (live()) problem("This photo cannot be decoded. Choose a JPEG or PNG version.");
      });
    return;
  }
  player = elem;
  elem.controls = true;
  elem.playsInline = true;
  elem.preload = "metadata";
  elem.disablePictureInPicture = true;
  elem.disableRemotePlayback = true;
  elem.setAttribute("controlslist", "nodownload nofullscreen noremoteplayback");
  const failed = () => {
    if (live())
      problem(item.kind === "Video" ? fallback : "Audio unavailable. Try an M4A, MP3 or WAV copy.");
  };
  elem.onerror = failed;
  let playing = false,
    rejected = false;
  function validate() {
    if (!live() || rejected) return;
    if (!M.durationAllowed(item.kind, elem.duration)) {
      rejected = true;
      elem.pause();
      problem(
        item.kind === "Video" && elem.duration > 360
          ? "Video exceeds 6 minutes. Choose a shorter copy."
          : "The duration is unavailable. Try another recording.",
      );
    } else if (playing && (item.kind !== "Video" || elem.videoWidth > 0)) ready();
  }
  elem.onloadedmetadata = validate;
  elem.ondurationchange = () => {
    if (elem.readyState >= 1) validate();
  };
  elem.onplaying = () => {
    if (document.hidden || rejected || !live()) {
      elem.pause();
      return;
    }
    playing = true;
    validate();
  };
  elem.src = url;
  box.append(btn("Play", () => elem.play().catch(failed), "wide"));
}
async function displayMedia(item, container) {
  const token = showing;
  const blob = await rpc("get", { id: item.id, rev: head.rev });
  check(blob, "Item unavailable. Choose a compatible copy.");
  const plain = await Vault.transform(key, blob, item.id, true);
  if (token !== showing) return;
  previewMedia(
    item,
    plain,
    container,
    () => {},
    (msg) => {
      if (page === "pause") {
        session.step = "stand";
        pauseView();
        notice(msg);
      } else notice(msg);
    },
  );
}
function editItem(item, existing = false, file = null) {
  screen(
    "library",
    existing ? "Edit item" : file ? "Review · " + queue.length + " left" : "Add text",
    file && !existing ? importer : library,
  );
  const token = showing,
    title = input("text", item.title),
    text = el("textarea");
  const kind = select(kinds, item.kind),
    favorite = input("checkbox"),
    enabled = input("checkbox");
  title.placeholder = "Optional";
  text.value = item.text;
  text.rows = 7;
  favorite.checked = item.favorite;
  enabled.checked = item.enabled;
  const tags = input("text", item.tags.join(", "));
  tags.placeholder = "Add tags separated by commas";
  const cloud = el("div", "tags");
  const readTags = () => [
    ...new Set(
      tags.value
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => moods.find((m) => m.toLowerCase() === t.toLowerCase()) || t),
    ),
  ];
  function updateTags() {
    for (const b of cloud.children)
      b.setAttribute("aria-pressed", String(readTags().includes(b.textContent)));
  }
  tags.oninput = updateTags;
  for (const mood of moods)
    cloud.append(
      btn(mood, () => {
        const list = new Set(readTags());
        if (list.has(mood)) list.delete(mood);
        else list.add(mood);
        tags.value = [...list].join(", ");
        updateTags();
      }),
    );
  updateTags();
  const feedback = hint(""),
    status = hint("");
  let decoded = !item.mime || existing;
  if (item.mime) {
    const preview = el("div");
    main.append(preview, feedback);
    if (file) {
      feedback.textContent =
        item.kind === "Photo" ? "Checking image…" : "Tap Play to check the recording before saving.";
      previewMedia(
        item,
        file,
        preview,
        () => {
          decoded = true;
          feedback.textContent = "Ready to save.";
        },
        (msg) => {
          decoded = false;
          feedback.textContent = msg;
        },
      );
    } else displayMedia(item, preview).catch(showError);
    if (item.kind === "Video")
      main.append(
        picker(
          "Use a compatible MP4 copy",
          ".mp4,video/mp4",
          (files) => {
            check(files[0].type === "video/mp4" || /\.mp4$/i.test(files[0].name), "Choose an MP4 copy.");
            editItem(
              {
                ...item,
                title: title.value,
                tags: readTags(),
                favorite: favorite.checked,
                enabled: enabled.checked,
                mime: "video/mp4",
              },
              existing,
              files[0],
            );
          },
          false,
        ),
      );
  } else main.append(label("Category", kind), label("Your words", text));
  const space = hint("");
  showSpace(space);
  main.append(
    label("Title", title),
    line(el("label", "check", favorite, "Favorite"), el("label", "check", enabled, "Enabled")),
    label("Tags", tags),
    cloud,
    space,
    status,
  );
  main.append(
    btn(
      "Save item",
      async () => {
        check(decoded, feedback.textContent || "Preview this file first.");
        check(item.mime || text.value.trim(), "Add some text first.");
        if (player) player.pause();
        const next = {
          ...item,
          title: title.value,
          tags: readTags(),
          favorite: favorite.checked,
          enabled: enabled.checked,
        };
        // Avoid changing CRLFs in untouched text files or reminders.
        if (!item.mime) {
          next.kind = kind.value;
          if (item.text.replace(/\r\n?/g, "\n") !== text.value) next.text = text.value;
        }
        const free = await showSpace(space);
        const bytes =
          (item.mime && file ? file.size : 0) +
          new Blob([JSON.stringify(data), JSON.stringify(next)]).size;
        check(
          free === null || free >= bytes + Math.ceil(bytes / 4194304) * 28,
          errors.QuotaExceededError,
        );
        if (token !== showing) return;
        status.textContent = "Saving locally…";
        const files = [];
        try {
          if (item.mime && file) {
            const stored = await Vault.transform(key, file, item.id, false, () =>
              check(token === showing, "Import stopped."),
            );
            files.push([item.id, stored]);
          }
          if (token !== showing) return;
          await save((d) => {
            if (existing) d.items[d.items.findIndex((i) => i.id === item.id)] = next;
            else d.items.push(next);
          }, files);
          if (file && !existing) queue.shift();
          if (token !== showing) return;
          if (file && !existing && queue.length) await reviewNext();
          else library();
        } finally {
          status.textContent = "";
        }
      },
      "primary wide",
    ),
  );
  if (file && !existing) main.append(btn("Skip file", skipFile, "wide"));
  if (existing)
    main.append(
      btn(
        "Delete item",
        () => {
          screen("library", "Delete item", () => editItem(item, true));
          main.append(
            heading("Remove this item from this device?"),
            hint("Your original file is unaffected."),
            btn(
              "Confirm deletion",
              async () => {
                await save((d) => (d.items = d.items.filter((i) => i.id !== item.id)), [], [item.id]);
                library();
              },
              "danger wide",
            ),
          );
        },
        "danger wide",
      ),
    );
}
