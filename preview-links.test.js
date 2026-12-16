"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

async function checkPreview(location, response) {
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  const script = html.match(/<script id="previewServerCheck">([\s\S]*?)<\/script>/);
  assert.ok(script);
  const elements = {
    previewServerNotice: { hidden: true },
    footerFamilyPortal: { href: "/gast" },
    footerTeamPortal: { href: "/team" }
  };
  let fetchCount = 0;
  const document = { getElementById: (id) => elements[id] };
  const fetch = async () => { fetchCount += 1; return response; };
  vm.runInNewContext(script[1], { document, location, fetch, console });
  await new Promise((resolve) => setImmediate(resolve));
  return { elements, fetchCount };
}

test("static Live Server and file previews direct portal links to the default application server", async () => {
  const locations = [
    { protocol: "file:", hostname: "", port: "" },
    { protocol: "http:", hostname: "127.0.0.1", port: "5500" }
  ];
  for (const location of locations) {
    const { elements } = await checkPreview(location, { status: 404, text: async () => "Cannot GET /api/status" });
    assert.equal(elements.previewServerNotice.hidden, false);
    assert.equal(elements.footerFamilyPortal.href, "http://127.0.0.1:4177/gast");
    assert.equal(elements.footerTeamPortal.href, "http://127.0.0.1:4177/team");
  }
});

test("a real application server on port 5500 or another port keeps same-origin portal links", async () => {
  for (const port of ["5500", "4178"]) {
    const { elements, fetchCount } = await checkPreview(
      { protocol: "http:", hostname: "127.0.0.1", port },
      { status: 200, text: async () => '{"setupRequired":false}' }
    );
    assert.equal(elements.previewServerNotice.hidden, true);
    assert.equal(elements.footerFamilyPortal.href, "/gast");
    assert.equal(elements.footerTeamPortal.href, "/team");
    assert.equal(fetchCount, port === "5500" ? 1 : 0);
  }
});
