"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const html = fs.readFileSync(path.join(__dirname, "guests.html"), "utf8");
const quizScript = html.match(/<script id="quizData">([\s\S]*?)<\/script>/);
assert.ok(quizScript, "Quiz data script is present");
const { parts, pictures, levels } = vm.runInNewContext(`${quizScript[1]}\n({ parts: quizParts, pictures: quizPictures, levels: quizPartsByDifficulty })`);

test("the 100 additional parts contain distinct picture puzzles with valid choices", () => {
  assert.equal(parts.length, 102);
  assert.ok(parts.every((part) => part.length === 12));
  const signatures = new Set();
  for (const part of parts.slice(2)) {
    for (const puzzle of part) {
      signatures.add(JSON.stringify([puzzle.question, puzzle.scene]));
      assert.equal(puzzle.answers.length, 3);
      assert.equal(new Set(puzzle.answers.map(([label]) => label)).size, 3);
      assert.ok(puzzle.correct >= 0 && puzzle.correct < 3);
      for (const [, , picture] of puzzle.scene) {
        assert.ok(html.includes(`id="quiz-${picture}"`), `Missing scene picture ${picture}`);
      }
      for (const [, picture] of puzzle.answers) {
        if (picture) assert.ok(html.includes(`id="quiz-${picture}"`), `Missing answer picture ${picture}`);
      }
    }
  }
  assert.equal(signatures.size, 1200);
});

test("each picture puzzle's answer follows from its visible scene", () => {
  const kinds = new Map();
  for (const part of parts.slice(2)) {
    for (const puzzle of part) {
      const counts = new Map();
      for (const [label] of puzzle.scene) counts.set(label, (counts.get(label) || 0) + 1);
      const answer = puzzle.answers[puzzle.correct][0];
      let expected;
      if (puzzle.question === "Welches Bild setzt die Reihe fort?") {
        const [first, second, third, fourth] = puzzle.scene.map(([label]) => label);
        assert.notEqual(first, second);
        assert.equal(first, third);
        assert.equal(second, fourth);
        assert.equal(puzzle.missing, true);
        expected = first;
      } else if (puzzle.question.startsWith("Wie viele ")) {
        const target = pictures.find((picture) => puzzle.question === `Wie viele ${picture[1]} siehst du?`);
        assert.ok(target, puzzle.question);
        expected = String(counts.get(target[0]));
      } else if (puzzle.question === "Welches Bild ist anders als alle anderen?") {
        assert.equal(counts.size, 2);
        assert.ok([...counts.values()].includes(3) && [...counts.values()].includes(1));
        expected = [...counts].find(([, count]) => count === 1)[0];
      } else if (puzzle.question === "Von welchem Bild siehst du mehr?") {
        assert.equal(counts.size, 2);
        const ordered = [...counts].sort((a, b) => b[1] - a[1]);
        assert.ok(ordered[0][1] > ordered[1][1]);
        expected = ordered[0][0];
      } else {
        assert.fail(`Unknown puzzle type: ${puzzle.question}`);
      }
      assert.equal(answer, expected, puzzle.question);
      const kind = puzzle.question.startsWith("Wie viele ") ? "count" : puzzle.question;
      kinds.set(kind, (kinds.get(kind) || 0) + 1);
    }
  }
  assert.equal(kinds.size, 4);
  assert.ok([...kinds.values()].every((count) => count === 300));
});

test("all difficulty levels have valid, distinct tasks within the result API limits", () => {
  assert.equal(levels.easy, parts);
  for (const [level, levelParts] of Object.entries(levels)) {
    assert.equal(levelParts.length, 102, level);
    for (const [partIndex, part] of levelParts.entries()) {
      assert.equal(part.length, 12, `${level}, part ${partIndex + 1}`);
      for (const [index, puzzle] of part.entries()) {
        assert.ok(puzzle.question.trim() === puzzle.question && puzzle.question.length <= 180);
        assert.ok(puzzle.answers.length >= 3);
        assert.equal(new Set(puzzle.answers.map(([label]) => label)).size, puzzle.answers.length);
        assert.ok(puzzle.correct >= 0 && puzzle.correct < puzzle.answers.length);
        for (const [label, picture] of puzzle.answers) {
          assert.ok(label.length > 0 && label.length <= 40 && label.trim() === label);
          if (picture) assert.ok(html.includes(`id="quiz-${picture}"`));
        }
        const scene = puzzle.scene || [];
        assert.ok(scene.length + Number(Boolean(puzzle.missing)) <= 8);
        for (const [label, , picture] of scene) {
          assert.ok(label.length > 0 && label.length <= 40);
          assert.ok(html.includes(`id="quiz-${picture}"`), `Missing scene picture ${picture}`);
        }
        if (level !== "easy") {
          const easy = parts[partIndex][index];
          assert.notEqual(JSON.stringify([puzzle.question, puzzle.scene]), JSON.stringify([easy.question, easy.scene]));
        }
      }
    }
  }
});

test("harder picture puzzles have unambiguous answers derived from their scenes", () => {
  for (const level of ["medium", "hard"]) {
    for (const part of levels[level].slice(2)) {
      for (const puzzle of part) {
        const labels = puzzle.scene.map(([label]) => label);
        const counts = new Map();
        for (const label of labels) counts.set(label, (counts.get(label) || 0) + 1);
        let expected;
        if (puzzle.question === "Welches Bild setzt die Reihe fort?") {
          assert.ok(puzzle.missing);
          assert.ok(labels.every((label, index) => label === labels[index % 3]));
          assert.equal(counts.size, level === "medium" ? 3 : 2);
          expected = labels[labels.length % 3];
        } else if (puzzle.question === "Welches Bild kommt genau einmal vor?") {
          const unique = [...counts].filter(([, count]) => count === 1);
          assert.equal(unique.length, 1);
          expected = unique[0][0];
        } else if (puzzle.question === "Von welchem Bild siehst du mehr?") {
          const ordered = [...counts].sort((a, b) => b[1] - a[1]);
          assert.equal(ordered.length, 2);
          assert.ok(ordered[0][1] > ordered[1][1]);
          expected = ordered[0][0];
        } else {
          let found = false;
          for (const first of pictures) {
            if (puzzle.question === `Wie viele ${first[1]} siehst du?`) {
              expected = String(counts.get(first[0]));
              found = true;
            }
            for (const second of pictures) {
              if (puzzle.question === `Wie viele ${first[1]} und ${second[1]} zusammen siehst du?`) {
                expected = String(counts.get(first[0]) + counts.get(second[0]));
                found = true;
              }
              if (puzzle.question === `Wie viele ${first[1]} mehr als ${second[1]} siehst du?`) {
                assert.ok(counts.get(first[0]) > counts.get(second[0]));
                expected = String(counts.get(first[0]) - counts.get(second[0]));
                found = true;
              }
            }
          }
          assert.ok(found, puzzle.question);
        }
        assert.equal(puzzle.answers[puzzle.correct][0], expected, `${level}: ${puzzle.question}`);
      }
    }
  }
});
