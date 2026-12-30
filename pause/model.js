"use strict";
// Gregorian dates stay plain keys. UTC is used only as a DST-free arithmetic clock.
const CalendarModel = (() => {
  const zone = "America/New_York";
  const levels = [3, 7, 14, 30];
  const clock = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  });
  function now(at = new Date()) {
    const parts = Object.fromEntries(clock.formatToParts(at).map((p) => [p.type, p.value]));
    const today = [parts.year, parts.month, parts.day].join("-");
    return { today, night: +parts.hour < 5 ? add(today, -1) : today, hour: +parts.hour };
  }
  const utc = (date) => new Date(date + "T12:00:00Z");
  const key = (date) => date.toISOString().slice(0, 10);
  function add(date, days) {
    const value = utc(date);
    value.setUTCDate(value.getUTCDate() + days);
    return key(value);
  }
  function monthBy(month, delta) {
    const value = utc(month + "-01");
    value.setUTCMonth(value.getUTCMonth() + delta);
    return key(value).slice(0, 7);
  }
  function validDate(date, today) {
    return (
      typeof date === "string" &&
      /^\d{4}-\d\d-\d\d$/.test(date) &&
      date >= "0001-01-01" &&
      date <= today &&
      Number.isFinite(+utc(date)) &&
      key(utc(date)) === date
    );
  }
  function requireValid(ok, message = "Check the format of this file and try again.") {
    if (!ok) throw new Error(message);
  }
  function validateDay(row, today) {
    const { date, status, count } = row || {};
    requireValid(validDate(date, today), "Only valid calendar dates through today are allowed.");
    requireValid(
      (status === "sober" && count === 0) ||
        (status === "slip" && (count === null || (Number.isSafeInteger(count) && count > 0))),
      "Use zero for sober days and a positive whole number or unknown for falls.",
    );
    return { date, status, count };
  }
  function parseImport(raw, today) {
    requireValid(
      raw?.version === 1 &&
        raw.calendarTimeZone === zone &&
        Array.isArray(raw.days) &&
        Array.isArray(raw.reminders),
      "Choose a version 1 calendar with America/New_York, days and reminders.",
    );
    const days = new Map(),
      reminders = new Map();
    function put(map, id, value) {
      requireValid(
        !map.has(id) || JSON.stringify(map.get(id)) === JSON.stringify(value),
        "This file contains two different entries for the same date or ID. Resolve them first.",
      );
      map.set(id, value);
    }
    for (const row of raw.days) {
      const day = validateDay(row, today);
      put(days, day.date, day);
    }
    for (const row of raw.reminders) {
      const { id, text } = row || {};
      requireValid(
        typeof id === "string" && id.trim() && typeof text === "string" && text.trim(),
        "Each reminder needs its own ID and text.",
      );
      put(reminders, id, { id, text });
    }
    return { days: [...days.values()], reminders: [...reminders.values()] };
  }
  const empty = () => ({
    days: {},
    nights: {},
    rewards: {},
    items: [],
    place: "Charger outside the bedroom",
  });
  const reminderKey = (id) => "reminder:" + id;
  function plan(data, incoming) {
    const changes = [],
      conflicts = [];
    let unchanged = 0;
    const byId = new Map(data.items.map((i) => [i.id, i]));
    function compare(old, next, same, id) {
      const edit = { old, next, id };
      if (!old) changes.push(edit);
      else if (!same) conflicts.push(edit);
      else unchanged++;
    }
    for (const next of incoming.days) {
      const old = data.days[next.date];
      compare(old, next, old?.status === next.status && old.count === next.count, next.date);
    }
    for (const next of incoming.reminders) {
      const id = reminderKey(next.id),
        old = byId.get(id);
      compare(old, next, old?.text === next.text, id);
    }
    return { changes, conflicts, unchanged };
  }
  function apply(data, edits) {
    const byId = new Map(data.items.map((i) => [i.id, i]));
    for (const { id, next } of edits) {
      if (next.date) data.days[id] = next;
      else if (byId.has(id)) byId.get(id).text = next.text;
      else
        data.items.push({
          id,
          kind: "Reminder",
          title: "",
          text: next.text,
          tags: [],
          favorite: false,
          enabled: true,
          shown: 0,
        });
    }
  }
  function counts(days) {
    let sober = 0,
      slipped = 0,
      falls = 0,
      unknown = 0;
    for (const day of days) {
      if (day.status === "sober") sober++;
      else {
        slipped++;
        falls += day.count ?? 1;
        if (day.count === null) unknown++;
      }
    }
    return { sober, slipped, falls, unknown, recorded: days.length };
  }
  function stats(data, month, today) {
    const dates = Object.keys(data.days)
      .filter((d) => d <= today)
      .sort();
    let last,
      run = 0,
      longest = 0;
    for (const date of dates) {
      if (data.days[date].status === "slip") run = 0;
      else run = last && add(last, 1) === date ? run + 1 : 1;
      longest = Math.max(longest, run);
      last = date;
    }
    const start = add(today, -29);
    const rows = dates.map((d) => data.days[d]);
    return {
      month: counts(rows.filter((r) => r.date.slice(0, 7) === month)),
      recent: counts(rows.filter((r) => r.date >= start)),
      all: counts(rows),
      current: last && last >= add(today, -1) ? run : 0,
      last,
      longest,
      run,
    };
  }
  function pending(data, date, today) {
    requireValid(validDate(date, today), "Choose a night through today.");
    if (!data.nights[date] || data.nights[date].answer === "unknown") {
      data.nights[date] = { answer: "pending", asked: false };
    }
  }
  function due(data, { today, hour }) {
    const date = add(today, -1),
      record = data.nights[date];
    return hour >= 5 && record?.answer === "pending" && !record.asked ? date : null;
  }
  function correct(data, old, date, answer, time) {
    requireValid(
      validDate(date, time.today) &&
        Object.hasOwn(data.nights, old) &&
        ["yes", "no", "unknown", "pending"].includes(answer),
      "Select a valid night and answer.",
    );
    requireValid(
      !["yes", "no"].includes(answer) || date < time.night,
      "Confirm only after the night has ended (5 AM Eastern).",
    );
    requireValid(
      date === old || !data.nights[date],
      "That night already has a record. Edit it separately.",
    );
    delete data.nights[old];
    data.nights[date] = { answer, asked: answer !== "pending" || date < time.night };
  }
  function rewards(data) {
    const points = Object.values(data.nights).filter((n) => n.answer === "yes").length;
    return { points, badges: levels.filter((n) => n <= points) };
  }
  function choose(items, mood, seen, previousKind, random = Math.random) {
    if (seen.size >= 3) return null;
    const available = items.filter((i) => i.enabled && !seen.has(i.id));
    const matches = mood ? available.filter((i) => i.tags.includes(mood)) : [];
    const pool = matches.length ? matches : available;
    const different = pool.filter((i) => i.kind !== previousKind);
    const ranked = (different.length ? different : pool).sort((a, b) => a.shown - b.shown);
    // A weighted draw keeps older items likely without fixing the sequence.
    const weights = ranked.map((i, k) => (i.favorite ? 1.3 : 1) * (i.shown ? 1 - k / ranked.length : 2));
    let draw = random() * weights.reduce((sum, n) => sum + n, 0);
    return ranked.find((_, i) => (draw -= weights[i]) <= 0) || ranked[0] || null;
  }
  function durationAllowed(kind, seconds) {
    return Number.isFinite(seconds) && seconds > 0 && (kind !== "Video" || seconds <= 360);
  }
  return {
    zone,
    levels,
    now,
    utc,
    add,
    monthBy,
    validDate,
    validateDay,
    parseImport,
    empty,
    plan,
    apply,
    counts,
    stats,
    pending,
    due,
    correct,
    rewards,
    choose,
    durationAllowed,
  };
})();
if (typeof module !== "undefined") module.exports = CalendarModel;
