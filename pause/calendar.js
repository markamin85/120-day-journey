"use strict";
const formatted = (date, options) =>
  M.utc(date).toLocaleDateString("en-US", { timeZone: "UTC", ...options });
const shortDate = (date) => formatted(date, { month: "short", day: "numeric" });
const countText = (row) => (row.status === "sober" ? "Sober" : "Fell ×" + (row.count ?? "?"));
function totals(count) {
  return (
    count.sober +
    " sober · " +
    count.slipped +
    " days with falls · " +
    (count.unknown ? "at least " : "") +
    count.falls +
    " falls" +
    (count.unknown ? " (" + count.unknown + " days with unknown counts)" : "")
  );
}
function expandCalendar() {
  returnTo = "pause";
  fullCalendar();
}
function leaveCalendar() {
  if (returnTo === "pause" && session) {
    if (session.step === "support") support();
    else pauseView();
  } else closePanel();
}
function calendar(compact) {
  const { today } = M.now();
  const first = month + "-01",
    offset = M.utc(first).getUTCDay();
  const total = M.utc(M.add(M.monthBy(month, 1) + "-01", -1)).getUTCDate();
  const details = M.stats(data, month, today);
  const box = el("section", "calendar" + (compact ? " compact" : ""));
  function move(delta) {
    month = M.monthBy(month, delta);
    if (compact) pauseView();
    else fullCalendar();
  }
  const prev = btn(icon("left"), () => move(-1), "icon", "Previous month");
  prev.disabled = month === "0001-01";
  const next = btn(icon("right"), () => move(1), "icon", "Next month");
  next.disabled = month >= today.slice(0, 7);
  const title = heading(formatted(first, { month: "long", year: "numeric" }));
  title.setAttribute("aria-live", "polite");
  box.append(line(prev, title, next));
  const grid = el("div", "grid");
  for (const name of ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]) grid.append(el("small", "", name));
  for (let i = 0; i < offset; i++) grid.append(el("span"));
  for (let n = 1; n <= total; n++) {
    const date = month + "-" + String(n).padStart(2, "0");
    const row = date <= today && data.days[date];
    const description = row
      ? row.status === "sober"
        ? "sober"
        : "fell, " + (row.count === null ? "count unknown" : row.count + " falls")
      : date > today
        ? "future"
        : "not recorded";
    const cell = btn(
      el("span", "", String(n)),
      () => editDate(date, compact),
      "day " + (row?.status || "blank"),
      date + ", " + description,
    );
    if (date === today) cell.setAttribute("aria-current", "date");
    if (date > today) cell.disabled = true;
    if (row) {
      cell.append(icon(row.status === "sober" ? "smile" : "sad"));
      if (row.status === "slip") cell.append(el("small", "", "×" + (row.count ?? "?")));
    }
    grid.append(cell);
  }
  box.append(grid);
  const { last, current, run, recent } = details;
  const metrics = el("div", "metrics");
  const metric = (num, title) => el("div", "metric", el("b", "", String(num)), el("span", "", title));
  metrics.append(
    metric(details.month.sober, "Sober days"),
    metric(current, "Current streak"),
    metric(details.longest, "Longest streak"),
    metric(M.rewards(data).points, "Confirmed nights"),
  );
  box.append(metrics);
  if (!last) box.append(hint("No entries yet. Tap a day or import history in My Calendar."));
  else {
    if (last !== today)
      box.append(hint((current ? "Streak through " : "Gap · " + run + "-day run through ") + last));
    const percent = recent.recorded
      ? " (" + Math.round((100 * recent.sober) / recent.recorded) + "%)"
      : "";
    box.append(
      hint(
        "Last 30 days · " + recent.sober + " sober" + percent + " · " + recent.recorded + "/30 recorded",
      ),
    );
  }
  if (!compact) {
    box.append(
      line(
        el("span", "legend good", icon("smile"), "Sober"),
        el("span", "legend bad", icon("sad"), "Fell"),
        el("span", "legend", "Blank · unknown"),
      ),
      hint("This month · " + totals(details.month)),
      hint("All dates · " + totals(details.all)),
      hint("Streaks use consecutive recorded sober dates. Percentages use recorded days."),
    );
  }
  return box;
}
function fullCalendar() {
  screen("calendar-page", "My Calendar", leaveCalendar);
  if (returnTo === "pause")
    topbar.firstChild.append(btn("Return", leaveCalendar, "link", "Return to Take a breath"));
  const pick = input("month", month);
  pick.min = "0001-01";
  pick.max = M.now().today.slice(0, 7);
  pick.setAttribute("aria-label", "Jump to month");
  pick.onchange = () => {
    if (M.validDate(pick.value + "-01", M.now().today)) {
      month = pick.value;
      fullCalendar();
    }
  };
  main.append(
    calendar(false),
    line(
      pick,
      btn("Today", () => {
        month = M.now().today.slice(0, 7);
        fullCalendar();
      }),
    ),
  );
  if (returnTo === "home")
    main.append(
      card(
        heading("Private history"),
        hint(
          "Before making changes, export a backup and save it on this device. Restore it from Privacy.",
        ),
        line(backupButton(), btn("Import JSON", calendarImport, "primary")),
      ),
    );
  else actions();
}
function editDate(date, compact) {
  const back = compact ? pauseView : fullCalendar;
  screen("calendar-page", "Edit date", back);
  const old = data.days[date],
    count = input("number", old?.status === "slip" ? (old.count ?? "") : "");
  count.min = "1";
  count.step = "1";
  count.inputMode = "numeric";
  count.placeholder = "Number of falls";
  const unknown = input("checkbox");
  unknown.checked = old?.count === null;
  unknown.onchange = () => {
    count.disabled = unknown.checked;
  };
  unknown.onchange();
  async function write(status) {
    const row = M.validateDay(
      { date, status, count: status === "sober" ? 0 : unknown.checked ? null : count.valueAsNumber },
      M.now().today,
    );
    await save((d) => (d.days[date] = row));
    back();
  }
  main.append(
    heading(formatted(date, { weekday: "long", month: "long", day: "numeric", year: "numeric" })),
    hint(old ? "Saved · " + countText(old) : "Unrecorded"),
    btn("Save as sober", () => write("sober"), "primary wide"),
    card(
      label("If you fell", count),
      el("label", "check", unknown, "I don’t know how many"),
      btn("Save as a day I fell", () => write("slip"), "wide"),
    ),
  );
  if (old)
    main.append(
      line(
        backupButton(),
        btn(
          "Clear date",
          () => {
            main.append(
              btn(
                "Confirm removal",
                async () => {
                  await save((d) => delete d.days[date]);
                  back();
                },
                "danger wide",
              ),
            );
          },
          "danger",
        ),
      ),
    );
  if (returnTo === "pause") actions();
}
function calendarImport() {
  screen("calendar-page", "Import calendar", fullCalendar);
  const file = input("file");
  file.accept = ".json,application/json";
  const review = el("div", "review");
  main.append(
    card(
      hint(
        "Back up first. Choose the version 1 JSON file on your device. Only dates and reminders will be merged.",
      ),
      backupButton(),
      label("Choose JSON", file),
    ),
    review,
  );
  file.onchange = async () => {
    review.replaceChildren();
    const selected = file.files[0];
    if (!selected) return;
    try {
      let raw;
      try {
        raw = JSON.parse(await selected.text());
      } catch {
        throw new Error("Cannot read this JSON file. Choose a valid calendar and retry.");
      }
      if (selected !== file.files[0]) return;
      const incoming = M.parseImport(raw, M.now().today);
      const { changes, conflicts, unchanged } = M.plan(data, incoming);
      const selectedEdits = new Set();
      review.append(
        heading("Review import"),
        hint(totals(M.counts(incoming.days))),
        hint(
          incoming.reminders.length +
            " reminders · " +
            changes.length +
            " new · " +
            unchanged +
            " unchanged · " +
            conflicts.length +
            " conflicts",
        ),
      );
      if (conflicts.length)
        review.append(
          hint("Keep existing entries by default. Check only the ones you want to replace."),
        );
      for (const edit of conflicts) {
        const box = input("checkbox");
        box.onchange = () => (box.checked ? selectedEdits.add(edit) : selectedEdits.delete(edit));
        const describe = (row) => (row.date ? countText(row) : row.text);
        review.append(
          card(
            el("label", "check", box, "Replace " + edit.id),
            hint("Existing · " + describe(edit.old)),
            hint("Incoming · " + describe(edit.next)),
          ),
        );
      }
      if (changes.length || conflicts.length)
        review.append(
          btn(
            "Confirm import",
            async () => {
              const edits = [...changes, ...selectedEdits];
              if (edits.length) await save((d) => M.apply(d, edits));
              const last = incoming.days
                .map((d) => d.date)
                .sort()
                .pop();
              if (last) month = last.slice(0, 7);
              fullCalendar();
              notice(edits.length + " changes saved.");
            },
            "primary wide",
          ),
        );
      else review.append(hint("Nothing to change."));
    } catch (error) {
      showError(error);
      file.value = "";
    }
  };
}
