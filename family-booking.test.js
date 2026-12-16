"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { createApplication } = require("./server");

test("family booking and additional catering requests remain private and require team confirmation", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "erlebniswald-family-"));
  const databasePath = path.join(directory, "test.sqlite");
  let app = createApplication({ databasePath });
  try {
    const now = new Date().toISOString();
    const password = "family-test-password";
    const salt = crypto.randomBytes(16);
    const hash = crypto.scryptSync(password, salt, 64).toString("hex");
    for (const email of ["first@example.test", "second@example.test"]) {
      app.database.prepare(`
        INSERT INTO guest_accounts (email, display_name, password_hash, salt, created_at)
        VALUES (?, 'Testfamilie', ?, ?, ?)
      `).run(email, hash, salt.toString("hex"), now);
    }
    const adminId = app.database.prepare(`
      INSERT INTO users (email, password_hash, salt, role, created_at)
      VALUES ('admin@example.test', ?, ?, 'admin', ?)
    `).run(hash, salt.toString("hex"), now).lastInsertRowid;
    const variant = {
      id: "crate", label: "Kiste", package_units: 6, price_cents: 1000,
      deposit_cents: 100, discount_min_quantity: 3, discount_percent: 10
    };
    const productId = Number(app.database.prepare(`
      INSERT INTO menu_items (category, name, size, price_cents, sales_options, active, updated_by, created_at, updated_at)
      VALUES ('Getränke', 'Testwasser', '1 l', 1000, ?, 1, ?, ?, ?)
    `).run(JSON.stringify([variant]), adminId, now, now).lastInsertRowid);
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
    const bookingBody = {
      offer: "Führung", offerDetail: "Waldspaziergang", requestedDate: "2099-06-01",
      guests: 4, name: "Test Familie", email: "first@example.test", phone: "",
      foodMode: "request", foodItems: [], menuItems: [{ id: productId, variantId: "crate", quantity: 1 }],
      foodNotes: "", accessibilityItems: [], accessibilityNotes: ""
    };
    assert.equal((await request("/familienbuchung")).status, 401);
    assert.equal((await request("/familienbuchung", { cookie: first })).status, 200);
    assert.equal((await request("/api/guest/bookings", { method: "POST", body: bookingBody })).status, 401);
    const created = await request("/api/guest/bookings", { method: "POST", cookie: first, body: bookingBody });
    assert.equal(created.status, 201);
    const { id: bookingId } = await created.json();
    assert.equal((await (await request("/api/guest/bookings", { cookie: first })).json()).bookings[0].id, bookingId);
    assert.deepEqual((await (await request("/api/guest/bookings", { cookie: second })).json()).bookings, []);

    const url = `/api/guest/bookings/${bookingId}/catering-requests`;
    const payload = {
      id: crypto.randomUUID(), menuItems: [{ id: productId, variantId: "crate", quantity: 3 }], notes: "Bitte gekühlt."
    };
    assert.equal((await request(url, { method: "POST", body: payload })).status, 401);
    assert.equal((await request(url, { method: "POST", cookie: second, body: payload })).status, 404);
    assert.equal((await request(url, { method: "POST", cookie: first, body: { ...payload, menuItems: [] } })).status, 400);
    assert.equal((await request(url, {
      method: "POST", cookie: first, body: { ...payload, menuItems: [{ ...payload.menuItems[0], variantId: "missing" }] }
    })).status, 400);
    const saved = await request(url, { method: "POST", cookie: first, body: payload });
    assert.equal(saved.status, 201);
    const savedRequest = (await saved.json()).request;
    assert.equal(savedRequest.status, "pending");
    assert.equal(savedRequest.items[0].total_cents, 3000);
    app.database.prepare("UPDATE menu_items SET sales_options = ? WHERE id = ?")
      .run(JSON.stringify([{ ...variant, price_cents: 1500 }]), productId);
    assert.equal((await request(url, { method: "POST", cookie: first, body: payload })).status, 200);
    assert.equal((await request(url, {
      method: "POST", cookie: first, body: { ...payload, notes: "Verändert" }
    })).status, 409);
    let bookings = (await (await request("/api/guest/bookings", { cookie: first })).json()).bookings;
    assert.equal(bookings[0].menuItems.length, 1);
    assert.equal(bookings[0].cateringRequests.length, 1);
    const teamBookings = (await (await request("/api/bookings", { cookie: admin })).json()).bookings;
    assert.equal(teamBookings[0].catering_requests[0].id, payload.id);

    const decision = `/api/bookings/${bookingId}/catering-requests/${payload.id}`;
    assert.equal((await request(decision, { method: "PATCH", cookie: first, body: { status: "confirmed" } })).status, 401);
    assert.equal((await request(decision, { method: "PATCH", cookie: admin, body: { status: "confirmed" } })).status, 200);
    assert.equal((await request(decision, { method: "PATCH", cookie: admin, body: { status: "confirmed" } })).status, 409);
    bookings = (await (await request("/api/guest/bookings", { cookie: first })).json()).bookings;
    assert.equal(bookings[0].status, "pending");
    assert.equal(bookings[0].menuItems.length, 2);
    assert.equal(bookings[0].cateringRequests[0].status, "confirmed");
    assert.equal(bookings[0].menuItems[1].total_cents, 3000);

    const rejectedId = crypto.randomUUID();
    assert.equal((await request(url, {
      method: "POST", cookie: first, body: { ...payload, id: rejectedId }
    })).status, 201);
    assert.equal((await request(`/api/bookings/${bookingId}/catering-requests/${rejectedId}`, {
      method: "PATCH", cookie: admin, body: { status: "rejected" }
    })).status, 200);
    bookings = (await (await request("/api/guest/bookings", { cookie: first })).json()).bookings;
    assert.equal(bookings[0].menuItems.length, 2);
    assert.equal(bookings[0].cateringRequests.find((item) => item.id === rejectedId).status, "rejected");
    const staleId = crypto.randomUUID();
    assert.equal((await request(url, {
      method: "POST", cookie: first, body: { ...payload, id: staleId }
    })).status, 201);
    app.database.prepare("UPDATE bookings SET requested_date = '2000-01-01' WHERE id = ?").run(bookingId);
    assert.equal((await request(url, {
      method: "POST", cookie: first, body: { ...payload, id: crypto.randomUUID() }
    })).status, 409);
    assert.equal((await request(`/api/bookings/${bookingId}/catering-requests/${staleId}`, {
      method: "PATCH", cookie: admin, body: { status: "confirmed" }
    })).status, 409);
    assert.equal((await request(`/api/bookings/${bookingId}/catering-requests/${staleId}`, {
      method: "PATCH", cookie: admin, body: { status: "rejected" }
    })).status, 200);
    assert.equal((await request("/api/guest/child-mode", { method: "POST", cookie: first })).status, 200);
    assert.equal((await request("/familienbuchung", { cookie: first })).status, 403);
    assert.equal((await request("/api/guest/bookings", { method: "POST", cookie: first, body: bookingBody })).status, 403);
    assert.equal((await request(url, { method: "POST", cookie: first, body: { ...payload, id: crypto.randomUUID() } })).status, 403);

    await app.close();
    app = createApplication({ databasePath });
    assert.equal(app.database.prepare("SELECT COUNT(*) AS count FROM guest_catering_requests").get().count, 3);
    assert.equal(JSON.parse(app.database.prepare("SELECT menu_items FROM bookings WHERE id = ?").get(bookingId).menu_items).length, 2);
  } finally {
    await app.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
