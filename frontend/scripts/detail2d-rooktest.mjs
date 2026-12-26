// Rooktest 2D-detail (O-2026-12-23-14): rekent het voorbeeld, tekent zelf een
// wand, zet randen, lokt een invoerfout uit en controleert de Help. Headless
// Chrome via playwright-core (niet in de repo-dependencies, zoals trap-rooktest).
//
// Gebruik (vite dev of preview draait):
//   PLAYWRIGHT_CORE=<pad>/node_modules/playwright-core \
//   node frontend/scripts/detail2d-rooktest.mjs [http://localhost:5173] [uitmap]
// Exit 0 = alle controles geslaagd.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "playwright-core");

const BASIS = process.argv[2] ?? "http://localhost:5173";
const UIT = process.argv[3] ?? "target/detail2d-rooktest";
const WACHT_MS = 20_000;

const fouten = [];
function controleer(ok, tekst) {
  console.log(`${ok ? "ok  " : "FOUT"} ${tekst}`);
  if (!ok) fouten.push(tekst);
}

fs.mkdirSync(UIT, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({ viewport: { width: 1600, height: 1500 }, locale: "nl-NL" });
const page = await context.newPage();
page.setDefaultTimeout(WACHT_MS);
page.on("pageerror", (e) => controleer(false, `pagina-fout: ${e.message}`));
const foto = (naam) => page.screenshot({ path: path.join(UIT, `${naam}.png`) });
const knop = (naam) => page.getByRole("button", { name: naam, exact: true });
const reken = async () => {
  await knop("Berekenen").click();
  await page.getByTestId("resultaat").or(page.getByRole("alert")).first().waitFor();
};
const resultaat = () => page.getByTestId("resultaat").innerText();

await page.goto(`${BASIS}/detail-2d`);
await page.getByText("Indicatief, niet normatief gevalideerd (ISO 10211 niet in bezit)").waitFor();
controleer(true, "vaste melding zichtbaar");

const start = Date.now();
await reken();
console.log(`     voorbeeld gerekend in ${Date.now() - start} ms`);
const hoek = await resultaat();
controleer(/ψ\s+0\.052 W/.test(hoek), "voorbeeldhoek: psi 0,052");
controleer(/fRsi\s+0\.955/.test(hoek), "voorbeeldhoek: fRsi 0,955");
const vlak = page.getByRole("img", { name: "Tekenvlak van het 2D-detail" });
controleer((await vlak.locator("image").count()) === 1, "kleurenkaart getekend");
controleer((await vlak.locator("text").count()) >= 8, "isothermen met label");
controleer((await vlak.getByTestId("koudste-punt").locator("text").innerText()).includes("°C"), "koudste punt gemarkeerd met temperatuur");
controleer((await vlak.getByTestId("assen").locator("text").count()) >= 4, "assen met maten");
// Zoomen en pannen.
const zichtVooraf = await vlak.getAttribute("viewBox");
await knop("Naar koudste punt").click();
const zichtKoudst = await vlak.getAttribute("viewBox");
controleer(zichtKoudst !== zichtVooraf, "naar koudste punt verandert het zicht");
await foto("1b-ingezoomd-koudste-punt");
const kaderZoom = await vlak.boundingBox();
await page.mouse.move(kaderZoom.x + kaderZoom.width / 2, kaderZoom.y + kaderZoom.height / 2);
await page.mouse.wheel(0, 300);
await page.waitForTimeout(200);
controleer((await vlak.getAttribute("viewBox")) !== zichtKoudst, "muiswiel zoomt");
await knop("Passend").click();
controleer((await vlak.getAttribute("viewBox")) === zichtVooraf, "passend herstelt het zicht");
// Weergavepaneel: isothermen uit en weer aan, bewaard per gebruiker.
await knop("Weergave").click();
const paneel = page.getByTestId("weergave-paneel");
await paneel.getByLabel("Isothermen", { exact: true }).uncheck();
controleer((await vlak.locator("path").count()) === 0, "isothermen uit via weergavepaneel");
await paneel.getByLabel("Materiaalnamen").check();
await paneel.getByText("Viridis", { exact: false }).click();
await foto("4-weergavepaneel");
await page.reload();
await reken();
controleer((await vlak.locator("path").count()) === 0, "weergave-instelling blijft bewaard na herladen");
await knop("Weergave").click();
await paneel.getByRole("button", { name: "Standaardwaarden" }).click();
controleer((await vlak.locator("path").count()) > 0, "standaardwaarden zetten isothermen terug");
await knop("Weergave").click();
// Het opstartscherm ligt de eerste seconden over de app.
await page.waitForTimeout(3000);
await foto("1-voorbeeld");

const kader = await vlak.boundingBox();
await page.mouse.move(kader.x + kader.width * 0.36, kader.y + kader.height * 0.5);
controleer(/°C/.test(await page.getByTestId("aflezing").innerText()), "temperatuur onder de muis");

// Zelf tekenen: wand van 2 lagen in een leeg detail (kader 1000 x 700 mm).
await knop("Leeg detail").click();
controleer((await page.getByTestId("resultaat").count()) === 0, "resultaat vervalt na wijziging");
await knop("Rechthoek tekenen").click();
/** Detailmaat naar schermpunt via de SVG-matrix. */
const punt = (x, y) =>
  vlak.evaluate(
    (svg, [px, py]) => {
      const { y: ky, height } = svg.viewBox.baseVal;
      const p = new DOMPoint(px, 2 * ky + height - py).matrixTransform(svg.getScreenCTM());
      return [p.x, p.y];
    },
    [x, y],
  );
const sleep = async (van, tot) => {
  const [a, b] = [await punt(...van), await punt(...tot)];
  await page.mouse.move(...a);
  await page.mouse.down();
  await page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  await page.mouse.move(...b);
  await page.mouse.up();
};
await sleep([200, 100], [400, 500]);
await sleep([400, 100], [450, 500]);
const waarde = async (label, i) => page.getByLabel(label, { exact: true }).nth(i).inputValue();
controleer(
  (await waarde("x", 0)) === "200" && (await waarde("b [mm]", 0)) === "200" && (await waarde("x", 1)) === "400",
  "getekende maten kloppen",
);
controleer((await waarde("b [mm]", 1)) === "50" && (await waarde("h [mm]", 1)) === "400", "tweede rechthoek klikt vast");

await reken();
controleer(/binnenrand en een buitenrand/.test(await page.getByRole("alert").innerText()), "melding zonder randen");

const markeer = async (soort, x, y) => {
  await knop(soort).click();
  await page.mouse.click(...(await punt(x, y)));
};
await markeer("Rand: binnen", 200, 300);
await markeer("Rand: buiten", 450, 300);
await knop("Kiezen / schuiven").click();
// Materiaal van de tweede rechthoek kiezen uit de database.
await page.getByRole("row").filter({ hasText: /^2/ }).getByRole("button").first().click();
await page.getByPlaceholder("Zoek materiaal...").fill("PIR");
await page.getByRole("button", { name: /PIR/ }).first().click();
await page.getByLabel("Plaats van de snede [mm]").fill("300");
await page.getByLabel("Plaats van de snede [mm]").press("Enter");
await knop("Snede toevoegen").click();
const lengte = page.getByLabel("Lengte [mm]", { exact: true }).first();
await lengte.fill("400");
await lengte.press("Enter");
await reken();
const wand = await resultaat();
controleer(/ψ\s+-?0\.000 W/.test(wand), "rechte wand: psi 0");
await foto("2-zelf-getekend");

await page.reload();
controleer((await waarde("b [mm]", 1)) === "50", "detail blijft bewaard na herladen");
await knop("Voorbeeld: hoek").click();
await knop("Voorbeeld: dagkant").click();
// Het zicht wordt in de breedte opgerekt tot de beeldverhouding van het vlak; y en hoogte blijven.
const startZicht = (await vlak.getAttribute("viewBox")).split(" ").map(Number);
controleer(startZicht[1] === 1720 && startZicht[3] === 650, `voorbeeld dagkant start op de kozijnzone (${startZicht.join(" ")})`);
await reken();
const dagkant = await resultaat();
controleer(/ψ\s+0\.064 W/.test(dagkant), "voorbeeld dagkant: psi 0,064");
controleer(/fRsi \(Rsi 0\.13\)\s+0\.698/.test(dagkant), "voorbeeld dagkant: fRsi 0,698 met Rsi erbij");
controleer((await page.getByTestId("frsi-hint").innerText()).includes("0.13"), "hint over Rsi voor de schimmeltoets");
await foto("1c-dagkant-kozijnzone");
await knop("Voorbeeld: hoek").click();

await page.goto(`${BASIS}/help`);
await knop("Verificatie").click();
const help = page.getByTestId("help-verificatie-2d");
await help.getByTestId("verificatie-2d-samenvatting").filter({ hasText: /\d+ geslaagd/ }).waitFor();
const samenvatting = await help.getByTestId("verificatie-2d-samenvatting").innerText();
controleer(/4 gevallen \(3 referentie, 1 regressie\), 4 geslaagd/.test(samenvatting), `Help: ${samenvatting}`);
controleer((await help.getByText("NIET geslaagd").count()) === 0, "Help: alle gevallen live geslaagd");
await help.scrollIntoViewIfNeeded();
await help.screenshot({ path: path.join(UIT, "3-help.png") });

await browser.close();
if (fouten.length) {
  console.error(`${fouten.length} controle(s) gefaald`);
  process.exit(1);
}
