import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TYPES, DEFAULTS, sessionKey, isEmptySet, isEmptySession, tidy, prefillFrom,
  lastSessionBefore, nextLogged, lastExerciseBefore, knownExercises, newExercise, beats, bestSet,
  fmtSet, parseNum, fmtDate, weekdayName, todayIso, migrateLegacy, weekStart, weeksAgo,
  weeksAgoLabel, weeklyTotals, exerciseStats, statsForType, sparkPoints, sessionSummary,
  reopenSession, stopSession, addPushups, weekPushups, dailyPushups, wallSitCount,
  wallSitSec, wallSitSuggestion, WALL_SIT_SEC, bubbles, moveBubble, orderOf, removeExercise,
  addedExercise, newSit, sitSpot,
} from "../logic.js";

const set = (kg, val) => ({ kg, val });
const BLANK = set(null, null);
const ex = (name, sets, unit = "reps") => ({ name, unit, sets });
const sess = (date, type, exercises, note = "") => ({ date, type, exercises, note, updatedAt: null });
const db = (...list) => Object.fromEntries(list.map((s) => [sessionKey(s.date, s.type), s]));
const SAMPLE = sess("2026-10-10", "legs", [ex("Squat", [set(80, 6), set(70, 6)]), ex("Wallsit", [set(22, 40)], "sec"), ex("Hips", [BLANK], "sec")]);

/* ---------- the three lists ---------- */

test("three workout types, in the order he picks from", () => {
  assert.deepEqual(TYPES, ["push", "pull", "legs"]);
});

test("the default lists come from his notes, with the right units", () => {
  const names = (t) => DEFAULTS[t].map((e) => e.name);
  assert.deepEqual(names("legs"), ["Squat", "Romanian Deadlift", "Split Squat", "Weighted Jumps", "Calves", "Wallsit", "Split squat L", "Split squat R", "Hips"]);
  assert.deepEqual(names("push"), ["Handstand max hold", "Parallettes handstand", "HSPU", "90° HSPU"]);
  assert.deepEqual(names("pull"), ["Front lever", "FL max dropsets", "FL negatives", "1 arm pull up, band", "1 arm pull up, machine", "Weighted pull ups"]);
  const unit = (t, n) => DEFAULTS[t].find((e) => e.name === n).unit;
  assert.equal(unit("legs", "Squat"), "reps");
  assert.equal(unit("legs", "Wallsit"), "sec");
  assert.equal(unit("push", "Handstand max hold"), "sec");
  assert.equal(unit("push", "HSPU"), "reps");
  assert.equal(unit("pull", "Weighted pull ups"), "reps");
});

test("every exercise defaults to 2 sets, except Wallsit with 1 and Hips with none", () => {
  for (const t of TYPES) {
    for (const e of DEFAULTS[t]) {
      const want = e.name === "Wallsit" ? 1 : e.name === "Hips" ? 0 : 2;
      assert.equal(e.sets, want, e.name);
    }
  }
});

/* ---------- finding the right session ---------- */

test("lastSessionBefore stays inside the workout type", () => {
  const s = db(
    sess("2026-10-01", "legs", [ex("Squat", [set(60, 5)])]),
    sess("2026-10-10", "pull", [ex("Weighted pull ups", [set(20, 8)])]),
    sess("2026-11-01", "legs", [ex("Squat", [set(70, 5)])]),
  );
  assert.equal(lastSessionBefore(s, "legs", "2026-11-04").date, "2026-11-01");
  assert.equal(lastSessionBefore(s, "legs", "2026-11-01").date, "2026-10-01");
  assert.equal(lastSessionBefore(s, "pull", "2026-11-04").date, "2026-10-10");
  assert.equal(lastSessionBefore(s, "push", "2026-11-04"), null);
  assert.equal(lastSessionBefore(s, "legs", "2026-10-01"), null);
});

test("lastSessionBefore skips a session he cleared out", () => {
  const s = db(sess("2026-10-10", "legs", [ex("Squat", [set(60, 5)])]), sess("2026-11-01", "legs", [ex("Squat", [BLANK])]));
  assert.equal(lastSessionBefore(s, "legs", "2026-11-04").date, "2026-10-10");
});

test("nextLogged walks forward inside the type and ends on today", () => {
  const s = db(
    sess("2026-10-01", "legs", [ex("Squat", [set(60, 5)])]),
    sess("2026-10-05", "pull", [ex("Weighted pull ups", [set(20, 8)])]),
    sess("2026-10-10", "legs", [ex("Squat", [set(60, 5)])]),
  );
  assert.equal(nextLogged(s, "legs", "2026-10-01", "2026-11-04"), "2026-10-10");
  assert.equal(nextLogged(s, "legs", "2026-10-10", "2026-11-04"), "2026-11-04");
  assert.equal(nextLogged(s, "legs", "2026-11-04", "2026-11-04"), null);
});

test("a day can hold one session of each type", () => {
  assert.notEqual(sessionKey("2026-11-04", "push"), sessionKey("2026-11-04", "pull"));
});

/* ---------- the copy-paste ---------- */

test("prefillFrom copies the last session: same numbers, new date, no note, nothing shared", () => {
  const last = sess("2026-10-10", "pull", [ex("Weighted pull ups", [set(20, 8), set(20, 6)])], "felt heavy");
  const next = prefillFrom(last, "2026-11-04", "pull");
  assert.equal(next.date, "2026-11-04");
  assert.equal(next.type, "pull");
  assert.equal(next.note, "");
  assert.deepEqual(next.exercises[0].sets, [set(20, 8), set(20, 6)]);
  next.exercises[0].sets[0].kg = 999;
  assert.equal(last.exercises[0].sets[0].kg, 20);
});

test("prefillFrom keeps exercises he added and leaves out ones he removed", () => {
  const last = sess("2026-10-10", "push", [ex("Planche lean", [set(null, 20)], "sec")]);
  const next = prefillFrom(last, "2026-11-04", "push");
  assert.deepEqual(next.exercises.map((e) => e.name), ["Planche lean"]);
  assert.equal(next.exercises[0].unit, "sec");
});

test("prefillFrom drops blank sets, gives an exercise with no numbers ever its default rows, and leaves Hips with none", () => {
  const last = sess("2026-10-10", "legs", [
    ex("Squat", [set(60, 5), BLANK, set(50, 5)]),
    ex("Calves", [BLANK]),
    ex("Hips", [BLANK], "sec"),
  ]);
  const next = prefillFrom(last, "2026-11-04", "legs");
  assert.deepEqual(next.exercises[0].sets, [set(60, 5), set(50, 5)]);
  assert.deepEqual(next.exercises[1].sets, [BLANK, BLANK]);
  assert.deepEqual(next.exercises[2].sets, []);
});

test("prefillFrom with nothing before starts from the default list, blank", () => {
  const next = prefillFrom(null, "2026-11-04", "pull");
  assert.equal(next.exercises.length, DEFAULTS.pull.length);
  const neg = next.exercises.find((e) => e.name === "FL negatives");
  assert.equal(neg.sets.length, 2);
  assert.deepEqual(neg.sets[0], BLANK);
});

/* ---------- last time, per exercise ---------- */

test("lastExerciseBefore finds it even if the last session skipped it, because he goes random", () => {
  const s = db(
    sess("2026-10-01", "pull", [ex("FL negatives", [set(null, 3)])]),
    sess("2026-10-20", "pull", [ex("Weighted pull ups", [set(20, 8)])]),
  );
  assert.deepEqual(lastExerciseBefore(s, "FL negatives", "reps", "2026-11-04").sets, [set(null, 3)]);
  assert.equal(lastExerciseBefore(s, "FL negatives", "reps", "2026-10-01"), null);
});

test("lastExerciseBefore ignores case, needs the same unit, and skips blank sets", () => {
  const s = db(
    sess("2026-10-01", "legs", [ex("Hips", [set(5, 30)], "sec")]),
    sess("2026-10-20", "legs", [ex("Hips", [BLANK], "sec")]),
  );
  assert.deepEqual(lastExerciseBefore(s, " hips ", "sec", "2026-11-04").sets, [set(5, 30)]);
  assert.equal(lastExerciseBefore(s, "Hips", "reps", "2026-11-04"), null);
});

test("newExercise brings back old numbers if he has done it before, otherwise one blank set", () => {
  const s = db(sess("2026-10-01", "pull", [ex("Muscle up", [set(null, 5), set(null, 4)])]));
  assert.deepEqual(newExercise(s, "  muscle up ", "reps", "2026-11-04", false).sets, [set(null, 5), set(null, 4)]);
  assert.equal(newExercise(s, "  muscle up ", "reps", "2026-11-04", false).name, "Muscle up");
  const fresh = newExercise(s, "Dips", "reps", "2026-11-04", true);
  assert.deepEqual(fresh, { name: "Dips", unit: "reps", weighted: true, sets: [BLANK, BLANK] });
});

test("knownExercises offers the defaults plus anything he has added to that type", () => {
  const s = db(sess("2026-10-01", "push", [ex("Planche lean", [set(null, 20)], "sec")]), sess("2026-10-02", "pull", [ex("Muscle up", [set(null, 5)])]));
  const known = knownExercises(s, "push");
  assert.ok(known.some((e) => e.name === "HSPU" && e.unit === "reps" && e.weighted === false));
  assert.ok(known.some((e) => e.name === "Planche lean" && e.unit === "sec"));
  assert.ok(!known.some((e) => e.name === "Muscle up"));
  assert.equal(known.filter((e) => e.name === "HSPU").length, 1);
});

/* ---------- better or worse ---------- */

test("beats: more kg, or the same kg and more reps/sec", () => {
  const last = set(80, 10);
  assert.equal(beats(set(85, 8), last), true);
  assert.equal(beats(set(80, 11), last), true);
  assert.equal(beats(set(80, 10), last), false);
  assert.equal(beats(set(80, 9), last), false);
  assert.equal(beats(set(75, 20), last), false);
});

test("beats: nothing to compare means false", () => {
  assert.equal(beats(set(85, 8), null), false);
  assert.equal(beats(set(85, 8), BLANK), false);
  assert.equal(beats(BLANK, set(80, 10)), false);
});

test("beats: no weight counts as zero, so bodyweight and holds still compare", () => {
  assert.equal(beats(set(null, 40), set(null, 30)), true);
  assert.equal(beats(set(10, 30), set(null, 30)), true);
});

test("bestSet picks the best real set, or null", () => {
  assert.deepEqual(bestSet([set(60, 5), set(70, 3), BLANK, set(70, 2)]), set(70, 3));
  assert.equal(bestSet([BLANK]), null);
  assert.equal(bestSet([]), null);
});

test("fmtSet is short enough for the Last column", () => {
  assert.equal(fmtSet(set(80, 10), "reps"), "80 × 10");
  assert.equal(fmtSet(set(22, 40), "sec"), "22 × 40s");
  assert.equal(fmtSet(set(80, null), "reps"), "80 kg");
  assert.equal(fmtSet(set(null, 10), "reps"), "10 reps");
  assert.equal(fmtSet(set(null, 50), "sec"), "50s");
  assert.equal(fmtSet(BLANK, "sec"), "");
  assert.equal(fmtSet(null, "reps"), "");
});

/* ---------- small things ---------- */

test("fmtDate writes dates the way his note does", () => {
  assert.equal(fmtDate("2026-10-10"), "10.10.26");
  assert.equal(fmtDate("2026-11-04"), "04.11.26");
});

test("weekdayName and todayIso", () => {
  assert.equal(weekdayName("2026-11-04"), "Wednesday");
  assert.equal(todayIso(new Date(2026, 0, 5)), "2026-01-05");
});

test("parseNum takes both decimal separators and refuses junk", () => {
  assert.equal(parseNum("120"), 120);
  assert.equal(parseNum("27,5"), 27.5);
  assert.equal(parseNum("27.5"), 27.5);
  assert.equal(parseNum(" 8 "), 8);
  assert.equal(parseNum("0"), 0);
  assert.equal(parseNum(""), null);
  assert.equal(parseNum("."), null);
  assert.equal(parseNum("abc"), null);
  assert.equal(parseNum("1.2.3"), null);
  assert.equal(parseNum("-5"), null);
});

test("isEmptySet and isEmptySession", () => {
  assert.equal(isEmptySet(BLANK), true);
  assert.equal(isEmptySet(set(0, null)), false);
  assert.equal(isEmptySession(sess("2026-11-01", "legs", [ex("Squat", [BLANK])])), true);
  assert.equal(isEmptySession(sess("2026-11-01", "legs", [])), true);
  assert.equal(isEmptySession(sess("2026-11-01", "legs", [ex("Squat", [BLANK])], "sick")), false);
  assert.equal(isEmptySession(sess("2026-11-01", "legs", [ex("Squat", [set(60, 5)])])), false);
});

test("tidy removes abandoned sets and empty sessions, and never loses numbers", () => {
  const s = db(
    sess("2026-10-10", "legs", [ex("Squat", [set(60, 5), BLANK, set(50, 5), BLANK]), ex("Hips", [BLANK], "sec")]),
    sess("2026-11-01", "legs", [ex("Squat", [BLANK])]),
  );
  const out = tidy(s);
  assert.deepEqual(Object.keys(out), [sessionKey("2026-10-10", "legs")]);
  const kept = out[sessionKey("2026-10-10", "legs")];
  assert.deepEqual(kept.exercises[0].sets, [set(60, 5), set(50, 5)]);
  assert.deepEqual(kept.exercises[1].sets, []);
});

/* ---------- moving the first version's data ---------- */

test("migrateLegacy turns old leg days into leg sessions without losing a number", () => {
  const days = {
    "2026-10-10": {
      date: "2026-10-10",
      note: "good one",
      updatedAt: "2026-10-10T18:00:00Z",
      ex: {
        squat: [{ kg: 85, reps: 10 }, { kg: 70, reps: 8 }],
        rdl: [{ kg: 61, reps: 7 }],
        split: [{ kg: null, reps: null }],
        jumps: [{ kg: 31, reps: 9 }],
        calves: [{ kg: 47.5, reps: 12 }],
        iso: [{ name: "Wallsit", kg: 22, sec: 40 }, { name: "Hips", kg: null, sec: null }],
      },
    },
  };
  const out = migrateLegacy(days);
  const s = out[sessionKey("2026-10-10", "legs")];
  assert.equal(s.type, "legs");
  assert.equal(s.note, "good one");
  const find = (n) => s.exercises.find((e) => e.name === n);
  assert.deepEqual(find("Squat").sets, [set(85, 10), set(70, 8)]);
  assert.deepEqual(find("Calves").sets, [set(47.5, 12)]);
  assert.equal(find("Wallsit").unit, "sec");
  assert.deepEqual(find("Wallsit").sets, [set(22, 40)]);
  assert.deepEqual(find("Hips").sets, [BLANK]);
  assert.deepEqual(s.exercises.map((e) => e.name), ["Squat", "Romanian Deadlift", "Split Squat", "Weighted Jumps", "Calves", "Wallsit", "Hips"]);
});

/* ---------- weeks, Monday to Sunday ---------- */

test("weeks run Monday to Sunday", () => {
  assert.equal(weekStart("2026-11-04"), "2026-11-02");
  assert.equal(weekStart("2026-11-02"), "2026-11-02");
  assert.equal(weekStart("2026-11-08"), "2026-11-02");
  assert.equal(weekStart("2027-01-01"), "2026-12-28");
});

test("weeksAgo counts calendar weeks, across the clock change too", () => {
  assert.equal(weeksAgo("2026-11-04", "2026-11-04"), 0);
  assert.equal(weeksAgo("2026-11-02", "2026-11-08"), 0);
  assert.equal(weeksAgo("2026-11-01", "2026-11-02"), 1);
  assert.equal(weeksAgo("2026-10-10", "2026-11-04"), 4);
});

test("weeksAgoLabel", () => {
  assert.equal(weeksAgoLabel(0), "this wk");
  assert.equal(weeksAgoLabel(1), "last wk");
  assert.equal(weeksAgoLabel(3), "3 wks ago");
});

test("weeklyTotals counts sessions and real sets across all types, oldest week first", () => {
  const s = db(
    sess("2026-11-03", "legs", [ex("Squat", [set(60, 5), set(50, 5), BLANK])]),
    sess("2026-11-04", "pull", [ex("Weighted pull ups", [set(20, 8)])]),
    sess("2026-10-28", "push", [ex("HSPU", [set(null, 5)])]),
    sess("2026-11-01", "legs", [ex("Squat", [BLANK])]),
  );
  const w = weeklyTotals(s, "2026-11-04", 8);
  assert.equal(w.length, 8);
  assert.deepEqual(w[7], { weeksAgo: 0, sessions: 2, sets: 3 });
  assert.deepEqual(w[6], { weeksAgo: 1, sessions: 1, sets: 1 });
  assert.deepEqual(w[0], { weeksAgo: 7, sessions: 0, sets: 0 });
});

/* ---------- PRs and comparing weeks ---------- */

const squatHistory = db(
  sess("2026-09-01", "legs", [ex("Squat", [set(90, 3)])]), // older than the 8-week window
  sess("2026-10-12", "legs", [ex("Squat", [set(60, 5)])]),
  sess("2026-10-28", "legs", [ex("Squat", [set(70, 8), set(60, 8)])]),
  sess("2026-11-03", "legs", [ex("Squat", [set(80, 5)])]),
);

test("the PR is the best set ever, even from before the chart window, with its date", () => {
  const st = exerciseStats(squatHistory, "Squat", "reps", "2026-11-04");
  assert.deepEqual(st.pr, { set: set(90, 3), date: "2026-09-01" });
});

test("a tied PR keeps the date he first hit it", () => {
  const s = db(sess("2026-10-01", "legs", [ex("Squat", [set(60, 5)])]), sess("2026-10-20", "legs", [ex("Squat", [set(60, 5)])]));
  assert.equal(exerciseStats(s, "Squat", "reps", "2026-11-04").pr.date, "2026-10-01");
});

test("the comparison uses the two most recent weeks he actually did it", () => {
  const st = exerciseStats(squatHistory, "Squat", "reps", "2026-11-04");
  assert.deepEqual(st.latest, { weeksAgo: 0, set: set(80, 5) });
  assert.deepEqual(st.previous, { weeksAgo: 1, set: set(70, 8) });
  assert.equal(st.trend, "up");
});

test("trend goes down, stays the same, or is null with one week of data", () => {
  const down = db(sess("2026-10-28", "pull", [ex("Muscle up", [set(null, 6)])]), sess("2026-11-03", "pull", [ex("Muscle up", [set(null, 4)])]));
  assert.equal(exerciseStats(down, "Muscle up", "reps", "2026-11-04").trend, "down");
  const same = db(sess("2026-10-28", "pull", [ex("Muscle up", [set(null, 6)])]), sess("2026-11-03", "pull", [ex("Muscle up", [set(null, 6)])]));
  assert.equal(exerciseStats(same, "Muscle up", "reps", "2026-11-04").trend, "same");
  const one = db(sess("2026-10-12", "pull", [ex("Muscle up", [set(null, 6)])]));
  const st = exerciseStats(one, "Muscle up", "reps", "2026-11-04");
  assert.equal(st.trend, null);
  assert.equal(st.previous, null);
  assert.equal(st.latest.weeksAgo, 3);
});

test("two sessions in one week count as that week's best", () => {
  const s = db(sess("2026-11-02", "legs", [ex("Squat", [set(60, 5)])]), sess("2026-11-04", "legs", [ex("Squat", [set(50, 5)])]));
  const st = exerciseStats(s, "Squat", "reps", "2026-11-04");
  assert.deepEqual(st.latest.set, set(60, 5));
  assert.equal(st.previous, null);
});

test("weekly holds each week's best, oldest first, null for weeks he skipped it", () => {
  const st = exerciseStats(squatHistory, "Squat", "reps", "2026-11-04");
  assert.equal(st.weekly.length, 8);
  assert.deepEqual(st.weekly[7], set(80, 5));
  assert.deepEqual(st.weekly[6], set(70, 8));
  assert.equal(st.weekly[5], null);
  assert.deepEqual(st.weekly[4], set(60, 5));
  assert.equal(st.weekly[0], null);
});

test("statsForType lists that type's exercises, most recently done first, skipping blanks", () => {
  const s = db(
    sess("2026-10-12", "legs", [ex("Squat", [set(60, 5)]), ex("Hips", [BLANK], "sec")]),
    sess("2026-11-03", "legs", [ex("Calves", [set(50, 10)])]),
    sess("2026-11-04", "pull", [ex("Muscle up", [set(null, 5)])]),
  );
  assert.deepEqual(statsForType(s, "legs", "2026-11-04").map((e) => e.name), ["Calves", "Squat"]);
  assert.deepEqual(statsForType(s, "push", "2026-11-04"), []);
});

test("sparkPoints: better sets sit higher, gaps are skipped, a flat line sits in the middle", () => {
  const pts = sparkPoints([null, set(60, 5), null, set(70, 5)], 300, 60, 10);
  assert.equal(pts.length, 2);
  assert.equal(pts[0].i, 1);
  assert.equal(pts[1].i, 3);
  assert.equal(pts[1].x, 290);
  assert.ok(pts[1].y < pts[0].y);
  assert.equal(sparkPoints([set(60, 5), set(60, 5)], 300, 60, 10)[0].y, 30);
  const reps = sparkPoints([set(60, 5), set(60, 6)], 300, 60, 10);
  assert.ok(reps[1].y < reps[0].y, "same weight, more reps still goes up");
  assert.deepEqual(sparkPoints([null, null], 300, 60, 10), []);
});

/* ---------- the summary when he saves a workout ---------- */

const today = (exercises) => sess("2026-11-04", "legs", exercises);

test("sessionSummary counts real sets only", () => {
  const s = today([ex("Squat", [set(60, 5), BLANK, set(50, 5)]), ex("Hips", [BLANK], "sec")]);
  assert.equal(sessionSummary(db(s), s).sets, 2);
});

test("beating the best ever is a new PR, with the set that did it", () => {
  const before = sess("2026-10-10", "legs", [ex("Squat", [set(80, 10)])]);
  const s = today([ex("Squat", [set(85, 8), set(70, 8)])]);
  assert.deepEqual(sessionSummary(db(before, s), s).prs, [{ name: "Squat", unit: "reps", set: set(85, 8) }]);
});

test("the first time ever is not a PR, because there is nothing to beat", () => {
  const s = today([ex("Squat", [set(85, 8)])]);
  assert.deepEqual(sessionSummary(db(s), s).prs, []);
});

test("matching the best is not a PR, and neither is only beating last time", () => {
  const old = sess("2026-09-01", "legs", [ex("Squat", [set(90, 3)])]);
  const last = sess("2026-10-10", "legs", [ex("Squat", [set(80, 10)])]);
  const beatsLastOnly = today([ex("Squat", [set(85, 8)])]);
  assert.deepEqual(sessionSummary(db(old, last, beatsLastOnly), beatsLastOnly).prs, []);
  const matches = today([ex("Squat", [set(90, 3)])]);
  assert.deepEqual(sessionSummary(db(old, last, matches), matches).prs, []);
});

test("later sessions don't count against a PR when looking back at an old one", () => {
  const s = sess("2026-10-10", "legs", [ex("Squat", [set(80, 10)])]);
  const earlier = sess("2026-10-01", "legs", [ex("Squat", [set(70, 10)])]);
  const later = sess("2026-11-01", "legs", [ex("Squat", [set(100, 1)])]);
  assert.equal(sessionSummary(db(earlier, s, later), s).prs.length, 1);
});

/* ---------- kg only where it belongs ---------- */

const weighted = (t) => DEFAULTS[t].filter((e) => e.weighted).map((e) => e.name);

test("in push and pull only the machine and weighted pull ups have kg; every leg exercise does", () => {
  assert.deepEqual(weighted("push"), []);
  assert.deepEqual(weighted("pull"), ["1 arm pull up, machine", "Weighted pull ups"]);
  assert.equal(weighted("legs").length, DEFAULTS.legs.length);
});

test("a blank start copies the kg rule from the default list", () => {
  const next = prefillFrom(null, "2026-11-04", "pull");
  assert.equal(next.exercises.find((e) => e.name === "Weighted pull ups").weighted, true);
  assert.equal(next.exercises.find((e) => e.name === "FL negatives").weighted, false);
});

test("starting from last time keeps each exercise's kg rule", () => {
  const last = sess("2026-10-10", "pull", [{ ...ex("Weighted dips", [set(20, 8)]), weighted: true }, { ...ex("Muscle up", [set(null, 5)]), weighted: false }]);
  const next = prefillFrom(last, "2026-11-04", "pull");
  assert.deepEqual(next.exercises.map((e) => e.weighted), [true, false]);
});

test("loading old data: default push and pull lose their kg, weighted pull ups keep theirs", () => {
  const s = db(sess("2026-11-03", "pull", [ex("FL negatives", [set(5, 3)]), ex("Weighted pull ups", [set(20, 8)])]));
  const [neg, wpu] = tidy(s)[sessionKey("2026-11-03", "pull")].exercises;
  assert.equal(neg.weighted, false);
  assert.deepEqual(neg.sets, [set(null, 3)]);
  assert.equal(wpu.weighted, true);
  assert.deepEqual(wpu.sets, [set(20, 8)]);
});

test("loading old data: an exercise he added keeps kg only if he logged some, nothing is lost", () => {
  const s = db(sess("2026-11-03", "push", [ex("Weighted dips", [set(20, 8)]), ex("Planche lean", [set(null, 20)], "sec")]));
  const [dips, lean] = tidy(s)[sessionKey("2026-11-03", "push")].exercises;
  assert.equal(dips.weighted, true);
  assert.deepEqual(dips.sets, [set(20, 8)]);
  assert.equal(lean.weighted, false);
});

test("loading old data: legs always keep kg, and a choice he already made is left alone", () => {
  const s = db(
    sess("2026-11-03", "legs", [ex("Squat", [set(60, 5)]), ex("Calves", [BLANK])]),
    sess("2026-11-04", "pull", [{ ...ex("FL negatives", [set(5, 3)]), weighted: true }]),
  );
  const out = tidy(s);
  assert.equal(out[sessionKey("2026-11-03", "legs")].exercises[1].weighted, true);
  assert.deepEqual(out[sessionKey("2026-11-04", "pull")].exercises[0].sets, [set(5, 3)]);
});

test("a phone that saved the machine without kg gets the kg field back, and it carries forward", () => {
  const old = sess("2026-11-04", "pull", [{ ...ex("1 arm pull up, machine", [set(null, 5)]), weighted: false }]);
  const loaded = tidy(db(old))[sessionKey("2026-11-04", "pull")];
  assert.equal(loaded.exercises[0].weighted, true);
  assert.deepEqual(loaded.exercises[0].sets, [set(null, 5)]);
  assert.equal(prefillFrom(loaded, "2026-11-05", "pull").exercises[0].weighted, true);
});

test("adding one back without kg drops the old kg from what it brings back", () => {
  const s = db(sess("2026-10-01", "push", [{ ...ex("Dips", [set(10, 8)]), weighted: true }]));
  const added = newExercise(s, "Dips", "reps", "2026-11-04", false);
  assert.equal(added.weighted, false);
  assert.deepEqual(added.sets, [set(null, 8)]);
  assert.deepEqual(newExercise(s, "Dips", "reps", "2026-11-04", true).sets, [set(10, 8)]);
});

test("knownExercises remembers whether something he added uses kg", () => {
  const s = db(sess("2026-10-01", "push", [{ ...ex("Weighted dips", [set(20, 8)]), weighted: true }]));
  assert.equal(knownExercises(s, "push").find((e) => e.name === "Weighted dips").weighted, true);
});

/* ---------- stopping a workout ---------- */

const KEY = sessionKey("2026-11-04", "legs");

test("stopping a workout he just started removes it completely", () => {
  const started = prefillFrom(SAMPLE, "2026-11-04", "legs");
  started.exercises[0].sets[0].kg = 999;
  const all = db(SAMPLE, started);
  const out = stopSession(all, KEY);
  assert.equal(out[KEY], undefined);
  assert.ok(out[sessionKey("2026-10-10", "legs")]);
  assert.equal(SAMPLE.exercises[0].sets[0].kg, 80);
});

test("stopping after Edit undoes the edits and keeps the saved workout", () => {
  const saved = { ...today([ex("Squat", [set(85, 8)])], "legs"), note: "strong", done: true, doneAt: "2026-11-04T18:00:00Z" };
  const editing = reopenSession(saved);
  assert.equal(editing.done, false);
  editing.exercises[0].sets[0].kg = 999;
  editing.exercises.push(ex("Mistake", [set(1, 1)]));
  editing.note = "changed";
  const restored = stopSession(db(editing), KEY)[KEY];
  assert.deepEqual(restored.exercises, [ex("Squat", [set(85, 8)])]);
  assert.equal(restored.note, "strong");
  assert.equal(restored.done, true);
  assert.equal(restored.doneAt, "2026-11-04T18:00:00Z");
  assert.equal(restored.saved, undefined);
});

test("reopening twice keeps the first saved version, not a half-edited one", () => {
  const saved = { ...today([ex("Squat", [set(85, 8)])]), done: true };
  const first = reopenSession(saved);
  first.exercises[0].sets[0].kg = 999;
  const again = reopenSession(first);
  assert.deepEqual(stopSession(db(again), KEY)[KEY].exercises, [ex("Squat", [set(85, 8)])]);
});

test("clearing everything during an edit, then reloading, brings the saved workout back", () => {
  const editing = reopenSession({ ...today([ex("Squat", [set(85, 8)])]), done: true });
  editing.exercises[0].sets[0] = set(null, null);
  const out = tidy(db(editing));
  assert.deepEqual(out[KEY].exercises[0].sets, [set(85, 8)]);
  assert.equal(out[KEY].done, true);
});

/* ---------- leg day always starts with squats ---------- */

const names = (session) => session.exercises.map((e) => e.name);

test("squat moves to the top of leg day and keeps its numbers", () => {
  const last = sess("2026-10-10", "legs", [ex("Calves", [set(50, 10)]), ex("Squat", [set(80, 6), set(70, 6)])]);
  const next = prefillFrom(last, "2026-11-04", "legs", db(last));
  assert.deepEqual(names(next), ["Squat", "Calves", "Hips"]);
  assert.deepEqual(next.exercises[0].sets, [set(80, 6), set(70, 6)]);
});

test("squat comes back if the last leg day removed it, with its old numbers", () => {
  const older = sess("2026-10-01", "legs", [ex("Squat", [set(80, 6), set(70, 6)]), ex("Calves", [set(50, 10)])]);
  const last = sess("2026-10-10", "legs", [ex("Calves", [set(50, 10)])]);
  const next = prefillFrom(last, "2026-11-04", "legs", db(older, last));
  assert.deepEqual(names(next), ["Squat", "Calves", "Hips"]);
  assert.deepEqual(next.exercises[0].sets, [set(80, 6), set(70, 6)]);
  assert.equal(next.exercises[0].weighted, true);
});

test("squat with no history at all starts with 2 blank sets", () => {
  const last = sess("2026-10-10", "legs", [ex("Calves", [set(50, 10)])]);
  const next = prefillFrom(last, "2026-11-04", "legs", db(last));
  assert.equal(next.exercises[0].name, "Squat");
  assert.deepEqual(next.exercises[0].sets, [BLANK, BLANK]);
});

test("squat copies what he logged, even if that was only 1 set", () => {
  const last = sess("2026-10-10", "legs", [ex("Squat", [set(80, 6)])]);
  const next = prefillFrom(last, "2026-11-04", "legs", db(last));
  assert.deepEqual(next.exercises[0].sets, [set(80, 6)]);
});

test("squat isn't forced into push or pull", () => {
  const last = sess("2026-10-10", "pull", [ex("Muscle up", [set(null, 5)])]);
  assert.deepEqual(names(prefillFrom(last, "2026-11-04", "pull", db(last))), ["Muscle up"]);
});

/* ---------- daily push up counter ---------- */

test("addPushups adds to that day only and leaves the old counts alone", () => {
  const before = { "2026-11-03": 40 };
  const after = addPushups(before, "2026-11-04", 1);
  assert.deepEqual(after, { "2026-11-03": 40, "2026-11-04": 1 });
  assert.deepEqual(addPushups(after, "2026-11-04", 10)["2026-11-04"], 11);
  assert.deepEqual(before, { "2026-11-03": 40 });
});

test("addPushups can't go below zero, and an empty day isn't stored", () => {
  assert.deepEqual(addPushups({ "2026-11-04": 1 }, "2026-11-04", -1), {});
  assert.deepEqual(addPushups({}, "2026-11-04", -1), {});
});

test("weekPushups adds up one Monday to Sunday week", () => {
  const counts = { "2026-11-02": 20, "2026-11-04": 30, "2026-11-01": 15, "2026-10-26": 5, "2026-10-25": 100 };
  assert.equal(weekPushups(counts, "2026-11-04", 0), 50);
  assert.equal(weekPushups(counts, "2026-11-04", 1), 20);
  assert.equal(weekPushups({}, "2026-11-04", 0), 0);
});

test("dailyPushups gives one entry per day, oldest first, ending today, with 0 for empty days", () => {
  const days = dailyPushups({ "2026-11-04": 30, "2026-11-02": 20, "2026-10-01": 99 }, "2026-11-04", 4);
  assert.deepEqual(days, [
    { date: "2026-11-01", count: 0 },
    { date: "2026-11-02", count: 20 },
    { date: "2026-11-03", count: 0 },
    { date: "2026-11-04", count: 30 },
  ]);
});

test("dailyPushups stays one day apart across the clock change and new year", () => {
  const dates = (today) => dailyPushups({}, today, 3).map((d) => d.date);
  assert.deepEqual(dates("2026-10-26"), ["2026-10-24", "2026-10-25", "2026-10-26"]);
  assert.deepEqual(dates("2027-01-01"), ["2026-12-30", "2026-12-31", "2027-01-01"]);
});

/* ---------- wall sit tick between sets on leg day ---------- */

test("wall sit ticks cover the leg exercises above Calves", () => {
  const legs = prefillFrom(null, "2026-11-05", "legs");
  assert.equal(wallSitCount(legs), 4);
  assert.equal(legs.exercises[3].name, "Weighted Jumps");
  assert.equal(legs.exercises[4].name, "Calves");
});

test("an exercise he adds above Calves gets ticks too", () => {
  const legs = prefillFrom(null, "2026-11-05", "legs");
  legs.exercises.unshift(ex("Lunges", [BLANK]));
  assert.equal(wallSitCount(legs), 5);
});

test("with Calves removed, ticks still stop before the holds", () => {
  const s = sess("2026-11-05", "legs", [ex("Squat", [BLANK]), ex("Wallsit", [BLANK], "sec"), ex("Hips", [BLANK], "sec")]);
  assert.equal(wallSitCount(s), 1);
  assert.equal(wallSitCount(sess("2026-11-05", "legs", [ex("Squat", [BLANK]), ex("Lunges", [BLANK])])), 2);
});

test("no wall sit ticks in push or pull", () => {
  assert.equal(wallSitCount(prefillFrom(null, "2026-11-05", "push")), 0);
  assert.equal(wallSitCount(prefillFrom(null, "2026-11-05", "pull")), 0);
});

const ticked = (e) => ({ ...e, wallsit: true });

test("ticks don't carry over to the next session, but the numbers do", () => {
  const last = sess("2026-10-10", "legs", [ticked(ex("Squat", [set(80, 6), set(70, 6)]))]);
  const next = prefillFrom(last, "2026-11-05", "legs", db(last));
  assert.equal(next.exercises[0].wallsit, undefined);
  assert.deepEqual(next.exercises[0].sets, [set(80, 6), set(70, 6)]);
});

test("adding an exercise back doesn't bring its old tick", () => {
  const s = db(sess("2026-10-10", "legs", [ticked(ex("Lunges", [set(10, 8)]))]));
  assert.equal(newExercise(s, "Lunges", "reps", "2026-11-05", true).wallsit, undefined);
});

test("a reload keeps today's tick", () => {
  const s = db(sess("2026-11-05", "legs", [ticked(ex("Squat", [set(80, 6), set(70, 6)]))]));
  assert.equal(tidy(s, "2026-11-05")[sessionKey("2026-11-05", "legs")].exercises[0].wallsit, true);
  const saved = { ...sess("2026-11-04", "legs", [ticked(ex("Squat", [set(80, 6)]))]), done: true };
  assert.equal(tidy(db(saved), "2026-11-05")[sessionKey("2026-11-04", "legs")].exercises[0].wallsit, true);
});

test("old ticks on sets: the one after the last set moves to the exercise, the rest go", () => {
  const s = db(sess("2026-11-05", "legs", [
    ex("Squat", [{ kg: 80, val: 6, wallsit: true }, { kg: 70, val: 6, wallsit: true }]),
    ex("Calves", [{ kg: 50, val: 10, wallsit: true }, set(40, 10)]),
  ]));
  const [squat, calves] = tidy(s, "2026-11-05")[sessionKey("2026-11-05", "legs")].exercises;
  assert.equal(squat.wallsit, true);
  assert.deepEqual(squat.sets, [set(80, 6), set(70, 6)]);
  assert.equal(calves.wallsit, undefined);
  assert.deepEqual(calves.sets, [set(50, 10), set(40, 10)]);
});

test("a tick alone doesn't count as logging anything", () => {
  const s = sess("2026-11-05", "legs", [ticked(ex("Squat", [BLANK]))]);
  assert.equal(isEmptySession(s), true);
  assert.equal(sessionSummary(db(s), s).sets, 0);
});

test("ticks change no numbers", () => {
  const plain = sess("2026-11-03", "legs", [ex("Squat", [set(80, 6), set(70, 6)])]);
  const withTick = sess("2026-11-03", "legs", [ticked(ex("Squat", [set(80, 6), set(70, 6)]))]);
  assert.deepEqual(weeklyTotals(db(withTick), "2026-11-05", 8), weeklyTotals(db(plain), "2026-11-05", 8));
});

/* ---------- reopening the app mid-workout ---------- */

const TODAY = "2026-11-05";

test("reopening mid-workout keeps today's blank sets and the wall sit tick", () => {
  const s = db(sess(TODAY, "legs", [ticked(ex("Squat", [set(60, 5), BLANK, BLANK]))]));
  const out = tidy(s, TODAY)[sessionKey(TODAY, "legs")];
  assert.deepEqual(out.exercises[0].sets, [set(60, 5), BLANK, BLANK]);
  assert.equal(out.exercises[0].wallsit, true);
});

test("a workout started today with nothing typed yet is still there on reopen", () => {
  const s = db(prefillFrom(null, TODAY, "pull"));
  assert.ok(tidy(s, TODAY)[sessionKey(TODAY, "pull")]);
});

test("blank sets still tidy away once the workout is saved or the day has passed", () => {
  const saved = { ...sess(TODAY, "legs", [ex("Squat", [set(60, 5), BLANK])]), done: true };
  assert.deepEqual(tidy(db(saved), TODAY)[sessionKey(TODAY, "legs")].exercises[0].sets, [set(60, 5)]);
  const old = sess("2026-11-04", "legs", [ex("Squat", [set(60, 5), BLANK])]);
  assert.deepEqual(tidy(db(old), TODAY)[sessionKey("2026-11-04", "legs")].exercises[0].sets, [set(60, 5)]);
  const emptyOld = sess("2026-11-04", "pull", [ex("Muscle up", [BLANK])]);
  assert.equal(tidy(db(emptyOld), TODAY)[sessionKey("2026-11-04", "pull")], undefined);
});

test("today's unfinished workout still follows the kg rule", () => {
  const s = db(sess(TODAY, "pull", [ex("FL negatives", [set(5, 3)])]));
  const e = tidy(s, TODAY)[sessionKey(TODAY, "pull")].exercises[0];
  assert.equal(e.weighted, false);
  assert.deepEqual(e.sets, [set(null, 3)]);
});

test("clearing a saved workout during an edit today still brings it back", () => {
  const editing = reopenSession({ ...sess(TODAY, "legs", [ex("Squat", [set(80, 6)])]), done: true });
  editing.exercises[0].sets[0] = BLANK;
  const out = tidy(db(editing), TODAY)[sessionKey(TODAY, "legs")];
  assert.deepEqual(out.exercises[0].sets, [set(80, 6)]);
  assert.equal(out.done, true);
});

/* ---------- 2 sets by default ---------- */

test("starting from last time keeps his number of sets, fewer or more than the default", () => {
  const last = sess("2026-10-10", "legs", [
    ex("Split squat L", [set(10, 20)], "sec"),
    ex("Wallsit", [set(22, 40)], "sec"),
    ex("Lunges", [set(10, 8)]),
    ex("Calves", [set(50, 10), set(50, 9), set(50, 8)]),
  ]);
  const next = prefillFrom(last, "2026-11-05", "legs", db(last));
  const find = (n) => next.exercises.find((e) => e.name === n).sets;
  assert.deepEqual(find("Split squat L"), [set(10, 20)]);
  assert.deepEqual(find("Wallsit"), [set(22, 40)]);
  assert.deepEqual(find("Lunges"), [set(10, 8)]);
  assert.equal(find("Calves").length, 3);
});

test("a brand new exercise starts with 2 sets, one he has done keeps what he did", () => {
  assert.equal(newExercise({}, "Dips", "reps", "2026-11-05", false).sets.length, 2);
  const s = db(sess("2026-10-10", "pull", [ex("Dips", [set(null, 8)])]));
  assert.deepEqual(newExercise(s, "Dips", "reps", "2026-11-05", false).sets, [set(null, 8)]);
});

/* ---------- Hips is only a reminder ---------- */

const hipsOf = (session) => session.exercises.find((e) => e.name === "Hips");

test("Hips has no sets and is marked as a reminder, from a blank start too", () => {
  const legs = prefillFrom(null, "2026-11-05", "legs");
  assert.deepEqual(hipsOf(legs).sets, []);
  assert.equal(hipsOf(legs).reminder, true);
});

test("Hips always sits at the end of leg day, and comes back if it went missing", () => {
  const moved = sess("2026-10-10", "legs", [ex("Hips", [set(5, 30)], "sec"), ex("Squat", [set(80, 6)]), ex("Calves", [set(50, 10)])]);
  assert.deepEqual(names(prefillFrom(moved, "2026-11-05", "legs", db(moved))), ["Squat", "Calves", "Hips"]);
  const missing = sess("2026-10-10", "legs", [ex("Squat", [set(80, 6)])]);
  assert.equal(names(prefillFrom(missing, "2026-11-05", "legs", db(missing))).at(-1), "Hips");
});

test("old saved data: Hips loses its sets, whether blank or filled in", () => {
  const s = db(
    sess("2026-10-10", "legs", [ex("Squat", [set(80, 6)]), ex("Hips", [set(5, 30)], "sec")]),
    sess("2026-11-05", "legs", [ex("Squat", [set(80, 6)]), ex("Hips", [BLANK], "sec")]),
  );
  const out = tidy(s, "2026-11-05");
  for (const key of [sessionKey("2026-10-10", "legs"), sessionKey("2026-11-05", "legs")]) {
    assert.deepEqual(hipsOf(out[key]).sets, []);
    assert.equal(hipsOf(out[key]).reminder, true);
  }
});

test("Hips counts for nothing and doesn't stop a session being empty", () => {
  const onlyHips = sess("2026-11-05", "legs", [{ name: "Hips", unit: "sec", reminder: true, sets: [] }]);
  assert.equal(isEmptySession(onlyHips), true);
  const real = sess("2026-11-03", "legs", [ex("Squat", [set(80, 6)]), { name: "Hips", unit: "sec", reminder: true, sets: [] }]);
  assert.equal(sessionSummary(db(real), real).sets, 1);
  assert.deepEqual(statsForType(db(real), "legs", "2026-11-05").map((e) => e.name), ["Squat"]);
  assert.equal(wallSitCount(real), 1);
});

/* ---------- Hips opens the reel ---------- */

const HIPS_REEL = { web: "https://www.instagram.com/reel/DdRus-ghNox/", app: "instagram://media?id=3986172546113657393" };

test("Hips links to its reel, from a blank start and when copied from last time", () => {
  assert.deepEqual(hipsOf(prefillFrom(null, "2026-11-05", "legs")).reel, HIPS_REEL);
  const last = sess("2026-10-10", "legs", [ex("Squat", [set(80, 6)]), { name: "Hips", unit: "sec", reminder: true, sets: [] }]);
  assert.deepEqual(hipsOf(prefillFrom(last, "2026-11-05", "legs", db(last))).reel, HIPS_REEL);
});

test("sessions saved before the link get it too, so the button shows on phones already in use", () => {
  const s = db(sess("2026-11-03", "legs", [ex("Squat", [set(80, 6)]), { name: "Hips", unit: "sec", reminder: true, sets: [] }]));
  assert.deepEqual(hipsOf(tidy(s, "2026-11-05")[sessionKey("2026-11-03", "legs")]).reel, HIPS_REEL);
});

test("the link doesn't change what counts: still no sets and no progress", () => {
  const legs = prefillFrom(null, "2026-11-05", "legs");
  assert.deepEqual(hipsOf(legs).sets, []);
  assert.equal(hipsOf(legs).reminder, true);
  assert.equal(isEmptySession(legs), true);
});

test("only Hips has a reel", () => {
  const withReel = TYPES.flatMap((t) => DEFAULTS[t]).filter((d) => d.reel).map((d) => d.name);
  assert.deepEqual(withReel, ["Hips"]);
});

/* ---------- Start copies the last workout of that type ---------- */

test("Start copies exactly what he did: 1 set stays 1, 3 sets stay 3, with their numbers", () => {
  const last = sess("2026-11-01", "legs", [
    ex("Squat", [set(100, 5), set(90, 6), set(80, 8)]),
    ex("Calves", [set(50, 10)]),
  ]);
  const next = prefillFrom(last, "2026-11-05", "legs", db(last));
  assert.deepEqual(next.exercises[0].sets, [set(100, 5), set(90, 6), set(80, 8)]);
  assert.deepEqual(next.exercises[1].sets, [set(50, 10)]);
});

test("Start uses the last workout of that type, not the last workout overall", () => {
  const pull = sess("2026-11-01", "pull", [ex("Weighted pull ups", [set(20, 8)])]);
  const push = sess("2026-11-04", "push", [ex("HSPU", [set(null, 6)])]);
  const s = db(pull, push);
  const next = prefillFrom(lastSessionBefore(s, "pull", "2026-11-05"), "2026-11-05", "pull", s);
  assert.deepEqual(next.exercises.map((e) => e.name), ["Weighted pull ups"]);
  assert.deepEqual(next.exercises[0].sets, [set(20, 8)]);
});

test("an exercise he left empty last time brings back the last numbers he really had", () => {
  const older = sess("2026-10-20", "legs", [ex("Squat", [set(90, 6)]), ex("Calves", [set(105, 10), set(95, 11)])]);
  const last = sess("2026-11-01", "legs", [ex("Squat", [set(100, 5)]), ex("Calves", [BLANK, BLANK])]);
  const next = prefillFrom(last, "2026-11-05", "legs", db(older, last));
  assert.deepEqual(next.exercises.find((e) => e.name === "Calves").sets, [set(105, 10), set(95, 11)]);
});

test("an exercise never filled in starts with its default rows: 2, or 1 for Wallsit", () => {
  const last = sess("2026-11-01", "legs", [ex("Squat", [set(100, 5)]), ex("Calves", [BLANK]), ex("Wallsit", [BLANK], "sec"), ex("Lunges", [BLANK])]);
  const next = prefillFrom(last, "2026-11-05", "legs", db(last));
  const find = (n) => next.exercises.find((e) => e.name === n).sets;
  assert.deepEqual(find("Calves"), [BLANK, BLANK]);
  assert.deepEqual(find("Wallsit"), [BLANK]);
  assert.deepEqual(find("Lunges"), [BLANK, BLANK]);
});

test("bringing back old numbers doesn't put kg on an exercise that has none", () => {
  const older = sess("2026-10-20", "push", [{ name: "HSPU", unit: "reps", weighted: false, sets: [set(5, 6)] }]);
  const last = sess("2026-11-01", "push", [{ name: "HSPU", unit: "reps", weighted: false, sets: [BLANK] }, { name: "Dips", unit: "reps", weighted: false, sets: [set(null, 9)] }]);
  const next = prefillFrom(last, "2026-11-05", "push", db(older, last));
  assert.deepEqual(next.exercises[0].sets, [set(null, 6)]);
});

test("notes and wall sit ticks don't copy, and Hips stays without sets", () => {
  const older = sess("2026-10-20", "legs", [ex("Hips", [set(5, 30)], "sec")]);
  const last = sess("2026-11-01", "legs", [{ ...ex("Squat", [set(100, 5)]), wallsit: true }, { name: "Hips", unit: "sec", reminder: true, sets: [] }], "felt heavy");
  const next = prefillFrom(last, "2026-11-05", "legs", db(older, last));
  assert.equal(next.note, "");
  assert.equal(next.exercises[0].wallsit, undefined);
  assert.deepEqual(next.exercises.at(-1).sets, []);
});

/* ---------- wall sit: his own time ---------- */

const held = (e, sec) => ({ ...e, wallsit: sec });

test("wallSitSec: his time, 2 min for an old tick, nothing when not done", () => {
  assert.equal(wallSitSec(held(ex("Squat", [BLANK]), 90)), 90);
  assert.equal(wallSitSec(ticked(ex("Squat", [BLANK]))), 120);
  assert.equal(WALL_SIT_SEC, 120);
  assert.equal(wallSitSec(ex("Squat", [BLANK])), null);
  assert.equal(wallSitSec(held(ex("Squat", [BLANK]), 0)), null);
});

test("the time field offers his last wall sit after the same exercise", () => {
  const older = sess("2026-11-01", "legs", [held(ex("Squat", [set(80, 6)]), 150), held(ex("Split Squat", [set(30, 8)]), 100)]);
  const newer = sess("2026-11-03", "legs", [held(ex("Romanian Deadlift", [set(60, 8)]), 90)]);
  const all = db(older, newer);
  assert.equal(wallSitSuggestion(all, "Squat", TODAY), 150);
  assert.equal(wallSitSuggestion(all, "split squat", TODAY), 100);
});

test("with none after that exercise it offers his latest wall sit, else 2 min", () => {
  const older = sess("2026-11-01", "legs", [held(ex("Squat", [set(80, 6)]), 150)]);
  const newer = sess("2026-11-03", "legs", [held(ex("Romanian Deadlift", [set(60, 8)]), 90)]);
  assert.equal(wallSitSuggestion(db(older, newer), "Lunges", TODAY), 90);
  assert.equal(wallSitSuggestion({}, "Squat", TODAY), 120);
  assert.equal(wallSitSuggestion(db(sess("2026-11-03", "legs", [ticked(ex("Squat", [set(80, 6)]))])), "Squat", TODAY), 120);
});

test("the offered time only looks at earlier leg days", () => {
  const today = sess(TODAY, "legs", [held(ex("Squat", [set(80, 6)]), 45)]);
  const later = sess("2026-11-09", "legs", [held(ex("Squat", [set(80, 6)]), 60)]);
  const before = sess("2026-11-01", "legs", [held(ex("Squat", [set(80, 6)]), 100)]);
  assert.equal(wallSitSuggestion(db(today, later, before), "Squat", TODAY), 100);
});

test("a typed time stays on reload and when saved, but Start doesn't copy it", () => {
  const s = db(sess(TODAY, "legs", [held(ex("Squat", [set(80, 6)]), 95)]));
  assert.equal(tidy(s, TODAY)[sessionKey(TODAY, "legs")].exercises[0].wallsit, 95);
  const saved = { ...sess("2026-11-04", "legs", [held(ex("Squat", [set(80, 6)]), 95)]), done: true };
  assert.equal(tidy(db(saved), TODAY)[sessionKey("2026-11-04", "legs")].exercises[0].wallsit, 95);
  const next = prefillFrom(saved, TODAY, "legs", db(saved));
  assert.equal(next.exercises[0].wallsit, undefined);
  assert.equal(wallSitSuggestion(db(saved), "Squat", TODAY), 95);
});

test("a wall sit time alone isn't logging anything, and changes no numbers", () => {
  const s = sess(TODAY, "legs", [held(ex("Squat", [BLANK]), 120)]);
  assert.equal(isEmptySession(s), true);
  const plain = sess("2026-11-03", "legs", [ex("Squat", [set(80, 6)])]);
  const timed = sess("2026-11-03", "legs", [held(ex("Squat", [set(80, 6)]), 150)]);
  assert.deepEqual(weeklyTotals(db(timed), TODAY, 8), weeklyTotals(db(plain), TODAY, 8));
});

/* ---------- his own order: edit mode moves, adds and removes bubbles ---------- */

const SIT = newSit();
const look = (list) => list.map((e) => (e.sit ? "sit" : e.name));
const lastLegs = sess("2026-11-03", "legs", [
  { ...ex("Squat", [set(80, 6), set(70, 6)]), weighted: true, wallsit: 90 },
  { ...ex("Split Squat", [set(20, 8)]), weighted: true },
  { ...ex("Calves", [set(50, 10)]), weighted: true },
  { name: "Hips", unit: "sec", reminder: true, sets: [] },
]);
const orderFor = (exercises, date = TODAY) => orderOf(exercises, date);

test("bubbles: wall sits become items of their own, right where the pills were", () => {
  assert.deepEqual(look(bubbles(lastLegs)), ["Squat", "sit", "Split Squat", "sit", "Calves", "Hips"]);
  const push = prefillFrom(null, TODAY, "push");
  assert.deepEqual(look(bubbles(push)), push.exercises.map((e) => e.name));
});

test("bubbles: a wall sit he already did keeps its time, and no exercise loses a number", () => {
  const list = bubbles(lastLegs);
  assert.equal(wallSitSec(list[1]), 90);
  assert.equal(wallSitSec(list[3]), null);
  assert.equal(list[0].wallsit, undefined);
  assert.deepEqual(list[0].sets, [set(80, 6), set(70, 6)]);
  assert.equal(lastLegs.exercises[0].wallsit, 90, "the logged session itself is untouched");
});

test("bubbles: once it's his own order it is used as it is", () => {
  const own = { ...lastLegs, own: true, exercises: bubbles(lastLegs) };
  assert.equal(bubbles(own), own.exercises);
  assert.equal(wallSitCount(own), 0, "no automatic pills on top of his");
});

test("moveBubble moves one, keeps the rest in order, and leaves the old list alone", () => {
  const list = ["a", "b", "c", "d"];
  assert.deepEqual(moveBubble(list, 0, 2), ["b", "c", "a", "d"]);
  assert.deepEqual(moveBubble(list, 3, 0), ["d", "a", "b", "c"]);
  assert.deepEqual(moveBubble(list, 1, 1), list);
  assert.deepEqual(moveBubble(list, 1, 99), ["a", "c", "d", "b"]);
  assert.deepEqual(moveBubble(list, 1, -1), ["b", "a", "c", "d"]);
  assert.deepEqual(list, ["a", "b", "c", "d"]);
});

test("an order made before Start is what Start gives him, with last time's numbers", () => {
  const list = moveBubble(bubbles(prefillFrom(lastLegs, TODAY, "legs", db(lastLegs))), 4, 0);
  const next = prefillFrom(lastLegs, TODAY, "legs", db(lastLegs), orderFor(list));
  assert.deepEqual(look(next.exercises), ["Calves", "Squat", "sit", "Split Squat", "sit", "Hips"]);
  assert.equal(next.own, true);
  assert.deepEqual(next.exercises[0].sets, [set(50, 10)]);
  assert.deepEqual(next.exercises[1].sets, [set(80, 6), set(70, 6)]);
  assert.ok(next.exercises.filter((e) => e.sit).every((e) => wallSitSec(e) === null), "wall sits start unticked");
  assert.deepEqual(hipsOf(next).reel, HIPS_REEL);
});

test("his order beats Squat first and Hips last, and stays that way every next time", () => {
  const done = { ...sess(TODAY, "legs", [{ ...ex("Calves", [set(55, 10)]), weighted: true }, { ...SIT, wallsit: 100 }, { ...ex("Lunges", [set(20, 8)]), weighted: true }]), own: true };
  const next = prefillFrom(done, "2026-11-12", "legs", db(lastLegs, done), orderFor(done.exercises));
  assert.deepEqual(look(next.exercises), ["Calves", "sit", "Lunges"]);
  assert.equal(next.own, true);
  assert.equal(next.exercises[1].wallsit, undefined);
});

test("without his own order leg day still starts with Squat and ends with Hips", () => {
  const next = prefillFrom(sess("2026-11-03", "legs", [ex("Calves", [set(50, 10)])]), TODAY, "legs");
  assert.deepEqual(look(next.exercises), ["Squat", "Calves", "Hips"]);
  assert.equal(next.own, undefined);
});

test("a workout done after the order was made wins, so what he changed while training counts", () => {
  const order = orderFor([ex("Squat", []), SIT, ex("Calves", [])]);
  const later = { ...sess(TODAY, "legs", [ex("Calves", [set(50, 10)]), ex("Squat", [set(80, 6)])]), own: true };
  assert.deepEqual(look(prefillFrom(later, "2026-11-12", "legs", db(later), order).exercises), ["Calves", "Squat"]);
});

test("a stopped workout doesn't lose the order he made", () => {
  const order = orderFor([ex("Calves", []), ex("Squat", [])]);
  const all = { ...db(lastLegs), [sessionKey(TODAY, "legs")]: { ...sess(TODAY, "legs", [ex("Squat", [BLANK])]), own: true } };
  const after = stopSession(all, sessionKey(TODAY, "legs"));
  const last = lastSessionBefore(after, "legs", TODAY);
  assert.deepEqual(look(prefillFrom(last, TODAY, "legs", after, order).exercises), ["Calves", "Squat"]);
});

test("an exercise he added to the order gets its old numbers, or its default blank rows", () => {
  const older = sess("2026-10-20", "legs", [{ ...ex("Lunges", [set(24, 12)]), weighted: true }]);
  const order = orderFor([{ ...ex("Lunges", []), weighted: true }, { ...ex("Step ups", []), weighted: true }, { ...ex("Wallsit", [], "sec"), weighted: true }]);
  const next = prefillFrom(lastLegs, TODAY, "legs", db(older, lastLegs), order);
  assert.deepEqual(next.exercises.map((e) => e.sets), [[set(24, 12)], [BLANK, BLANK], [BLANK]]);
});

test("the order remembers whether something has kg", () => {
  const pull = sess("2026-11-03", "pull", [{ ...ex("Rows", [set(40, 8)]), weighted: true }]);
  const next = prefillFrom(pull, TODAY, "pull", db(pull), orderFor([{ ...ex("Rows", []), weighted: false }]));
  assert.equal(next.exercises[0].weighted, false);
  assert.deepEqual(next.exercises[0].sets, [set(null, 8)]);
});

test("the saved order holds no numbers", () => {
  const order = orderFor(bubbles(lastLegs));
  assert.equal(order.date, TODAY);
  assert.ok(order.items.every((i) => i.sets === undefined && i.wallsit === undefined));
});

test("an empty order gives an empty workout, not the default list", () => {
  assert.deepEqual(prefillFrom(lastLegs, TODAY, "legs", db(lastLegs), orderFor([])).exercises, []);
});

test("his order survives a reload, today and once it's saved", () => {
  const own = { ...sess(TODAY, "legs", [{ ...SIT, wallsit: 80 }, ex("Squat", [set(80, 6)]), { ...SIT }, { ...SIT }, ex("Calves", [set(50, 10)])]), own: true };
  for (const s of [own, { ...own, done: true }]) {
    const out = tidy(db(s), TODAY)[sessionKey(TODAY, "legs")];
    assert.deepEqual(look(out.exercises), ["sit", "Squat", "sit", "sit", "Calves"]);
    assert.equal(wallSitSec(out.exercises[0]), 80);
    assert.deepEqual(out.exercises[0].sets, []);
  }
});

test("wall sit bubbles count for nothing: no sets, PRs, progress or suggestions", () => {
  const own = { ...sess(TODAY, "legs", [ex("Squat", [set(80, 6)]), { ...SIT, wallsit: 200 }]), own: true };
  const all = db(own);
  assert.equal(sessionSummary(all, own).sets, 1);
  assert.deepEqual(statsForType(all, "legs", TODAY).map((s) => s.name), ["Squat"]);
  assert.ok(knownExercises(all, "legs").every((e) => e.name));
  assert.equal(isEmptySession({ ...own, exercises: [{ ...SIT, wallsit: 200 }] }), true);
});

test("taking an exercise out while training takes the wall sit after it along, never the one before", () => {
  const own = { ...sess(TODAY, "legs", [ex("Squat", [BLANK]), SIT, ex("Calves", [BLANK]), SIT, SIT]), own: true };
  assert.deepEqual(look(removeExercise(own, 2)), ["Squat", "sit", "sit"]);
  assert.deepEqual(look(removeExercise(own, 0)), ["Calves", "sit", "sit"]);
  assert.deepEqual(look(removeExercise(lastLegs, 0)), ["Split Squat", "Calves", "Hips"]);
});

test("adding Hips back gives the reel button, not an exercise with sets", () => {
  const hips = addedExercise({}, "legs", { name: "hips", unit: "sec", weighted: true }, TODAY);
  assert.deepEqual(hips.sets, []);
  assert.deepEqual(hips.reel, HIPS_REEL);
  assert.deepEqual(addedExercise({}, "legs", { name: "Lunges", unit: "reps", weighted: true }, TODAY), { name: "Lunges", unit: "reps", weighted: true, sets: [BLANK, BLANK] });
});

test("the offered wall sit time follows the spot, across old workouts and his own order", () => {
  const own = { ...sess("2026-11-04", "legs", [{ ...SIT, wallsit: 60 }, ex("Squat", [set(80, 6)]), { ...SIT, wallsit: 110 }, { ...SIT, wallsit: 45 }]), own: true };
  const all = db(lastLegs, own);
  const at = (exercises, i) => { const { name, nth } = sitSpot(exercises, i); return wallSitSuggestion(all, name, TODAY, nth); };
  const now = [SIT, ex("Squat", [BLANK]), SIT, SIT, ex("Calves", [BLANK]), SIT];
  assert.equal(at(now, 0), 60, "at the very start");
  assert.equal(at(now, 2), 110, "first one after Squat");
  assert.equal(at(now, 3), 45, "second one after Squat");
  assert.equal(at(now, 5), 60, "a new spot offers one from his latest workout");
  assert.deepEqual(sitSpot([ex("Squat", [BLANK])], 0), { name: "Squat", nth: 0 }, "an automatic pill sits on its exercise");
  assert.equal(wallSitSuggestion(db(lastLegs), "Squat", TODAY), 90);
});
