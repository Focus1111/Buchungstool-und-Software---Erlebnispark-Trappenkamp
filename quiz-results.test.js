"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { createApplication } = require("./server");

test("quiz results are saved by the child session and private to their family", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "erlebniswald-quiz-"));
  const app = createApplication({ databasePath: path.join(directory, "test.sqlite") });
  try {
    const password = "family-test-password";
    const salt = crypto.randomBytes(16);
    const hash = crypto.scryptSync(password, salt, 64).toString("hex");
    const now = new Date().toISOString();
    for (const email of ["first@example.test", "second@example.test"]) {
      app.database.prepare(`
        INSERT INTO guest_accounts (email, display_name, password_hash, salt, created_at)
        VALUES (?, 'Familie', ?, ?, ?)
      `).run(email, hash, salt.toString("hex"), now);
    }
    app.database.prepare(`
      INSERT INTO users (email, password_hash, salt, role, created_at)
      VALUES ('admin@example.test', ?, ?, 'admin', ?)
    `).run(hash, salt.toString("hex"), now);
    await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${app.server.address().port}`;
    async function request(route, { method = "GET", cookie, body } = {}) {
      return fetch(`${base}${route}`, {
        method,
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body === undefined ? {} : { "Content-Type": "application/json" })
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      });
    }
    async function login(route, email) {
      const response = await request(route, { method: "POST", body: { email, password } });
      assert.equal(response.status, 200);
      return response.headers.get("set-cookie").split(";")[0];
    }
    const first = await login("/api/guest/login", "first@example.test");
    const second = await login("/api/guest/login", "second@example.test");
    const admin = await login("/api/login", "admin@example.test");
    const url = "/api/guest/quiz-results";
    const id = crypto.randomUUID();
    const answers = Array.from({ length: 12 }, (_, index) => ({
      question: `Frage ${index + 1}`,
      scene: ["Eule", "Igel", "?"],
      firstAnswer: index === 0 ? "Igel" : "Eule",
      correctAnswer: "Eule"
    }));
    const payload = { id, part: 3, answers };

    assert.equal((await request(url)).status, 401);
    assert.equal((await request(url, { method: "POST", body: payload })).status, 401);
    assert.equal((await request(url, { cookie: admin })).status, 401);
    assert.equal((await request(url, { method: "POST", cookie: first, body: payload })).status, 403);
    assert.equal((await request("/api/guest/child-mode", { method: "POST", cookie: first, body: {} })).status, 200);
    assert.equal((await request(url, { cookie: first })).status, 403);
    assert.equal((await request(url, { cookie: `${first}; ${admin}` })).status, 403);
    assert.equal((await request(url, { method: "DELETE", cookie: first })).status, 403);
    assert.equal((await request(url, { method: "POST", cookie: first, body: { ...payload, part: 103 } })).status, 400);
    assert.equal((await request(url, { method: "POST", cookie: first, body: { ...payload, answers: answers.slice(0, 11) } })).status, 400);
    assert.equal((await request(url, { method: "POST", cookie: first, body: {
      ...payload, answers: [{ ...answers[0], scene: Array(9).fill("Eule") }, ...answers.slice(1)]
    } })).status, 400);

    const saved = await request(url, { method: "POST", cookie: `${first}; ${admin}`, body: payload });
    assert.equal(saved.status, 201);
    assert.equal((await saved.json()).score, 11);
    assert.equal((await request(url, { method: "POST", cookie: first, body: payload })).status, 200);
    assert.equal((await request(url, { method: "POST", cookie: first, body: { ...payload, part: 4 } })).status, 409);
    assert.equal(app.database.prepare("SELECT COUNT(*) AS count FROM guest_quiz_results").get().count, 1);
    assert.equal(app.database.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE entity = 'guest'").get().count, 0);
    assert.deepEqual((await (await request(url, { cookie: second })).json()).results, []);
    assert.equal((await request(`${url}/${id}`, { method: "DELETE", cookie: second })).status, 404);
    assert.equal((await request(url, { method: "DELETE", cookie: second })).status, 200);
    assert.equal((await request("/api/guest/child-mode", { method: "POST", cookie: second, body: {} })).status, 200);
    assert.equal((await request(url, { method: "POST", cookie: second, body: payload })).status, 409);
    const secondId = crypto.randomUUID();
    assert.equal((await request(url, {
      method: "POST", cookie: second, body: { ...payload, id: secondId }
    })).status, 201);
    assert.equal((await request("/api/guest/child-mode/unlock", {
      method: "POST", cookie: second, body: { password }
    })).status, 200);

    assert.equal((await request("/api/guest/child-mode/unlock", {
      method: "POST", cookie: first, body: { password }
    })).status, 200);
    const results = (await (await request(url, { cookie: first })).json()).results;
    assert.equal(results.length, 1);
    assert.equal(results[0].part, 3);
    assert.equal(results[0].score, 11);
    assert.deepEqual(results[0].answers, answers);
    assert.equal((await request(`${url}/${id}`, { method: "DELETE", cookie: first })).status, 200);
    assert.deepEqual((await (await request(url, { cookie: first })).json()).results, []);
    assert.equal((await (await request(url, { cookie: second })).json()).results[0].id, secondId);
    assert.equal((await request(url, { method: "DELETE", cookie: second })).status, 200);
    assert.deepEqual((await (await request(url, { cookie: second })).json()).results, []);

    const html = fs.readFileSync(path.join(__dirname, "guests.html"), "utf8");
    const script = html.match(/<script id="quizData">([\s\S]*?)<\/script>/);
    assert.ok(script);
    const levels = vm.runInNewContext(`${script[1]}\nquizPartsByDifficulty`);
    assert.equal((await request("/api/guest/child-mode", { method: "POST", cookie: first, body: {} })).status, 200);
    const submitted = [];
    for (const level of ["medium", "hard"]) {
      for (const partIndex of [0, 2]) {
        const questions = levels[level][partIndex];
        const attempt = {
          id: crypto.randomUUID(),
          part: partIndex + 1,
          answers: questions.map((question) => ({
            question: question.question,
            scene: [...(question.scene || []).map(([label]) => label), ...(question.missing ? ["?"] : [])],
            firstAnswer: question.answers[question.correct][0],
            correctAnswer: question.answers[question.correct][0]
          }))
        };
        const response = await request(url, { method: "POST", cookie: first, body: attempt });
        assert.equal(response.status, 201, `${level}, part ${partIndex + 1}`);
        assert.equal((await response.json()).score, 12);
        submitted.push(attempt);
      }
    }
    assert.equal((await request("/api/guest/child-mode/unlock", {
      method: "POST", cookie: first, body: { password }
    })).status, 200);
    const savedLevels = (await (await request(url, { cookie: first })).json()).results;
    for (const attempt of submitted) {
      const savedAttempt = savedLevels.find((result) => result.id === attempt.id);
      assert.ok(savedAttempt);
      assert.deepEqual(savedAttempt.answers, JSON.parse(JSON.stringify(attempt.answers)));
    }
  } finally {
    await app.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
