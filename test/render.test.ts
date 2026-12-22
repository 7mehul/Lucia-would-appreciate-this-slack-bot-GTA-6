import assert from "node:assert/strict";
import { test } from "node:test";
import satori from "satori";
import { doneCardFor } from "../src/core/done.js";
import { objectiveFor } from "../src/core/titles.js";
import { demoDone, demoJobs } from "../src/demo.js";
import { DONE_FRAMES, doneFrame, jobCard } from "../src/render/card.js";
import { fonts } from "../src/render/fonts.js";
import type { El } from "../src/render/h.js";
import { legible, needsText } from "../src/render/legible.js";
import type { JobCard } from "../src/render/model.js";
import { renderDoneGif, renderJobCardPng } from "../src/render/render.js";
import { CARD_WIDTH } from "../src/render/theme.js";

const job = (over: Partial<JobCard> = {}): JobCard => ({ objective: "Fix the checkout bug", sender: { name: "Priya" }, line: "will appreciate this", detail: "Details.", meta: "ENG-1 · Payments", ...over });

/** What the fonts have no letters for, after `legible` has had its say. */
async function missingFrom(m: JobCard): Promise<string[]> {
  const missing: string[] = [];
  await satori(jobCard(await legible(m)) as never, { width: CARD_WIDTH, height: 300, fonts: fonts(), loadAdditionalAsset: async (_l, s) => (missing.push(s), []) });
  return missing;
}

for (const [language, objective, name] of [
  ["Polish", "Zażółć gęślą jaźń w Łodzi", "Łukasz"],
  ["Vietnamese", "Sửa lỗi thanh toán", "Nguyễn"],
  ["Russian", "Исправить ошибку оплаты", "Владимир"],
  ["Ukrainian", "Виправити помилку з ґанком", "Їжак"],
  ["Greek", "Διόρθωση σφάλματος πληρωμής", "Γιώργος"],
  ["Turkish", "İstanbul sayfasını düzelt", "Şule"],
] as const) {
  test(`${language} is drawn on the card as it's written`, async () => {
    const m = job({ objective, sender: { name }, detail: `${objective}.` });
    const drawn = await legible(m);
    assert.deepEqual([drawn.objective, drawn.sender.name, drawn.detail], [objective, name, `${objective}.`]);
    assert.deepEqual(await missingFrom(m), []);
    assert.equal(needsText(m), false);
  });
}

for (const [language, objective, name] of [
  ["Japanese", "決済のバグを修正する", "田中"],
  ["Arabic", "إصلاح خطأ الدفع", "فاطمة"],
  ["Hindi", "भुगतान की समस्या ठीक करें", "प्रिया"],
] as const) {
  test(`${language}: the card shows the ticket key, and the words go in the message`, async () => {
    const m = job({ objective, sender: { name }, detail: objective });
    const drawn = await legible(m);
    assert.deepEqual([drawn.objective, drawn.sender.name, drawn.detail], ["ENG-1", "Your teammate", "Read it below this card."]);
    assert.deepEqual(await missingFrom(m), []);
    assert.equal(needsText(m), true);
  });
}

test("emoji and symbols the fonts don't have are left out, not drawn as boxes", async () => {
  const m = job({ objective: "Approve → the 🇺🇸 launch ✓", sender: { name: "Zoë 🌴" }, detail: "Ship it 🚀 today 👍🏽 please." });
  const drawn = await legible(m);
  assert.deepEqual([drawn.objective, drawn.sender.name, drawn.detail], ["Approve the launch", "Zoë", "Ship it today please."]);
  assert.equal(needsText(m), false);
  assert.equal((await legible(job({ objective: "🔥🔥" }))).objective, "ENG-1");
  assert.equal(objectiveFor("👍🏽 Approve the 🇺🇸 launch"), "Approve the launch");
});

/** How tall the card would be if it weren't held to its panel. */
async function naturalHeight(el: El): Promise<number> {
  const style = { ...(el.props.style as object), height: undefined, padding: "0 36px 0 52px" };
  const free = { ...el, props: { ...el.props, style, children: (el.props.children as El[]).filter((c) => (c.props.style as { position?: string } | undefined)?.position !== "absolute") } };
  const svg = await satori(free as never, { width: CARD_WIDTH, fonts: fonts() });
  return Number(svg.match(/height="([\d.]+)"/)![1]);
}

test("the longest texts still fit inside the card", async () => {
  const W = (n: number) => "W".repeat(n);
  const longest = [
    job({ objective: `${W(8)} ${W(7)}`, sender: { name: W(30) }, line: "will really appreciate this", detail: `${W(10)} `.repeat(9), meta: `PLATFORM-12345 · ${W(90)}` }),
    job({ objective: `${W(14)} ${W(14)} ${W(14)}`, sender: { name: W(30) }, line: "will really appreciate this", detail: W(90), meta: W(120) }),
    job({ objective: "Ễ".repeat(16), sender: { name: "Future you" }, detail: "Ễ".repeat(90) }),
  ];
  for (const m of longest) {
    const done = doneCardFor(m, { rep: 250, level: 100, streakDays: 1000 });
    assert.ok((await naturalHeight(jobCard(m))) <= 290, `job card: ${await naturalHeight(jobCard(m))}`);
    assert.ok((await naturalHeight(doneFrame(done, DONE_FRAMES - 1))) <= 290, `done card: ${await naturalHeight(doneFrame(done, DONE_FRAMES - 1))}`);
  }
});

test("drawing doesn't hold everything else up, even with several at once", async () => {
  await renderJobCardPng(demoJobs.assigned!); // load the fonts
  const start = performance.now();
  let last = start;
  let longest = 0;
  const watch = setInterval(() => {
    longest = Math.max(longest, performance.now() - last);
    last = performance.now();
  }, 5);
  const gifs = await Promise.all([1, 2, 3].map(() => renderDoneGif(demoDone(demoJobs.assigned!), { scale: 1 })));
  clearInterval(watch);
  longest = Math.max(longest, performance.now() - last); // if it never paused, the timer above never ran
  const total = performance.now() - start;
  assert.equal(gifs[0]!.subarray(0, 3).toString(), "GIF");
  assert.deepEqual(gifs[0], gifs[2]);
  // It should pause for breath all the way through, not once at the end.
  assert.ok(longest < total / 4, `everything stopped for ${Math.round(longest)} of ${Math.round(total)} ms`);
});
