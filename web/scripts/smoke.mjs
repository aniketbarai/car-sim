// Headless render + input check (dev-only, not part of the app build).
//
//   npm i --no-save puppeteer-core@23 @sparticuz/chromium@131
//   LD_LIBRARY_PATH=/tmp/lib:/tmp node scripts/smoke.mjs        # see README "Verifying"
//
// Screenshots land in /tmp/shot-*.png and every console message is printed.
import puppeteer from "puppeteer-core";
import chromium from "@sparticuz/chromium";
import { writeFile } from "node:fs/promises";

const url = process.argv[2] ?? "http://127.0.0.1:3000/";
const W = Number(process.argv[3] ?? 1024);
const H = Number(process.argv[4] ?? 640);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: await chromium.executablePath(),
  headless: true,
  args: [...chromium.args, "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox", `--window-size=${W},${H}`],
  defaultViewport: { width: W, height: H, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
const logs = [];
page.on("console", (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));
page.on("requestfailed", (r) => logs.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));

const shot = async (name) => {
  await writeFile(`/tmp/shot-${name}.png`, await page.screenshot({ encoding: "binary" }));
  console.log("  shot", name);
};
const hud = () =>
  page.evaluate(() => {
    const t = (s) => document.querySelector(s)?.textContent?.replace(/\s+/g, " ").trim() ?? null;
    return {
      overlay: document.querySelector(".overlay")?.className ?? null,
      speed: t(".speed-value"),
      gear: t(".gear-value"),
      place: t(".place-name"),
      meta: t(".meta-row"),
      indicator: t(".indicator-row"),
    };
  });
const pickSeg = (row, option) =>
  page.evaluate(
    (row, option) => {
      const seg = [...document.querySelectorAll(".seg-row")].find((r) => new RegExp(row, "i").test(r.textContent || ""));
      const btn = seg ? [...seg.querySelectorAll("button")].find((b) => new RegExp("^" + option + "$", "i").test((b.textContent || "").trim())) : null;
      btn?.click();
      return !!btn;
    },
    row,
    option,
  );

await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
for (let i = 0; i < 90; i++) {
  if (await page.evaluate(() => !!document.querySelector("canvas.game-canvas-el"))) break;
  await wait(400);
}
await wait(1200);
await shot("start");
console.log("start screen:", JSON.stringify(await hud()));

const started = await page.evaluate(() => {
  const b = [...document.querySelectorAll("button")].find((x) => /start driving/i.test(x.textContent || ""));
  b?.click();
  return !!b;
});
console.log("started:", started);

// Low graphics keeps the software renderer usable for the motion test.
await page.keyboard.press("KeyP");
await wait(700);
console.log("low quality:", await pickSeg("Graphics", "Low"));
await page.keyboard.press("KeyP");
await wait(800);

// Drive: the frame-time clamp means this is ~10 s of simulated time.
await page.keyboard.down("KeyW");
await wait(26000);
console.log("driving:", JSON.stringify(await hud()));
await shot("chase");
await page.keyboard.up("KeyW");

// A short burst of the other inputs.
await page.keyboard.press("KeyZ");
await wait(400);
await page.keyboard.press("KeyG");
await page.keyboard.press("KeyQ");
await page.keyboard.down("Space");
await wait(1200);
await page.keyboard.up("Space");
await page.keyboard.press("KeyH");
await wait(500);
await page.keyboard.press("KeyH");

for (const [name, ms] of [
  ["cockpit", 3500],
  ["hood", 3500],
  ["cinematic", 7000],
]) {
  await page.keyboard.press("KeyC");
  await wait(ms);
  await shot(name);
  console.log(name + ":", JSON.stringify(await hud()));
}
await page.keyboard.press("KeyC");
await wait(1500);

// Night look and the reset key.
await page.keyboard.press("KeyP");
await wait(700);
console.log("night:", await pickSeg("Time", "Night"));
await page.keyboard.press("KeyP");
await wait(6000);
await shot("night");
await page.keyboard.press("KeyR");
await wait(1500);
console.log("after reset:", JSON.stringify(await hud()));

console.log("--- console (" + logs.length + ") ---");
for (const l of logs) console.log(l.slice(0, 300));
await browser.close();
