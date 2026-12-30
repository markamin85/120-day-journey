const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../pause/model.js");
const Vault = require("../pause/vault.js");
const today = "2001-01-31";
const sober = (date) => ({ date, status: "sober", count: 0 });
const slip = (date, count) => ({ date, status: "slip", count });
const json = (days, reminders = []) => ({ version: 1, calendarTimeZone: M.zone, days, reminders });
const merge = (data, raw) => {
  const plan = M.plan(data, M.parseImport(raw, today));
  M.apply(data, plan.changes);
  return plan;
};

test("plain calendar keys, leap years, DST and early morning in New York", () => {
  assert.equal(M.add("2000-02-28", 1), "2000-02-29");
  assert.equal(M.add("2001-02-28", 1), "2001-03-01");
  assert.equal(M.add("2001-04-01", 1), "2001-04-02");
  assert.equal(M.monthBy("2001-01", -1), "2000-12");
  assert.equal(M.now(new Date("2001-01-01T04:59Z")).today, "2000-12-31");
  assert.equal(M.now(new Date("2001-01-01T05:01Z")).night, "2000-12-31");
  assert.equal(M.now(new Date("2001-01-01T10:00Z")).night, "2001-01-01");
  assert.equal(M.now(new Date("2001-07-01T08:59Z")).night, "2001-06-30");
});
test("bad counts, shapes, duplicates, impossible and future dates fail as a unit", () => {
  for (const row of [
    sober("2000-02-31"),
    sober("2001-02-01"),
    sober("2001-01-2"),
    { ...sober(today), count: 1 },
    ...[0, -2, 1.5, "3", undefined, Infinity].map((c) => slip(today, c)),
  ]) {
    assert.throws(() => M.parseImport(json([sober("2000-12-31"), row]), today));
  }
  for (const raw of [
    {},
    null,
    { ...json([]), version: 2 },
    { ...json([]), calendarTimeZone: "UTC" },
    json([sober(today), slip(today, 2)]),
    json([], [{ id: "x", text: 2 }]),
  ]) {
    assert.throws(() => M.parseImport(raw, today));
  }
});
test("explicit conflict selection preserves unrelated entries and reminder settings", () => {
  const d = M.empty();
  const r = { id: "__proto__", text: "   <i>Example</i>\n" };
  const input = json([{ ...sober(today), extra: 7 }, sober(today)], [r, r]);
  assert.equal(merge(d, input).changes.length, 2);
  assert.equal(merge(d, input).unchanged, 2);
  assert.equal(d.items.length, 1);
  assert.deepEqual(d.days[today], sober(today));
  d.items[0].enabled = false;
  const result = merge(d, json([slip(today, null)], [{ ...r, text: "Edited" }]));
  assert.equal(result.conflicts.length, 2);
  assert.equal(d.items[0].text, r.text);
  M.apply(d, [result.conflicts[1]]);
  assert.equal(d.items[0].text, "Edited");
  assert.equal(d.items[0].enabled, false);
  assert.equal(d.days[today].status, "sober");
});
test("month and year boundaries, missing dates, lower bound and coverage", () => {
  const d = M.empty();
  const days = Array.from({ length: 33 }, (_, i) => sober(M.add("2000-12-30", i)));
  merge(d, json(days));
  const stats = () => M.stats(d, "2001-01", today);
  assert.equal(stats().current, 33);
  assert.equal(stats().month.sober, 31);
  delete d.days[today];
  assert.equal(stats().current, 32);
  assert.equal(stats().last, "2001-01-30");
  delete d.days["2001-01-30"];
  assert.equal(stats().current, 0);
  d.days[today] = sober(today);
  d.days["2001-01-03"] = slip("2001-01-03", 2);
  d.days["2001-01-02"] = slip("2001-01-02", null);
  assert.equal(stats().current, 1);
  assert.equal(stats().longest, 26);
  assert.deepEqual(stats().recent, { recorded: 29, sober: 27, slipped: 2, falls: 3, unknown: 1 });
  assert.equal(M.stats(d, "2000-12", today).longest, 26);
  assert.deepEqual(M.rewards(d), { points: 0, badges: [] });
});
test("one night per date, unknown when missed, later and corrections", () => {
  const d = M.empty();
  const before = M.now(new Date("2001-02-01T06:30Z"));
  const after = M.now(new Date("2001-02-01T13:30Z"));
  M.pending(d, today, today);
  M.pending(d, before.night, before.today);
  assert.equal(M.due(d, before), null);
  assert.throws(() => M.correct(d, today, today, "yes", before));
  assert.equal(M.due(d, after), today);
  d.nights[today].asked = true;
  assert.equal(M.due(d, after), null);
  assert.equal(M.rewards(d).points, 0);
  M.correct(d, today, today, "yes", after);
  M.pending(d, today, today);
  M.correct(d, today, today, "yes", after);
  assert.equal(M.rewards(d).points, 1);
  M.correct(d, today, "2001-01-30", "no", after);
  assert.equal(M.rewards(d).points, 0);
  assert.equal(d.nights[today], undefined);
  M.pending(d, today, today);
  assert.throws(() => M.correct(d, today, "2001-01-30", "yes", after));
  assert.throws(() => M.pending(d, "2001-02-02", today));
  assert.deepEqual(d.days, {});
});
test("milestone badges survive setbacks, corrections reconcile", () => {
  const d = M.empty();
  const time = { today, night: today };
  for (let n = 1; n <= 30; n++) {
    const day = M.add("2000-12-30", n);
    M.pending(d, day, today);
    M.correct(d, day, day, "yes", time);
    assert.deepEqual(M.rewards(d), { points: n, badges: [3, 7, 14, 30].filter((v) => v <= n) });
  }
  M.pending(d, "2001-01-30", today);
  M.correct(d, "2001-01-30", "2001-01-30", "no", time);
  d.days[today] = slip(today, null);
  assert.equal(M.rewards(d).points, 30);
  M.correct(d, "2001-01-10", "2001-01-10", "unknown", time);
  assert.deepEqual(M.rewards(d), { points: 29, badges: [3, 7, 14] });
});
test("mood preference, category rotation, skip, no repeat, hard cap and empty", () => {
  const items = Array.from({ length: 6 }, (_, i) => ({
    id: i,
    tags: i < 2 ? ["sample"] : [],
    shown: i,
    enabled: i !== 0,
    kind: i % 2 ? "Journal" : "Photo",
  }));
  const seen = new Set();
  assert.equal(M.choose([], null, seen), null);
  assert.equal(M.choose(items, "sample", seen, "", () => 0).id, 1);
  seen.add(1);
  const second = M.choose(items, null, seen, "Journal", () => 0);
  assert.equal(second.id, 2);
  seen.add(second.id);
  seen.add(M.choose(items, null, seen, second.kind, () => 0).id);
  assert.equal(seen.size, 3);
  assert.equal(M.choose(items, null, seen), null);
});
test("six minutes inclusive, require known length", () => {
  for (const t of [360.001, 361, Infinity, 0, NaN, -1])
    assert.equal(M.durationAllowed("Video", t), false);
  assert.equal(M.durationAllowed("Video", 360), true);
  assert.equal(M.durationAllowed("Voice memo", 420), true);
});
test("encrypted backup restores records and a multi-part file, rejects wrong password and truncation", async () => {
  const data = M.empty(),
    pass = "fictional test phrase",
    salt = Array.from(Vault.random(16));
  const key = await Vault.derive(pass, salt);
  const id = Vault.uuid();
  data.items.push({ id, mime: "video/mp4", title: "Sample file" });
  const body = new Blob([new Uint8Array(4200000), "Sample data"]);
  const file = await Vault.transform(key, body, id);
  const head = await Vault.seal(data, key, salt);
  const backup = Vault.backup(head, [[id, file]]);
  assert.ok(!(await backup.text()).includes("Sample"));
  const restored = await Vault.unpack(backup, pass);
  assert.deepEqual(restored.data, data);
  assert.equal((await Vault.transform(restored.key, restored.files[0][1], id, true)).size, body.size);
  await assert.rejects(Vault.unpack(backup, "wrong"));
  await assert.rejects(Vault.unpack(backup.slice(0, -5), pass));
});
