// Run with Node 24. Install jsdom@26.1.0 in a temporary prefix and put it on NODE_PATH.
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const { JSDOM } = require("jsdom");
const session = "fixture-supabase-access-token";
const appUser = "fixture-app-user";
const student = "fixture-student";
const otherAppUser = "fixture-other-app-user";
const otherSession = "fixture-other-access-token";
const course = { id: "fixture-course", slug: "fixture-only", title: "Fixture course", description: null, total_lessons: 2, is_published: true };
const lesson = (number, title) => ({
  id: `00000000-0000-4000-8000-00000000000${number}`, course_id: course.id, lesson_number: number, title,
  description: null, summary: null, duration_minutes: 8, release_at: null, is_published: true,
  mux_playback_id: "synthetic_video", videos: [{ name: "Video two", playback_id: "synthetic_extra" }],
  attachments: [{ name: "Fixture audio", type: "audio", path: "test-only/audio.wav" }],
});
const first = lesson(1, "Fixture first"), second = lesson(2, "Fixture second"), locked = lesson(3, "Fixture locked");
const audioUrl = "https://yecywtxbuhfukergbwfc.supabase.co/storage/v1/object/sign/abba-course-files/test-only/audio.wav?token=fixture";
const rows = {
  abba_courses: [course], abba_lessons: [second, locked, first],
  abba_mobile_identity_links: [{ prayer_fire_user_id: appUser, academy_user_id: student, revoked_at: null }],
  abba_enrollments: [{ user_id: student, course_id: course.id, status: "active", expires_at: null }],
  abba_lesson_progress: [],
};

function dbQuery(table) {
  let filtered = rows[table].slice();
  const query = {
    select: () => query,
    eq: (key, value) => { filtered = filtered.filter(row => row[key] === value); return query; },
    is: (key, value) => query.eq(key, value),
    in: (key, values) => { filtered = filtered.filter(row => values.includes(row[key])); return query; },
    order: key => { filtered = filtered.sort((a,b) => a[key] > b[key] ? 1 : -1); return query; },
    maybeSingle: async () => ({ data: filtered[0] ?? null }),
    then: resolve => resolve({ data: filtered }),
    upsert: async next => {
      assert.equal(table, "abba_lesson_progress");
      assert.equal(next.user_id, student);
      rows[table] = rows[table].filter(row => row.user_id !== next.user_id || row.lesson_id !== next.lesson_id);
      rows[table].push(next);
      return {};
    },
  };
  return query;
}

const source = await readFile("supabase/academy/abba-mobile-bridge-independent/index.ts", "utf8");
let handle;
const appUrl = "https://xikmhnulxksadgvzajdk.supabase.co";
const mockDb = {
  from: dbQuery,
  storage: { from(bucket) {
    assert.equal(bucket, "abba-course-files");
    return { createSignedUrl: async path => {
      assert.equal(path, "test-only/audio.wav");
      return { data: { signedUrl: audioUrl } };
    } };
  } },
};
runInNewContext(stripTypeScriptTypes(source.replace(/^import .*;$/m, "")), {
  Response,
  console,
  Deno: { serve: fn => { handle = fn; }, env: { get: name => name } },
  createClient: url => url === appUrl ? {
    auth: { getUser: async token => ({ data: { user: token === session ? { id: appUser } : token === otherSession ? { id: otherAppUser } : null } }) },
  } : mockDb,
});

test("Academy app opens and navigates linked enrollment, resolves media and reloads saved progress", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pf-abba-ui-"));
  const dom = new JSDOM('<main id="root"></main>', { url: "https://localhost", pretendToBeVisual: true });
  const originalFetch = globalThis.fetch;
  const request = (path, init) => handle(new Request(path, init));
  const url = "https://yecywtxbuhfukergbwfc.supabase.co/functions/v1/abba-mobile-bridge-independent";
  const auth = { Authorization: `Bearer ${session}`, "Content-Type": "application/json" };
  const call = data => request(url, { method: "POST", headers: auth, body: JSON.stringify(data) });
  assert.equal((await request(url)).status, 401);
  assert.equal((await request(url, { headers: { ...auth, Origin: "https://unexpected.example" } })).status, 403);
  assert.equal((await call({ action: "lesson_content", lesson_id: locked.id })).status, 403);
  const enrollment = rows.abba_enrollments[0];
  enrollment.expires_at = "2000-01-01T00:00:00Z";
  assert.equal((await (await request(url, { headers: auth })).json()).status, "not_enrolled");
  assert.equal((await call({ action: "save_position", lesson_id: first.id, position_seconds: 20 })).status, 200);
  assert.equal(rows.abba_lesson_progress.length, 0, "Expired enrollment wrote no data");
  enrollment.expires_at = null;

  const link = rows.abba_mobile_identity_links[0];
  link.revoked_at = "2026-12-01T00:00:00Z";
  try {
    // A signed-in Prayer & Fire user is not automatically an Academy student.
    // Revoking the verified identity link leaves only course catalog metadata.
    const view = await (await request(url, { headers: auth })).json();
    assert.deepEqual(view, { status: "link_required", courses: [course] });
    const response = await call({ action: "lesson_content", lesson_id: first.id });
    assert.deepEqual(await response.json(), view);
    assert.equal(rows.abba_lesson_progress.length, 0);
  } finally { link.revoked_at = null; }

  for (const releaseAt of ["2999-01-01T00:00:00Z", "infinity", "invalid-import-date"]) {
    second.release_at = releaseAt;
    try {
      const view = await (await request(url, { headers: auth })).json();
      assert.deepEqual(view.lessons.map(row => row.id), [first.id]);
      assert.deepEqual(view.lessons[0].videos, []);
      assert.deepEqual(view.lessons[0].attachments, []);
      assert.equal((await call({ action: "lesson_content", lesson_id: second.id })).status, 403);
      assert.equal((await call({ action: "save_position", lesson_id: second.id, position_seconds: 20 })).status, 403);
      assert.equal(rows.abba_lesson_progress.length, 0);
    } finally { second.release_at = null; }
  }

  course.is_published = false;
  try {
    const access = await (await request(url, { headers: auth })).json();
    assert.deepEqual(access, { status: "enrolled", courses: [], lessons: [], progress: [] });
    assert.equal((await call({ action: "lesson_content", lesson_id: first.id })).status, 403);
    assert.equal((await call({ action: "save_position", lesson_id: first.id, position_seconds: 20 })).status, 403);
    assert.equal(rows.abba_lesson_progress.length, 0);
  } finally {
    course.is_published = true;
  }

  let ui;
  let holdMedia = null;
  function makeMediaHold() {
    let notify, release;
    const ready = new Promise(resolve => { notify = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    return { ready, notify, gate, release };
  }
  try {
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.fixtureAcademySession = { user: { id: appUser }, access_token: session };
    globalThis.fetch = async (path, init) => {
      assert.equal(String(path), url, "Only the independent, allowlisted bridge is called");
      assert.equal(init.headers.Authorization, "Bearer " + globalThis.fixtureAcademySession.access_token);
      const action = init.body ? JSON.parse(init.body).action : undefined;
      if (action === "lesson_content" && holdMedia) {
        const hold = holdMedia;
        holdMedia = null;
        const snapshot = await request(path, init);
        hold.notify();
        // Intentionally emulate a response already queued before cancellation.
        await hold.gate;
        return snapshot;
      }
      return request(path, init);
    };
    const outfile = join(dir, "academy.cjs");
    await build({
      stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import { AbbaAcademyPortalScreen } from "./src/components/ChristianLibraryScreen";
        import { AppLanguageProvider, useAppLanguage } from "./src/lib/app-language";
        const root = createRoot(document.getElementById("root"));
        let selectLanguage;
        function AcademyFixture() {
          const {language,setLanguage} = useAppLanguage();
          selectLanguage = setLanguage;
          return <AbbaAcademyPortalScreen onBack={() => {}} language={language} />;
        }
        root.render(<AppLanguageProvider><AcademyFixture /></AppLanguageProvider>);
        export const changeLanguage = value => selectLanguage(value);
        export const unmount = () => root.unmount();
      ` },
      bundle: true, platform: "node", outfile, format: "cjs", jsx: "automatic",
      define: { "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(appUrl), "import.meta.env.VITE_PF_ISOLATED_STAGE": JSON.stringify("0") },
      plugins: [{ name: "mock-supabase-session", setup(plugin) {
        plugin.onResolve({ filter: /^@\/integrations\/supabase\/client$/ }, () => ({ path: "fixture", namespace: "test-auth" }));
        plugin.onLoad({ filter: /.*/, namespace: "test-auth" }, () => ({ contents: `
          export const supabase = { auth: {
            getSession: async () => ({data:{session:globalThis.fixtureAcademySession}}),
            getUser: async () => ({data:{user:globalThis.fixtureAcademySession?.user ?? null}}),
            onAuthStateChange: callback => {
              const listeners = globalThis.fixtureAcademyAuth ||= new Set();
              listeners.add(callback);
              callback("INITIAL_SESSION", globalThis.fixtureAcademySession);
              return {data:{subscription:{unsubscribe(){listeners.delete(callback)}}}};
            }
          }};
        ` }));
      } }],
    });
    ui = require(outfile);
    async function until(check, label) {
      for (let i = 0; i < 120; i++) {
        const value = check();
        if (value) return value;
        await sleep(15);
      }
      assert.fail(label);
    }
    const button = label => until(() => [...document.querySelectorAll("button")].find(el => el.textContent.includes(label)), "Missing button " + label);
    (await button("Fixture course")).click();
    (await button("Continue studying")).click();
    const video = await until(() => document.querySelector("video"), "Missing video");
    assert.match(video.src, /synthetic_video\.m3u8$/);
    assert.equal(document.querySelectorAll("video").length, 2);
    assert.equal(document.querySelector('a[href*="audio.wav"]').href, audioUrl);
    assert.equal(document.querySelector('input[type="password"]'), null);
    for (const listener of globalThis.fixtureAcademyAuth) listener("SIGNED_IN", { user: { id: appUser } });
    await sleep(40);
    assert.equal(document.querySelector("video"), video, "same-account sign-in must keep playback mounted");
    assert.equal(document.querySelector("h3")?.textContent, "Fixture first");
    video.currentTime = 31;
    video.dispatchEvent(new dom.window.Event("pause"));
    await until(() => rows.abba_lesson_progress.some(row => row.last_position_seconds === 31), "Playback position was not saved");
    (await button("Mark lesson complete")).click();
    await until(() => document.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow") === "50", "Progress was not reloaded");
    const stablePlayer = document.querySelector("video");
    for (const [language, label] of [["es","Actualizar curso y progreso"],["pt","Atualizar curso e progresso"],["en","Refresh course and progress"]]) {
      ui.changeLanguage(language);
      await until(() => [...document.querySelectorAll("button")].some(el=>el.getAttribute("aria-label")===label), "Language did not update the open lesson");
      assert.equal(document.querySelector("video"),stablePlayer,"changing language must keep playback mounted");
      assert.equal(document.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow"),"50");
      assert.equal(globalThis.fixtureAcademySession.user.id,appUser);
    }
    (await button("Next lesson")).click();
    await until(() => document.querySelector("h3")?.textContent === "Fixture second", "Next lesson did not open");
    (await button("Previous lesson")).click();
    await until(() => document.body.textContent.includes("0:31"), "Saved position was not shown on return");
    assert.equal(document.body.textContent.includes("Fixture locked"), false);
    const unauthorized = { ...auth, Authorization: `Bearer ${otherSession}` };
    for (const action of [
      { action: "lesson_content", lesson_id: first.id },
      { action: "save_position", lesson_id: first.id, position_seconds: 99 },
      { action: "complete_lesson", lesson_id: second.id },
    ]) {
      const reply = await request(url, {method:"POST", headers: unauthorized, body: JSON.stringify(action)});
      assert.deepEqual(await reply.json(), {status:"link_required",courses:[course]});
    }
    assert.equal(rows.abba_lesson_progress.length, 1);
    assert.equal(rows.abba_lesson_progress[0].last_position_seconds, 31);

    const activeVideo = await until(() => document.querySelector("video"), "Missing restored video");
    Object.defineProperty(activeVideo, "duration", { value: 120 });
    activeVideo.dispatchEvent(new dom.window.Event("loadedmetadata"));
    assert.equal(activeVideo.currentTime, 31, "Returning to the lesson should apply the saved position to the player");
    const originalAttachments = first.attachments;
    const refresh = () => document.querySelector('button[aria-label="Refresh course and progress"]')?.click();
    assert.ok(document.querySelector('a[href*="audio.wav"]'));
    // A lesson can remain unlocked while Academy removes one protected asset.
    first.attachments = [];
    refresh();
    await until(() => !document.querySelector('a[href*="audio.wav"]'), "A removed resource remained visible after a successful course refresh");
    assert.equal(document.querySelector("video"), activeVideo, "Unchanged playback is not remounted for a media refresh");
    first.attachments = originalAttachments;
    refresh();
    await until(() => document.querySelector('a[href*="audio.wav"]'), "Authorized media did not refresh when restored");

    const held = holdMedia = makeMediaHold();
    refresh();
    let captured = false;
    held.ready.then(() => { captured = true; });
    await until(() => captured, "The refreshed media request never reached the fixture");
    enrollment.expires_at = "2000-01-01T00:00:00Z";
    refresh();
    await until(() => document.body.textContent.includes("Welcome to ABBA Academy"), "Revocation did not return to the public catalog");
    held.release();
    await sleep(40);
    assert.equal(document.querySelector("video"), null);
    assert.equal(document.querySelector('a[href*="audio.wav"]'), null);
    assert.equal(document.body.textContent.includes("Fixture first"), false);

    enrollment.expires_at = null;
    document.dispatchEvent(new dom.window.Event("visibilitychange"));
    const enrollmentAction = await until(() => [...document.querySelectorAll("button")].find(el =>
      el.textContent.includes("Fixture course") || el.textContent.includes("Continue studying")),
      "The revalidated enrollment did not reopen the course UI");
    if (enrollmentAction.textContent.includes("Fixture course")) {
      enrollmentAction.click();
      (await button("Continue studying")).click();
    } else enrollmentAction.click();
    await until(() => document.querySelector("video"), "Revalidated enrollment did not reopen protected media");
    globalThis.fixtureAcademySession = { user: { id: otherAppUser }, access_token: otherSession };
    for (const listener of globalThis.fixtureAcademyAuth) listener("SIGNED_IN", globalThis.fixtureAcademySession);
    await until(() => document.body.textContent.includes("Connect your Academy account"), "Other account did not use its own access");
    assert.equal(document.querySelector("video"), null);
    assert.equal(document.querySelector('a[href*="audio.wav"]'), null);
    assert.equal(document.body.textContent.includes("Fixture first"), false);
    globalThis.fixtureAcademySession = null;
    for (const listener of globalThis.fixtureAcademyAuth) listener("SIGNED_OUT", null);
    await until(() => !document.querySelector("video") && !document.querySelector('a[href*="audio.wav"]'),
      "Signing out did not clear protected lesson media");
  } finally {
    ui?.unmount();
    dom.window.close();
    globalThis.fetch = originalFetch;
    delete globalThis.fixtureAcademyAuth;
    delete globalThis.fixtureAcademySession;
    delete globalThis.window;
    delete globalThis.document;
    await rm(dir, { recursive: true, force: true });
  }
});
