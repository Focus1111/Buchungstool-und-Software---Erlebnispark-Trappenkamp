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
    this.dataset = {};
    this.hidden = false;
    this.disabled = false;
    this.textContent = "";
    this.pauses = 0;
  }
  appendChild(child) { this.children.push(child); }
  replaceChildren() { this.children = []; }
  querySelectorAll() { return this.children; }
  setAttribute(name, value) { this.attributes[name] = value; }
  removeAttribute(name) { delete this.attributes[name]; delete this[name]; }
  addEventListener(name, handler) { this.handlers[name] = handler; }
  click() { if (!this.disabled) this.handlers.click(); }
  pause() { this.pauses += 1; }
  load() {}
}

function makeGames() {
  const html = fs.readFileSync(path.join(__dirname, "guests.html"), "utf8");
  const script = html.match(/<script id="forestGames">([\s\S]*?)<\/script>/);
  assert.ok(script);
  const elements = new Map();
  const activity = new Element();
  activity.dataset.activity = "quiz";
  const document = {
    hidden: false,
    getElementById(id) {
      if (id === "soundQuestion") return null;
      if (!elements.has(id)) elements.set(id, new Element());
      return elements.get(id);
    },
    createElement() { return new Element(); },
    querySelectorAll() { return [activity]; },
    addEventListener() {}
  };
  vm.runInNewContext(script[1], { document });
  return { get: (id) => elements.get(id), activity };
}

test("sound, season and habitat games accept retries, finish and restart", () => {
  const { get, activity } = makeGames();
  for (const [prefix, answers] of [
    ["sound", ["Amsel", "Waldkauz", "Rabenkrähe", "Kuckuck"]],
    ["season", ["Frühling", "Sommer", "Herbst", "Winter"]],
    ["home", ["Kobel im Baum", "Bau unter der Erde", "Höhle im Baum", "Biberburg am Wasser"]]
  ]) {
    for (const answer of answers) {
      const options = get(`${prefix}Options`).children;
      options.find((button) => button.textContent !== answer).click();
      assert.match(get(`${prefix}Feedback`).textContent, /noch einmal/i);
      assert.equal(get(`${prefix}Next`).hidden, true);
      options.find((button) => button.textContent === answer).click();
      assert.match(get(`${prefix}Feedback`).textContent, /Richtig/);
      assert.ok(options.every((button) => button.disabled));
      get(`${prefix}Next`).click();
    }
    assert.match(get(`${prefix}Progress`).textContent, /4 von 4/);
    assert.equal(get(`${prefix}Options`).children.length, 0);
    get(`${prefix}Restart`).click();
    assert.equal(get(`${prefix}Progress`).textContent, "1 von 4");
    assert.equal(get(`${prefix}Options`).children.length, 4);
  }
  get("soundAudio").handlers.error();
  assert.equal(get("soundError").hidden, false);
  get("soundRestart").click();
  assert.equal(get("soundError").hidden, true);
  assert.equal(get("soundHint").open, false);
  const pauses = get("soundAudio").pauses;
  activity.click();
  assert.equal(get("soundAudio").pauses, pauses + 1);
});

test("search and forest games remain interactive and can be reset", () => {
  const { get } = makeGames();
  for (const target of ["Eichhörnchen", "Pilz", "Eule", "Blatt", "Fuchs"]) {
    assert.match(get("searchQuestion").textContent, new RegExp(target));
    const buttons = get("searchGrid").children;
    buttons.find((button) => button.attributes["aria-label"] !== target && !button.disabled).click();
    assert.match(get("searchFeedback").textContent, /noch einmal/);
    buttons.find((button) => button.attributes["aria-label"] === target).click();
  }
  assert.match(get("searchQuestion").textContent, /Geschafft/);
  get("searchRestart").click();
  assert.match(get("searchQuestion").textContent, /Eichhörnchen/);

  const tool = get("forestTools").children.find((button) => button.textContent.includes("Fuchs"));
  tool.click();
  assert.equal(tool.attributes["aria-pressed"], "true");
  get("forestGrid").children[0].click();
  assert.equal(get("forestGrid").children[0].attributes["aria-label"], "Feld 1: Fuchs");
  get("forestTools").children.find((button) => button.textContent.includes("Leeren")).click();
  get("forestGrid").children[0].click();
  assert.equal(get("forestGrid").children[0].attributes["aria-label"], "Feld 1: leer");
  get("forestClear").click();
  assert.equal(get("forestGrid").children.length, 16);
  assert.ok(get("forestGrid").children.every((field) => field.attributes["aria-label"].endsWith(": leer")));
});

test("animal recordings are served locally with restricted paths", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "erlebniswald-sounds-"));
  const app = createApplication({ databasePath: path.join(directory, "test.sqlite") });
  try {
    await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${app.server.address().port}`;
    for (const name of ["blackbird", "owl", "crow", "cuckoo"]) {
      const response = await fetch(`${base}/assets/animal-sounds/${name}.wav`);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-type"), "audio/wav");
      const expected = fs.readFileSync(path.join(__dirname, "assets", "animal-sounds", `${name}.wav`));
      assert.equal(Number(response.headers.get("content-length")), expected.length);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), expected);
    }
    for (const route of ["/assets/animal-sounds/missing.wav", "/assets/animal-sounds/crow.jpg", "/assets/animal-sounds/%2e%2e/server.js"]) {
      assert.equal((await fetch(`${base}${route}`)).status, 404, route);
    }
  } finally {
    await app.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
