"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { createApplication } = require("./server");

class Element {
  constructor() {
    this.children = [];
    this.attributes = {};
    this.handlers = {};
    this.classList = { add() {} };
    this.disabled = false;
    this.hidden = false;
    this.textContent = "";
    this.animations = [];
  }
  setAttribute(name, value) { this.attributes[name] = value; }
  removeAttribute(name) { delete this.attributes[name]; delete this[name]; }
  appendChild(child) { this.children.push(child); }
  insertBefore(child, reference) { this.children.splice(this.children.indexOf(reference), 0, child); }
  replaceChildren() { this.children = []; }
  querySelectorAll() { return this.children; }
  cloneNode() { const copy = new Element(); copy.textContent = this.textContent; return copy; }
  addEventListener(event, handler) { this.handlers[event] = handler; }
  animate(keyframes, options) { this.animations.push({ keyframes, options }); }
  click() { if (!this.disabled) this.handlers.click(); }
  focus() {}
}

function makeGame({ reducedMotion = false } = {}) {
  const html = fs.readFileSync(path.join(__dirname, "guests.html"), "utf8");
  const script = html.match(/<script id="trackGame">([\s\S]*?)<\/script>/);
  assert.ok(script);
  const elements = new Map();
  const credits = new Element();
  credits.children = ["Spurenfotos", "Tierfotos", "Zusätzliche Tierfotos"].map((title) => {
    const credit = new Element();
    credit.textContent = title;
    return credit;
  });
  elements.set("trackCredits", credits);
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new Element());
      return elements.get(id);
    },
    createElement() { return new Element(); },
    createTextNode(text) { return { textContent: text }; }
  };
  const window = { matchMedia: () => ({ matches: !reducedMotion }) };
  const context = vm.createContext({ document, window });
  vm.runInContext(script[1], context);
  return { elements, animals: vm.runInContext("trackAnimals", context), html };
}

test("photo credits remain in the family account and are available through optional help", () => {
  const { html } = makeGame();
  const accountStart = html.indexOf('<section id="accountPanel"');
  const kidsStart = html.indexOf('<section class="panel kids-panel"');
  assert.ok(accountStart >= 0 && kidsStart > accountStart);
  const account = html.slice(accountStart, kidsStart);
  const kids = html.slice(kidsStart, html.indexOf("</main>", kidsStart));
  for (const title of ["Bildnachweise der Spurenfotos", "Bildnachweise der Tierfotos", "Bildnachweise der zusätzlichen Tierfotos"]) {
    assert.ok(account.includes(title));
    assert.ok(!kids.includes(title));
  }
  const credits = [...account.matchAll(/<details class="track-credits">([\s\S]*?)<\/details>/g)];
  assert.equal(credits.length, 3);
  assert.equal((credits[0][1].match(/<li>/g) || []).length, 16);
  assert.equal((credits[1][1].match(/<li>/g) || []).length, 16);
  assert.equal((credits[2][1].match(/<li>/g) || []).length, 16);
});

test("help copies the family credits and closes when starting a new round", () => {
  const { elements, animals } = makeGame();
  const help = elements.get("trackHelp");
  const copies = elements.get("trackHelpCredits").children;
  assert.equal(help.open, false);
  assert.deepEqual(copies.map((copy) => copy.textContent), ["Spurenfotos", "Tierfotos", "Zusätzliche Tierfotos"]);
  assert.ok(copies.every((copy) => copy.open));
  assert.notEqual(copies[0], elements.get("trackCredits").children[0]);
  help.open = true;
  const id = elements.get("trackDrawing").attributes.href.slice("#track-".length);
  const animal = animals.find((entry) => entry.id === id);
  elements.get("trackOptions").children.find((button) => button.children[1].textContent === animal.name).click();
  elements.get("trackNext").click();
  assert.equal(help.open, false);
});

test("tracks score only first attempts, finish, and restart without retaining progress", () => {
  const { elements, animals, html } = makeGame();
  const get = (id) => elements.get(id);
  const seen = new Set();
  for (let index = 0; index < animals.length; index += 1) {
    const id = get("trackDrawing").attributes.href.slice("#track-".length);
    const animal = animals.find((entry) => entry.id === id);
    assert.ok(animal);
    assert.ok(html.includes(`id="track-${id}"`));
    assert.ok(!seen.has(id), "Each animal appears only once per game");
    seen.add(id);
    assert.equal(get("trackReveal").hidden, true);
    if (animal.photoDescription) {
      assert.equal(get("trackTracePhoto").hidden, false);
      assert.equal(get("trackTracePhoto").src, `/assets/track-photos/trace-${id}.jpg`);
      assert.equal(get("trackTracePhoto").alt, animal.photoDescription);
      assert.equal(get("trackImageKind").textContent, "Echtes Spurenfoto");
      assert.equal(get("trackHint").open, false);
    } else {
      assert.equal(get("trackTracePhoto").hidden, true);
      assert.equal(get("trackTracePhoto").src, undefined);
      assert.equal(get("trackImageKind").textContent, "Vereinfachte Zeichnung");
      assert.equal(get("trackHint").open, true);
    }
    assert.equal(get("trackTraceError").hidden, true);
    const buttons = get("trackOptions").children;
    assert.equal(buttons.length, 4);
    const labels = buttons.map((button) => button.children[1].textContent);
    assert.equal(new Set(labels).size, 4);
    assert.ok(labels.every((label) => animals.some((entry) => entry.name === label)));
    for (const button of buttons) {
      const option = animals.find((entry) => entry.name === button.children[1].textContent);
      assert.equal(button.children[0].src, `/assets/track-photos/${option.id}.jpg`);
      assert.equal(button.children[0].alt, "");
    }
    assert.ok(labels.filter((label) => label !== animal.name)
      .every((label) => animals.find((entry) => entry.name === label).group !== animal.group));
    const correct = buttons.find((button) => button.children[1].textContent === animal.name);
    assert.ok(correct, `Correct option missing for ${animal.name}`);
    if (index === 0) {
      buttons.find((button) => button !== correct).click();
      assert.match(get("trackFeedback").textContent, /versuche es erneut/);
      assert.equal(get("trackReveal").hidden, true);
    }
    correct.click();
    assert.ok(buttons.every((button) => button.disabled));
    assert.match(get("trackFeedback").textContent, /Richtig/);
    assert.equal(get("trackReveal").hidden, false);
    assert.equal(get("trackRevealHeading").textContent, `${animal.name}: Tier und Spur`);
    assert.equal(get("trackRevealAnimal").src, `/assets/track-photos/${id}.jpg`);
    assert.equal(get("trackRevealExtra").src, `/assets/track-photos/extra-${id}.jpg`);
    assert.equal(get("trackRevealDrawingUse").attributes.href, `#track-${id}`);
    assert.equal(get("trackRevealTrace").hidden, !animal.photoDescription);
    assert.equal(get("trackRevealDrawing").hidden, Boolean(animal.photoDescription));
    if (animal.photoDescription) {
      assert.equal(get("trackRevealTrace").src, `/assets/track-photos/trace-${id}.jpg`);
    } else {
      assert.match(get("trackRevealTraceLabel").textContent, /Zeichnung.*noch nicht vor/);
    }
    assert.match(get("trackProgress").textContent, new RegExp(`${index} Sterne`));
    get("trackNext").click();
  }
  for (const id of ["badger", "squirrel", "hare", "crow", "wolf", "lynx", "raccoon", "hedgehog", "red-deer", "beaver", "woodpecker", "mole"]) {
    assert.ok(seen.has(id), `Missing new track: ${id}`);
  }
  assert.match(get("trackQuestion").textContent, /Geschafft/);
  assert.equal(get("trackProgress").textContent, `${animals.length - 1} von ${animals.length} Sternen gesammelt.`);
  assert.equal(get("trackPicture").hidden, true);
  assert.equal(get("trackTracePhoto").hidden, true);
  assert.equal(get("trackHint").hidden, true);
  assert.equal(get("trackReveal").hidden, true);
  get("trackRestart").click();
  assert.match(get("trackProgress").textContent, /Spur 1 von .* · 0 Sterne/);
  assert.equal(get("trackPicture").hidden, false);
  assert.ok(get("trackOptions").children.every((button) => !button.disabled));
});

test("missing photos in the solution show errors and preserve the track drawing", () => {
  const { elements, animals } = makeGame();
  const get = (id) => elements.get(id);
  while (get("trackTracePhoto").hidden) {
    const id = get("trackDrawing").attributes.href.slice("#track-".length);
    const animal = animals.find((entry) => entry.id === id);
    get("trackOptions").children.find((button) => button.children[1].textContent === animal.name).click();
    get("trackNext").click();
  }
  const id = get("trackDrawing").attributes.href.slice("#track-".length);
  const animal = animals.find((entry) => entry.id === id);
  get("trackOptions").children.find((button) => button.children[1].textContent === animal.name).click();
  for (const name of ["Animal", "Extra", "Trace"]) {
    get(`trackReveal${name}`).handlers.error();
    assert.equal(get(`trackReveal${name}`).hidden, true);
    assert.equal(get(`trackReveal${name}Error`).hidden, false);
  }
  assert.equal(get("trackRevealDrawing").hidden, false);
  assert.equal(get("trackRevealTraceLabel").textContent, "Vereinfachte Zeichnung");
  get("trackNext").click();
  assert.equal(get("trackReveal").hidden, true);
  const nextId = get("trackDrawing").attributes.href.slice("#track-".length);
  const nextAnimal = animals.find((entry) => entry.id === nextId);
  get("trackOptions").children.find((button) => button.children[1].textContent === nextAnimal.name).click();
  for (const name of ["Animal", "Extra", "Trace"]) {
    assert.equal(get(`trackReveal${name}Error`).hidden, true);
  }
  assert.equal(get("trackRevealExtra").src, `/assets/track-photos/extra-${nextId}.jpg`);
});

test("track and answer animations respect the reduced-motion preference", () => {
  for (const reducedMotion of [false, true]) {
    const { elements, animals } = makeGame({ reducedMotion });
    const get = (id) => elements.get(id);
    const animalId = get("trackDrawing").attributes.href.slice("#track-".length);
    const animal = animals.find((entry) => entry.id === animalId);
    const buttons = get("trackOptions").children;
    const correct = buttons.find((button) => button.children[1].textContent === animal.name);
    const wrong = buttons.find((button) => button !== correct);
    const displayedTrack = animal.photoDescription ? get("trackTracePhoto") : get("trackDrawing");
    assert.equal(displayedTrack.animations.length, reducedMotion ? 0 : 1);
    wrong.click();
    wrong.click();
    correct.click();
    assert.equal(wrong.animations.length, reducedMotion ? 0 : 2);
    assert.equal(correct.animations.length, reducedMotion ? 0 : 1);
    assert.equal(correct.children[0].animations.length, reducedMotion ? 0 : 1);
    get("trackNext").click();
    const nextAnimalId = get("trackDrawing").attributes.href.slice("#track-".length);
    const nextAnimal = animals.find((entry) => entry.id === nextAnimalId);
    const nextDisplayedTrack = nextAnimal.photoDescription ? get("trackTracePhoto") : get("trackDrawing");
    const animationCount = get("trackDrawing").animations.length + get("trackTracePhoto").animations.length;
    assert.equal(animationCount, reducedMotion ? 0 : 2);
    if (!reducedMotion) assert.ok(nextDisplayedTrack.animations.length > 0);
  }
});

test("missing track photos show an error and reveal the drawing until the next round", () => {
  const { elements, animals } = makeGame();
  const get = (id) => elements.get(id);
  while (get("trackTracePhoto").hidden) {
    const id = get("trackDrawing").attributes.href.slice("#track-".length);
    const animal = animals.find((entry) => entry.id === id);
    get("trackOptions").children.find((button) => button.children[1].textContent === animal.name).click();
    get("trackNext").click();
  }
  get("trackTracePhoto").handlers.error();
  assert.equal(get("trackTracePhoto").hidden, true);
  assert.equal(get("trackHint").open, true);
  assert.equal(get("trackImageKind").textContent, "Vereinfachte Zeichnung");
  assert.equal(get("trackTraceError").hidden, false);
  assert.match(get("trackTraceError").textContent, /nicht geladen.*Zeichnung/);
  const id = get("trackDrawing").attributes.href.slice("#track-".length);
  const animal = animals.find((entry) => entry.id === id);
  get("trackOptions").children.find((button) => button.children[1].textContent === animal.name).click();
  get("trackNext").click();
  assert.equal(get("trackTraceError").hidden, true);
});

test("missing animal photos show an explicit message without disabling the answer", () => {
  const { elements } = makeGame();
  const button = elements.get("trackOptions").children[0];
  const photo = button.children[0];
  photo.handlers.error();
  assert.equal(photo.hidden, true);
  assert.equal(button.children[0].textContent, "Foto nicht verfügbar");
  assert.equal(button.disabled, false);
});

test("animal and track photos are served locally without exposing other files", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "erlebniswald-tracks-"));
  const app = createApplication({ databasePath: path.join(directory, "test.sqlite") });
  try {
    await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${app.server.address().port}`;
    const { animals } = makeGame();
    assert.equal(animals.length, 16);
    assert.equal(animals.filter((animal) => animal.photoDescription).length, animals.length);
    for (const animal of animals) {
      for (const name of [animal.id, `extra-${animal.id}`, ...(animal.photoDescription ? [`trace-${animal.id}`] : [])]) {
        const response = await fetch(`${base}/assets/track-photos/${name}.jpg`);
        assert.equal(response.status, 200, name);
        assert.equal(response.headers.get("content-type"), "image/jpeg");
        const bytes = Buffer.from(await response.arrayBuffer());
        assert.deepEqual(bytes, fs.readFileSync(path.join(__dirname, "assets", "track-photos", `${name}.jpg`)));
        assert.equal(bytes.subarray(0, 2).toString("hex"), "ffd8");
      }
    }
    for (const route of [
      "/assets/track-photos/missing.jpg",
      "/assets/track-photos/fox.svg",
      "/assets/track-photos/%2e%2e/server.js"
    ]) {
      assert.equal((await fetch(`${base}${route}`)).status, 404, route);
    }
  } finally {
    await app.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
