"use strict";

const crypto = require("node:crypto");
const path = require("node:path");
const { createApplication } = require("./server");

const TEST_EMAIL = "test-admin@example.invalid";
const TEST_PASSWORD = "Trappenkamp-Test-2026!";
const GUEST_EMAIL = "test-familie@example.invalid";
const GUEST_PASSWORD = "Trappenkamp-Familie-2026!";
const GUEST_BOOKING_ID = "90000000-0000-4000-8000-000000000001";
const DATABASE_PATH = process.env.DATABASE_PATH ||
  path.join(__dirname, "testdaten", "bookings.sqlite");

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

async function prepareTestData() {
  const app = createApplication({ databasePath: DATABASE_PATH });
  const { database } = app;

  try {
    let user = database.prepare("SELECT id, email FROM users WHERE email = ?").get(TEST_EMAIL);
    if (!user) {
      const salt = crypto.randomBytes(16);
      const result = database.prepare(`
        INSERT INTO users (email, password_hash, salt, role, created_at)
        VALUES (?, ?, ?, 'admin', ?)
      `).run(
        TEST_EMAIL,
        hashPassword(TEST_PASSWORD, salt),
        salt.toString("hex"),
        new Date().toISOString()
      );
      user = { id: Number(result.lastInsertRowid), email: TEST_EMAIL };
      console.log(`Created local test admin ${TEST_EMAIL}.`);
    } else {
      console.log(`Keeping existing local test admin ${TEST_EMAIL}.`);
    }

    let guest = database.prepare("SELECT id FROM guest_accounts WHERE email = ?").get(GUEST_EMAIL);
    if (!guest) {
      const salt = crypto.randomBytes(16);
      const result = database.prepare(`
        INSERT INTO guest_accounts (email, display_name, password_hash, salt, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(
        GUEST_EMAIL,
        "Testfamilie Beispiel",
        hashPassword(GUEST_PASSWORD, salt),
        salt.toString("hex"),
        new Date().toISOString()
      );
      guest = { id: Number(result.lastInsertRowid) };
      console.log(`Created local test family ${GUEST_EMAIL}.`);
    } else {
      console.log(`Keeping existing local test family ${GUEST_EMAIL}.`);
    }

    const now = new Date();
    const timestamp = now.toISOString();
    const requestedDate = (daysAhead) => {
      const date = new Date(now);
      date.setDate(date.getDate() + daysAhead);
      return date.toISOString().slice(0, 10);
    };

    const insertBooking = database.prepare(`
      INSERT OR IGNORE INTO bookings (
        id, offer, requested_date, facility_id, guests, name, email, phone, food_mode,
        food_items, menu_items, food_notes, accessibility_items, accessibility_notes,
        status, staff_note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'bring', '[]', '[]', '', '[]', '', ?, '', ?, ?)
    `);
    const facilityId = database.prepare("SELECT id FROM facilities ORDER BY id LIMIT 1").get().id;
    insertBooking.run(
      "demo-pending-booking", "Grillplatz", requestedDate(14), facilityId, 12,
      "Testfamilie Beispiel", "besucher@example.invalid", "0000 000000",
      "pending", timestamp, timestamp
    );
    insertBooking.run(
      "demo-confirmed-booking", "Grillplatz", requestedDate(21), facilityId, 8,
      "Testgruppe Wald", "gruppe@example.invalid", "0000 000001",
      "confirmed", timestamp, timestamp
    );
    const pastDate = requestedDate(-10);
    database.prepare(`
      INSERT OR IGNORE INTO bookings (
        id, offer, requested_date, facility_id, guests, name, email, phone, food_mode,
        food_items, menu_items, food_notes, accessibility_items, accessibility_notes,
        status, staff_note, created_at, updated_at
      ) VALUES (?, 'Grillplatz', ?, ?, 4, ?, ?, '', 'request', ?, '[]', '', '[]', '',
        'confirmed', '', ?, ?)
    `).run(
      GUEST_BOOKING_ID,
      pastDate,
      facilityId,
      "Testfamilie Beispiel",
      GUEST_EMAIL,
      JSON.stringify(["Wasser", "Knabberbox"]),
      timestamp,
      timestamp
    );
    database.prepare(`
      INSERT OR IGNORE INTO guest_booking_links (booking_id, guest_account_id, created_at)
      VALUES (?, ?, ?)
    `).run(GUEST_BOOKING_ID, guest.id, timestamp);
    database.prepare(`
      INSERT OR IGNORE INTO booking_condition_reports (
        booking_id, condition_level, notes, updated_by, updated_by_email, updated_at
      ) VALUES (?, 'light_litter', 'Demo-Bericht: etwas Verpackungsmüll am Platz.', ?, ?, ?)
    `).run(GUEST_BOOKING_ID, user.id, user.email, timestamp);
    database.prepare(`
      INSERT OR IGNORE INTO guest_news (
        id, category, title, body, event_date, is_active, created_by,
        created_by_email, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
    `).run(
      990001,
      "assortment",
      "Neu im Sortiment: Knabberbox",
      "Eine gemischte Knabberbox ist jetzt als Beispielartikel im lokalen Testkatalog zu sehen.",
      null,
      user.id,
      user.email,
      timestamp,
      timestamp
    );
    database.prepare(`
      INSERT OR IGNORE INTO guest_news (
        id, category, title, body, event_date, is_active, created_by,
        created_by_email, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
    `).run(
      990002,
      "event",
      "Demo: Familien-Waldtag",
      "Ein Beispieltermin für eine Familienveranstaltung. Diese Nachricht ist nur eine lokale Testankündigung.",
      requestedDate(30),
      user.id,
      user.email,
      timestamp,
      timestamp
    );
    database.prepare(`
      INSERT OR IGNORE INTO guest_messages (
        id, guest_account_id, category, subject, message, status, created_at, updated_at
      ) VALUES (990001, ?, 'idea', 'Demo-Sortimentswunsch',
        'Wäre eine weitere Knabberbox-Variante für Familien möglich?', 'open', ?, ?)
    `).run(guest.id, timestamp, timestamp);

    const subcategory = database.prepare(`
      SELECT id FROM menu_subcategories
      WHERE category = 'Getränke' AND name = 'Wasser'
    `).get();
    database.prepare(`
      INSERT OR IGNORE INTO menu_items (
        id, category, subcategory_id, name, size, price_cents, active,
        updated_by, created_at, updated_at
      ) VALUES (990001, 'Getränke', ?, 'Demo-Mineralwasser', '0,5 l', 150, 1, ?, ?, ?)
    `).run(subcategory.id, user.id, timestamp, timestamp);

    const equipmentCategory = database.prepare(`
      SELECT id FROM equipment_categories
      WHERE parent_id IS NULL AND name = 'Maschinen/Geräte'
    `).get();
    database.prepare(`
      INSERT OR IGNORE INTO inventory_items (
        id, name, category, equipment_category_id, description, quantity, unit,
        created_by, created_by_email, created_at, updated_at
      ) VALUES (
        990001, 'Demo-Bollerwagen', 'Maschinen/Geräte', ?, 'Beispielbestand für lokale Tests',
        3, 'Stück', ?, ?, ?, ?
      )
    `).run(equipmentCategory.id, user.id, user.email, timestamp, timestamp);

    const vehicleCategory = database.prepare(`
      SELECT id FROM vehicle_categories WHERE name = 'PKW'
    `).get();
    database.prepare(`
      INSERT OR IGNORE INTO vehicles (
        id, category_id, name, vehicle_number, manufacturer, model, purpose,
        created_by, created_by_email, created_at, updated_at
      ) VALUES (
        990001, ?, 'Demo-Servicefahrzeug', 'TEST-01', 'Beispiel', 'Testmodell',
        'Nur Beispieldaten', ?, ?, ?, ?
      )
    `).run(vehicleCategory.id, user.id, user.email, timestamp, timestamp);

    database.prepare(`
      INSERT OR IGNORE INTO purchase_requests (
        id, product_name, category, subcategory, size, supplier_url, quantity,
        supplier_price_cents, estimated_total_cents, note, requester_user_id,
        requester_email, status, created_at, updated_at
      ) VALUES (
        990001, 'Demo-Verbrauchsmaterial', 'Getränke', 'Wasser', '0,5 l',
        'https://example.invalid/testprodukt', 2, 150, 300, 'Nur Beispieldaten',
        ?, ?, 'pending', ?, ?
      )
    `).run(user.id, user.email, timestamp, timestamp);

    const taskDue = requestedDate(7);
    database.prepare(`
      INSERT OR IGNORE INTO management_tasks (
        id, title, due_at, assigned_user_id, assigned_email, created_by,
        created_by_email, status, created_at
      ) VALUES (
        990001, 'Demo-Aufgabe: Testansicht prüfen', ?, ?, ?, ?, ?, 'open', ?
      )
    `).run(taskDue, user.id, user.email, user.id, user.email, timestamp);

    console.log("Local sample bookings, family account, news, family feedback, inventory, vehicle, purchase, and task data are ready.");
    console.log(`Test login: ${TEST_EMAIL} / ${TEST_PASSWORD}`);
    console.log(`Family login: ${GUEST_EMAIL} / ${GUEST_PASSWORD}`);
    console.log(`Database: ${DATABASE_PATH}`);
  } finally {
    await app.close();
  }
}

prepareTestData().catch((error) => {
  console.error("Could not prepare local test data:", error);
  process.exitCode = 1;
});
