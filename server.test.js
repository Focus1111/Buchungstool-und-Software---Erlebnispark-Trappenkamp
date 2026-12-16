"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { after, test } = require("node:test");
const { createApplication } = require("./server");

const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "erlebniswald-booking-"));
let supplierPageHtml = "";
let supplierCatalogHtml = "";
const supplierProductPages = new Map();
const app = createApplication({
  databasePath: path.join(temporaryDirectory, "test.sqlite"),
  setupToken: "local-test-setup-token",
  fetch: async (url) => {
    const html = url.includes("/m/getraenke/wasser-saefte-limonaden?")
      ? supplierCatalogHtml
      : supplierProductPages.get(url) || supplierPageHtml;
    return new Response(html, {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8" }
    });
  }
});

let baseUrl;
let adminCookie;
let teamCookie;

const serverReady = new Promise((resolve) => {
  app.server.listen(0, "127.0.0.1", () => {
    baseUrl = `http://127.0.0.1:${app.server.address().port}`;
    resolve();
  });
});

async function postJson(route, body, cookie) {
  return fetch(`${baseUrl}${route}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {})
    },
    body: JSON.stringify(body)
  });
}

after(async () => {
  await app.close();
  fs.rmSync(temporaryDirectory, { recursive: true, force: true });
});

test("local booking workflow persists requests and protects team data", async () => {
  await serverReady;

  const statusResponse = await fetch(`${baseUrl}/api/status`);
  assert.deepEqual(await statusResponse.json(), { setupRequired: true });

  test("migrates legacy menu categories without guessing subcategories", async () => {
    const legacyDatabasePath = path.join(temporaryDirectory, "legacy.sqlite");
    const legacyDatabase = new DatabaseSync(legacyDatabasePath);
    legacyDatabase.exec(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        role TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );
      CREATE TABLE guest_accounts (
        id INTEGER PRIMARY KEY,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );
      CREATE TABLE bookings (
        id TEXT PRIMARY KEY,
        requested_date TEXT NOT NULL,
        status TEXT NOT NULL
      );
      CREATE TABLE facility_handovers (
        id INTEGER PRIMARY KEY,
        booking_id TEXT NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
        keys_given_at TEXT NOT NULL DEFAULT '',
        keys_given_by TEXT NOT NULL DEFAULT '',
        keys_returned_at TEXT NOT NULL DEFAULT '',
        keys_returned_by TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        updated_by INTEGER NOT NULL REFERENCES users(id),
        updated_by_email TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE facilities (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        capacity INTEGER,
        notes TEXT NOT NULL DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE menu_items (
        id INTEGER PRIMARY KEY,
        category TEXT NOT NULL,
        name TEXT NOT NULL,
        size TEXT NOT NULL DEFAULT '',
        price_cents INTEGER NOT NULL,
        sales_options TEXT NOT NULL DEFAULT '[]',
        active INTEGER NOT NULL DEFAULT 0,
        updated_by INTEGER NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE purchase_requests (
        id INTEGER PRIMARY KEY,
        category TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
    legacyDatabase.prepare(`
      INSERT INTO users (id, email, password_hash, salt, role, active, created_at)
      VALUES (1, 'legacy@example.test', 'hash', 'salt', 'admin', 1, ?)
    `).run(new Date().toISOString());
    legacyDatabase.prepare(`
      INSERT INTO guest_accounts (id, email, display_name, password_hash, salt, active, created_at)
      VALUES (1, 'legacy-family@example.test', 'Alte Familie', 'hash', 'salt', 1, ?)
    `).run(new Date().toISOString());
    legacyDatabase.prepare(`
      INSERT INTO bookings (id, requested_date, status)
      VALUES ('legacy-booking', '2030-01-02', 'confirmed')
    `).run();
    legacyDatabase.prepare(`
      INSERT INTO facility_handovers (
        id, booking_id, keys_given_at, keys_given_by, notes, updated_by,
        updated_by_email, updated_at
      ) VALUES (1, 'legacy-booking', '2030-01-01T10:00:00.000Z',
        'legacy@example.test', 'Legacy handover', 1, 'legacy@example.test', ?)
    `).run(new Date().toISOString());
    legacyDatabase.prepare(`
      INSERT INTO facilities (id, name, capacity, notes, active, created_at, updated_at)
      VALUES (1, 'Ringwall-Pavillon', 50, 'Nur intern', 1, ?, ?)
    `).run(new Date().toISOString(), new Date().toISOString());
    legacyDatabase.prepare(`
      INSERT INTO menu_items (id, category, name, price_cents, active, updated_by, created_at, updated_at)
      VALUES (1, 'Getränk', 'Altes Wasser', 100, 1, 1, ?, ?)
    `).run(new Date().toISOString(), new Date().toISOString());
    legacyDatabase.prepare(`
      INSERT INTO purchase_requests (id, category, status, created_at)
      VALUES (1, 'Snack', 'pending', ?)
    `).run(new Date().toISOString());
    legacyDatabase.close();

    const legacyApp = createApplication({
      databasePath: legacyDatabasePath,
      setupToken: "legacy-migration-test-token"
    });
    await new Promise((resolve) => legacyApp.server.listen(0, "127.0.0.1", resolve));
    let legacyBackup;
    try {
      const migratedItem = legacyApp.database.prepare(`
        SELECT category, subcategory_id FROM menu_items WHERE id = 1
      `).get();
      const migratedUserPasswordFlag = legacyApp.database.prepare(`
        SELECT must_change_password FROM users WHERE id = 1
      `).get();
      const migratedGuestPasswordFlag = legacyApp.database.prepare(`
        SELECT must_change_password FROM guest_accounts WHERE id = 1
      `).get();
      assert.equal(migratedUserPasswordFlag.must_change_password, 0);
      assert.equal(migratedGuestPasswordFlag.must_change_password, 0);
      const migratedHandover = legacyApp.database.prepare(`
        SELECT key_recipient_name, recipient_id_checked, notes
        FROM facility_handovers WHERE booking_id = 'legacy-booking'
      `).get();
      assert.equal(migratedHandover.key_recipient_name, "");
      assert.equal(migratedHandover.recipient_id_checked, 0);
      assert.equal(migratedHandover.notes, "Legacy handover");
      assert.equal(migratedItem.category, "Getränke");
      assert.equal(migratedItem.subcategory_id, null);
      const migratedRequest = legacyApp.database.prepare(`
        SELECT category, subcategory FROM purchase_requests WHERE id = 1
      `).get();
      assert.equal(migratedRequest.category, "Snacks");
      assert.equal(migratedRequest.subcategory, "");
      assert.equal(
        legacyApp.database.prepare("SELECT facility_id FROM bookings WHERE id = 'legacy-booking'").get().facility_id,
        null
      );
      const migratedFacility = legacyApp.database.prepare(`
        SELECT group_name, price_cents, price_period, public_details,
          amenities, public_rules, notes FROM facilities WHERE id = 1
      `).get();
      assert.equal(migratedFacility.group_name, "Ringwall-Pavillon");
      assert.equal(migratedFacility.price_cents, 6000);
      assert.equal(migratedFacility.price_period, "pro Tag");
      assert.match(migratedFacility.public_details, /Tischen und Bänken/);
      assert.match(migratedFacility.amenities, /Überdachter Sitzbereich/);
      assert.equal(migratedFacility.public_rules, "");
      assert.equal(migratedFacility.notes, "Nur intern");
      legacyBackup = legacyApp.createBackup();
    } finally {
      await legacyApp.close();
    }
    const changedLegacyDatabase = new DatabaseSync(legacyDatabasePath);
    changedLegacyDatabase.prepare("UPDATE menu_items SET name = 'Geänderter Artikel' WHERE id = 1").run();
    changedLegacyDatabase.close();
    fs.writeFileSync(
      `${legacyDatabasePath}.restore-request.json`,
      JSON.stringify({ fileName: legacyBackup.fileName })
    );
    const restoredApp = createApplication({ databasePath: legacyDatabasePath });
    try {
      assert.equal(
        restoredApp.database.prepare("SELECT name FROM menu_items WHERE id = 1").get().name,
        "Altes Wasser"
      );
      assert.equal(
        restoredApp.database.prepare("SELECT facility_id FROM bookings WHERE id = 'legacy-booking'").get().facility_id,
        null
      );
    } finally {
      await restoredApp.close();
    }
  });

  test("preserves existing facility pricing while adding unit and amenity fields", async () => {
    const customizedDatabasePath = path.join(temporaryDirectory, "customized-facilities.sqlite");
    const customizedDatabase = new DatabaseSync(customizedDatabasePath);
    customizedDatabase.exec(`
      CREATE TABLE facilities (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        capacity INTEGER,
        notes TEXT NOT NULL DEFAULT '',
        price_cents INTEGER,
        price_period TEXT NOT NULL DEFAULT '',
        public_details TEXT NOT NULL DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    customizedDatabase.prepare(`
      INSERT INTO facilities (
        id, name, capacity, notes, price_cents, price_period, public_details,
        active, created_at, updated_at
      ) VALUES (1, 'Ringwall-Pavillon', 50, 'Intern', 4444, 'pro Feier', 'Eigene Beschreibung', 1, ?, ?)
    `).run(new Date().toISOString(), new Date().toISOString());
    customizedDatabase.close();

    const customizedApp = createApplication({ databasePath: customizedDatabasePath });
    try {
      const facility = customizedApp.database.prepare(`
        SELECT group_name, price_cents, price_period, public_details, amenities, public_rules
        FROM facilities WHERE id = 1
      `).get();
      assert.equal(facility.group_name, "Ringwall-Pavillon");
      assert.equal(facility.price_cents, 4444);
      assert.equal(facility.price_period, "pro Feier");
      assert.equal(facility.public_details, "Eigene Beschreibung");
      assert.match(facility.amenities, /Überdachter Sitzbereich/);
      assert.equal(facility.public_rules, "");
    } finally {
      await customizedApp.close();
    }
  });

  const unauthorized = await fetch(`${baseUrl}/api/bookings`);
  assert.equal(unauthorized.status, 401);

  const anonymousSession = await fetch(`${baseUrl}/api/session`);
  assert.equal(anonymousSession.status, 200);
  assert.deepEqual(await anonymousSession.json(), { authenticated: false });

  const wrongSetup = await postJson("/api/setup", {
    setupToken: "wrong",
    email: "admin@example.test",
    password: "a-very-long-test-password"
  });
  assert.equal(wrongSetup.status, 403);

  const createdAdmin = await postJson("/api/setup", {
    setupToken: "local-test-setup-token",
    email: "admin@example.test",
    password: "a-very-long-test-password"
  });
  assert.equal(createdAdmin.status, 201);

  const login = await postJson("/api/login", {
    email: "admin@example.test",
    password: "a-very-long-test-password"
  });
  assert.equal(login.status, 200);
  adminCookie = login.headers.get("set-cookie").split(";")[0];

  const menuCategoriesResponse = await fetch(`${baseUrl}/api/menu/subcategories`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal(menuCategoriesResponse.status, 200);
  const menuCategories = await menuCategoriesResponse.json();
  assert.deepEqual(menuCategories.categories, ["Getränke", "Snacks", "Grillgut", "Sonstiges"]);
  const waterSubcategory = menuCategories.subcategories
    .find((entry) => entry.category === "Getränke" && entry.name === "Wasser");
  const juiceSubcategory = menuCategories.subcategories
    .find((entry) => entry.category === "Getränke" && entry.name === "Säfte/Schorlen");
  const sweetSubcategory = menuCategories.subcategories
    .find((entry) => entry.category === "Snacks" && entry.name === "Süßes");
  assert.ok(juiceSubcategory);
  assert.ok(sweetSubcategory);

  const createdSubcategoryResponse = await postJson("/api/menu/subcategories", {
    category: "Getränke",
    name: "Hausgemachte Getränke"
  }, adminCookie);
  assert.equal(createdSubcategoryResponse.status, 201);
  const createdSubcategory = await createdSubcategoryResponse.json();
  const duplicateSubcategoryResponse = await postJson("/api/menu/subcategories", {
    category: "Getränke",
    name: "Hausgemachte Getränke"
  }, adminCookie);
  assert.equal(duplicateSubcategoryResponse.status, 409);
  const renamedSubcategoryResponse = await fetch(
    `${baseUrl}/api/menu/subcategories/${createdSubcategory.id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({ name: "Hausgemachte Limonaden" })
    }
  );
  assert.equal(renamedSubcategoryResponse.status, 200);

  const rejectedSupplierSource = await postJson("/api/menu", {
    category: "Getränke",
    subcategoryId: juiceSubcategory.id,
    name: "Ungültige Quelle",
    size: "",
    supplierUrl: "https://example.com/p/product",
    variants: [{
      label: "Einzel",
      packageUnits: 1,
      priceCents: 100,
      depositCents: 0,
      discountMinQuantity: 0,
      discountPercent: 0
    }],
    active: false
  }, adminCookie);
  assert.equal(rejectedSupplierSource.status, 400);

  const menuItemResponse = await postJson("/api/menu", {
    category: "Getränke",
    subcategoryId: juiceSubcategory.id,
    name: "Apfelschorle",
    size: "0,33 l",
    supplierUrl: "https://www.hofladen-weissenbach.de/p/test-produkt",
    variants: [
      {
        label: "Einzelflasche",
        packageUnits: 1,
        priceCents: 250,
        depositCents: 25,
        discountMinQuantity: 0,
        discountPercent: 0
      },
      {
        label: "Kiste",
        packageUnits: 12,
        priceCents: 2400,
        depositCents: 300,
        discountMinQuantity: 3,
        discountPercent: 10
      }
    ],
    active: true
  }, adminCookie);
  assert.equal(menuItemResponse.status, 201);
  const menuItem = await menuItemResponse.json();
  const renamedCategoriesResponse = await fetch(`${baseUrl}/api/menu/subcategories`, {
    headers: { Cookie: adminCookie }
  });
  const renamedCategories = await renamedCategoriesResponse.json();
  assert.ok(renamedCategories.subcategories.some((entry) =>
    entry.id === createdSubcategory.id && entry.name === "Hausgemachte Limonaden"));

  const mismatchedSubcategory = await postJson("/api/menu", {
    category: "Snacks",
    subcategoryId: juiceSubcategory.id,
    name: "Falsch zugeordnet",
    size: "",
    variants: [{
      label: "Einzeln",
      packageUnits: 1,
      priceCents: 100,
      depositCents: 0,
      discountMinQuantity: 0,
      discountPercent: 0
    }],
    active: false
  }, adminCookie);
  assert.equal(mismatchedSubcategory.status, 400);

  const customSubcategoryItemResponse = await postJson("/api/menu", {
    category: "Getränke",
    subcategoryId: createdSubcategory.id,
    name: "Hauslimonade",
    size: "0,33 l",
    variants: [{
      label: "Glas",
      packageUnits: 1,
      priceCents: 250,
      depositCents: 0,
      discountMinQuantity: 0,
      discountPercent: 0
    }],
    active: false
  }, adminCookie);
  assert.equal(customSubcategoryItemResponse.status, 201);
  const customSubcategoryItemId = (await customSubcategoryItemResponse.json()).id;
  const customMenuManageResponse = await fetch(`${baseUrl}/api/menu/manage`, {
    headers: { Cookie: adminCookie }
  });
  const customMenuItem = (await customMenuManageResponse.json()).items
    .find((item) => item.id === customSubcategoryItemId);
  assert.equal(customMenuItem.subcategory, "Hausgemachte Limonaden");

  supplierPageHtml = `
    <div class="product__price">8,30 € <span class="unit">/ Kiste</span></div>
    <div class="product__image"><img src="https://www.hofladen-weissenbach.de/product.jpg" alt="Produktfoto"></div>
    <div class="oo-dnr-container oo-dnr-ingredients-container">
      <div class="oo-dnr-container-in"><p>Wasser, Kohlensäure</p></div>
    </div>`;
  const firstSourceCheck = await postJson(
    `/api/menu/${menuItem.id}/check-source`, {}, adminCookie
  );
  assert.equal(firstSourceCheck.status, 200);
  assert.equal((await firstSourceCheck.json()).changed, false);

  const managedMenu = await fetch(`${baseUrl}/api/menu/manage`, {
    headers: { Cookie: adminCookie }
  });
  const managedItems = await managedMenu.json();
  assert.equal(managedItems.items[0].supplier_price_cents, 830);
  assert.equal(managedItems.items[0].supplier_status, "Geprüft");
  assert.equal(managedItems.items[0].image_url, "https://www.hofladen-weissenbach.de/product.jpg");
  assert.equal(managedItems.items[0].ingredients, "Wasser, Kohlensäure");

  const unapprovedMenuItemResponse = await postJson("/api/menu", {
    category: "Snacks",
    subcategoryId: sweetSubcategory.id,
    name: "Testkeks",
    size: "1 Stück",
    variants: [{
      label: "Einzeln",
      packageUnits: 1,
      priceCents: 100,
      depositCents: 0,
      discountMinQuantity: 0,
      discountPercent: 0
    }],
    active: false
  }, adminCookie);
  assert.equal(unapprovedMenuItemResponse.status, 201);
  const unapprovedMenuItem = await unapprovedMenuItemResponse.json();

  const publicMenu = await fetch(`${baseUrl}/api/menu`);
  assert.equal(publicMenu.status, 200);
  const publicItems = await publicMenu.json();
  assert.equal(publicItems.items.length, 1);
  assert.equal(publicItems.items[0].name, "Apfelschorle");
  assert.equal(publicItems.items[0].category, "Getränke");
  assert.equal(publicItems.items[0].subcategory, "Säfte/Schorlen");
  assert.equal(publicItems.items[0].supplier_price_cents, undefined);
  assert.equal(publicItems.items[0].image_url, "https://www.hofladen-weissenbach.de/product.jpg");
  const crateVariant = publicItems.items[0].variants.find((variant) => variant.label === "Kiste");
  assert.ok(crateVariant);

  supplierPageHtml = supplierPageHtml.replace("8,30 €", "9,10 €");
  const changedSourceCheck = await postJson(
    `/api/menu/${menuItem.id}/check-source`, {}, adminCookie
  );
  assert.equal(changedSourceCheck.status, 200);
  assert.equal((await changedSourceCheck.json()).changed, true);
  const menuAfterSupplierChange = await fetch(`${baseUrl}/api/menu`);
  const unchangedSalesPrice = (await menuAfterSupplierChange.json()).items[0].variants[0].price_cents;
  assert.equal(unchangedSalesPrice, 250);
  const sourceReview = await fetch(`${baseUrl}/api/menu/manage`, {
    headers: { Cookie: adminCookie }
  });
  const sourceReviewItems = await sourceReview.json();
  assert.equal(sourceReviewItems.items[0].supplier_previous_price_cents, 830);
  assert.equal(sourceReviewItems.items[0].supplier_price_cents, 910);
  assert.equal(sourceReviewItems.items[0].supplier_status, "Änderung prüfen");

  const repeatedSourceCheck = await postJson(
    `/api/menu/${menuItem.id}/check-source`, {}, adminCookie
  );
  assert.equal((await repeatedSourceCheck.json()).changed, false);
  const unresolvedReview = await fetch(`${baseUrl}/api/menu/manage`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal((await unresolvedReview.json()).items[0].supplier_status, "Änderung prüfen");

  supplierPageHtml = "<html><body>Produktseite geändert</body></html>";
  const failedSourceCheck = await postJson(
    `/api/menu/${menuItem.id}/check-source`, {}, adminCookie
  );
  assert.equal(failedSourceCheck.status, 502);
  const failedReview = await fetch(`${baseUrl}/api/menu/manage`, {
    headers: { Cookie: adminCookie }
  });
  const failedReviewItem = (await failedReview.json()).items[0];
  assert.equal(failedReviewItem.supplier_status, "Änderung prüfen");
  assert.match(failedReviewItem.supplier_error, /eindeutiger Anbieterpreis/);

  const acknowledgedReview = await postJson(
    `/api/menu/${menuItem.id}/acknowledge-source`, {}, adminCookie
  );
  assert.equal(acknowledgedReview.status, 200);
  const acknowledgedItemResponse = await fetch(`${baseUrl}/api/menu/manage`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal((await acknowledgedItemResponse.json()).items[0].supplier_status, "Geprüft");

  const waterStillUrl = "https://www.hofladen-weissenbach.de/p/wasser-still?path=/n_5/g_58/sg_10";
  const waterMediumUrl = "https://www.hofladen-weissenbach.de/p/wasser-medium?path=/n_5/g_58/sg_10";
  supplierCatalogHtml = `
    <h3 class="product-list-tile__name"><a href="${waterStillUrl}">Wasser still</a></h3>
    <h3 class="product-list-tile__name"><a href="${waterMediumUrl}">Wasser medium</a></h3>
    <h3 class="product-list-tile__name"><a href="http://[">Ungültiger Link</a></h3>
    <h3 class="product-list-tile__name"><a href="/p/saft?path=/n_5/g_58">Saft</a></h3>`;
  supplierProductPages.set(waterStillUrl, `
    <h1>Hornberger Lebensquelle still</h1>
    <meta name="description" content="6 x 1 l">
    <div class="product__price">8,30 €</div>`);
  supplierProductPages.set(waterMediumUrl, "<html><body>Kein Preis</body></html>");

  const importedWaterResponse = await postJson(
    "/api/menu/import-water-catalog", {}, adminCookie
  );
  assert.equal(importedWaterResponse.status, 200);
  const importedWaterResult = await importedWaterResponse.json();
  assert.equal(importedWaterResult.total, 2);
  assert.equal(importedWaterResult.inserted, 2);
  assert.equal(importedWaterResult.updated, 0);
  assert.equal(importedWaterResult.failed, 1);
  const importedMenuResponse = await fetch(`${baseUrl}/api/menu/manage`, {
    headers: { Cookie: adminCookie }
  });
  let importedMenuItems = (await importedMenuResponse.json()).items;
  const waterStill = importedMenuItems.find((item) => item.supplier_url === waterStillUrl);
  const waterMedium = importedMenuItems.find((item) => item.supplier_url === waterMediumUrl);
  assert.equal(waterStill.name, "Hornberger Lebensquelle still");
  assert.equal(waterStill.size, "6 x 1 l");
  assert.equal(waterStill.supplier_price_cents, 830);
  assert.equal(waterStill.price_cents, 0);
  assert.equal(waterStill.active, false);
  assert.equal(waterStill.requires_sale_price, true);
  assert.equal(waterMedium.name, "Wasser medium");
  assert.equal(waterMedium.supplier_price_cents, null);
  assert.equal(waterMedium.supplier_status, "Prüfung fehlgeschlagen");
  assert.equal(waterMedium.active, false);

  const unapprovedWaterMenu = await fetch(`${baseUrl}/api/menu`);
  assert.equal((await unapprovedWaterMenu.json()).items.length, 1);
  const zeroPriceActivation = await fetch(`${baseUrl}/api/menu/${waterStill.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: adminCookie },
    body: JSON.stringify({
      category: "Getränke",
      subcategoryId: waterSubcategory.id,
      name: waterStill.name,
      size: waterStill.size,
      supplierUrl: waterStill.supplier_url,
      variants: waterStill.variants.map((variant) => ({
        id: variant.id,
        label: variant.label,
        packageUnits: variant.package_units,
        priceCents: 0,
        depositCents: variant.deposit_cents,
        discountMinQuantity: variant.discount_min_quantity,
        discountPercent: variant.discount_percent
      })),
      active: true
    })
  });
  assert.equal(zeroPriceActivation.status, 400);

  const approveWater = await fetch(`${baseUrl}/api/menu/${waterStill.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: adminCookie },
    body: JSON.stringify({
      category: "Getränke",
      subcategoryId: waterSubcategory.id,
      name: waterStill.name,
      size: waterStill.size,
      supplierUrl: waterStill.supplier_url,
      imageUrl: waterStill.image_url,
      ingredients: waterStill.ingredients,
      allergens: waterStill.allergens,
      additives: waterStill.additives,
      nutrition: waterStill.nutrition,
      variants: waterStill.variants.map((variant) => ({
        id: variant.id,
        label: variant.label,
        packageUnits: variant.package_units,
        priceCents: 275,
        depositCents: variant.deposit_cents,
        discountMinQuantity: variant.discount_min_quantity,
        discountPercent: variant.discount_percent
      })),
      active: true
    })
  });
  assert.equal(approveWater.status, 200);

  supplierProductPages.set(waterStillUrl, `
    <h1>Hornberger Lebensquelle still</h1>
    <meta name="description" content="6 x 1 l">
    <div class="product__price">9,10 €</div>`);
  const refreshedWaterResponse = await postJson(
    "/api/menu/import-water-catalog", {}, adminCookie
  );
  assert.equal(refreshedWaterResponse.status, 200);
  const refreshedWaterResult = await refreshedWaterResponse.json();
  assert.equal(refreshedWaterResult.inserted, 0);
  assert.equal(refreshedWaterResult.updated, 2);
  assert.equal(refreshedWaterResult.failed, 1);
  const refreshedMenuResponse = await fetch(`${baseUrl}/api/menu/manage`, {
    headers: { Cookie: adminCookie }
  });
  importedMenuItems = (await refreshedMenuResponse.json()).items;
  const refreshedWater = importedMenuItems.find((item) => item.id === waterStill.id);
  assert.equal(refreshedWater.supplier_previous_price_cents, 830);
  assert.equal(refreshedWater.supplier_price_cents, 910);
  assert.equal(refreshedWater.supplier_status, "Änderung prüfen");
  assert.equal(refreshedWater.variants[0].price_cents, 275);
  assert.equal(refreshedWater.active, true);
  assert.equal(refreshedWater.requires_sale_price, false);

  const deactivateWater = await fetch(`${baseUrl}/api/menu/${waterStill.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: adminCookie },
    body: JSON.stringify({
      category: "Getränke",
      subcategoryId: waterSubcategory.id,
      name: refreshedWater.name,
      size: refreshedWater.size,
      supplierUrl: refreshedWater.supplier_url,
      imageUrl: refreshedWater.image_url,
      ingredients: refreshedWater.ingredients,
      allergens: refreshedWater.allergens,
      additives: refreshedWater.additives,
      nutrition: refreshedWater.nutrition,
      variants: refreshedWater.variants.map((variant) => ({
        id: variant.id,
        label: variant.label,
        packageUnits: variant.package_units,
        priceCents: variant.price_cents,
        depositCents: variant.deposit_cents,
        discountMinQuantity: variant.discount_min_quantity,
        discountPercent: variant.discount_percent
      })),
      active: false
    })
  });
  assert.equal(deactivateWater.status, 200);

  const staffAccount = await postJson("/api/users", {
    email: "team@example.test",
    password: "another-long-test-password"
  }, adminCookie);
  assert.equal(staffAccount.status, 201);

  const teamLogin = await postJson("/api/login", {
    email: "team@example.test",
    password: "another-long-test-password"
  });
  assert.equal(teamLogin.status, 200);
  teamCookie = teamLogin.headers.get("set-cookie").split(";")[0];

  const forbiddenWaterImport = await postJson(
    "/api/menu/import-water-catalog", {}, teamCookie
  );
  assert.equal(forbiddenWaterImport.status, 403);

  const forbiddenSubcategoryManagement = await fetch(`${baseUrl}/api/menu/subcategories`, {
    headers: { Cookie: teamCookie }
  });
  assert.equal(forbiddenSubcategoryManagement.status, 403);

  const equipmentCategoriesResponse = await fetch(`${baseUrl}/api/inventory/categories`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal(equipmentCategoriesResponse.status, 200);
  const equipmentCategories = (await equipmentCategoriesResponse.json()).categories;
  const equipmentRoot = equipmentCategories.find((category) =>
    category.name === "Maschinen/Geräte" && category.parent_id === null);
  assert.ok(equipmentRoot);
  const forestryCategory = equipmentCategories.find((category) =>
    category.name === "Forstpflege" && category.parent_id === equipmentRoot.id);
  assert.ok(forestryCategory);
  const chainsawCategory = equipmentCategories.find((category) =>
    category.name === "Motorsägen" && category.parent_id === forestryCategory.id);
  assert.ok(chainsawCategory);

  const teamEquipmentCategories = await fetch(`${baseUrl}/api/inventory/categories`, {
    headers: { Cookie: teamCookie }
  });
  assert.equal(teamEquipmentCategories.status, 200);
  const forbiddenEquipmentCategory = await postJson("/api/inventory/categories", {
    name: "Teamkategorie",
    parentId: forestryCategory.id
  }, teamCookie);
  assert.equal(forbiddenEquipmentCategory.status, 403);

  const equipmentSubcategoryResponse = await postJson("/api/inventory/categories", {
    name: "Kettensägen",
    parentId: forestryCategory.id
  }, adminCookie);
  assert.equal(equipmentSubcategoryResponse.status, 201);
  const equipmentSubcategory = await equipmentSubcategoryResponse.json();
  const duplicateEquipmentSubcategory = await postJson("/api/inventory/categories", {
    name: "Kettensägen",
    parentId: forestryCategory.id
  }, adminCookie);
  assert.equal(duplicateEquipmentSubcategory.status, 409);

  const anonymousInventory = await fetch(`${baseUrl}/api/inventory/items`);
  assert.equal(anonymousInventory.status, 401);

  const forbiddenInventoryItem = await postJson("/api/inventory/items", {
    name: "Teamgerät",
    category: "Maschinen/Geräte",
    description: "",
    unit: "Stück",
    quantity: 1
  }, teamCookie);
  assert.equal(forbiddenInventoryItem.status, 403);

  const inventoryItemResponse = await postJson("/api/inventory/items", {
    name: "Testwasser",
    category: "Getränke",
    description: "Lager Nord",
    unit: "Kiste",
    quantity: 20
  }, adminCookie);
  assert.equal(inventoryItemResponse.status, 201);
  const inventoryItem = await inventoryItemResponse.json();

  const toolItemResponse = await postJson("/api/inventory/items", {
    name: "Akkuschrauber",
    category: "Werkzeug",
    description: "Werkstatt",
    unit: "Stück",
    quantity: 2,
    articleNumber: "WZ-2026-001",
    manufacturer: "Bosch",
    model: "GSR 18V",
    serialNumber: "SN-123456",
    location: "Werkstatt Regal A",
    purchaseDate: "2026-01-15",
    purchasePriceCents: 15999,
    maintenanceDate: "2027-01-15",
    supplier: "Werkzeughandel",
    notes: "Nur mit Ladegerät ausgeben"
  }, adminCookie);
  assert.equal(toolItemResponse.status, 201);
  const toolItemCreated = await toolItemResponse.json();
  const toolItemId = toolItemCreated.id;

  const equipmentItemResponse = await postJson("/api/inventory/items", {
    name: "Kettensäge",
    category: "Maschinen/Geräte",
    equipmentCategoryId: equipmentSubcategory.id,
    description: "Forstschuppen",
    unit: "Stück",
    quantity: 1,
    accessoryIds: [toolItemId]
  }, adminCookie);
  assert.equal(equipmentItemResponse.status, 201);
  const equipmentItem = await equipmentItemResponse.json();
  const invalidEquipmentCategoryResponse = await postJson("/api/inventory/items", {
    name: "Ungültige Zuordnung",
    category: "Werkzeug",
    equipmentCategoryId: equipmentSubcategory.id,
    description: "Werkstatt",
    unit: "Stück",
    quantity: 1
  }, adminCookie);
  assert.equal(invalidEquipmentCategoryResponse.status, 400);

  const memberInventory = await fetch(`${baseUrl}/api/inventory/items`, {
    headers: { Cookie: teamCookie }
  });
  assert.equal(memberInventory.status, 200);
  const memberInventoryItems = await memberInventory.json();
  assert.equal(memberInventoryItems.items.length, 3);
  const testWaterItem = memberInventoryItems.items.find((item) => item.id === inventoryItem.id);
  const toolItem = memberInventoryItems.items.find((item) => item.name === "Akkuschrauber");
  const forestryItem = memberInventoryItems.items.find((item) => item.id === equipmentItem.id);
  assert.equal(testWaterItem.quantity, 20);
  const defectReportResponse = await postJson("/api/machine-defects", {
    itemId: equipmentItem.id,
    description: "Testmeldung: Schutzabdeckung prüfen."
  }, teamCookie);
  assert.equal(defectReportResponse.status, 201);
  const defectReport = await defectReportResponse.json();
  const defectListResponse = await fetch(`${baseUrl}/api/admin/machine-defects`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal(defectListResponse.status, 200);
  assert.ok((await defectListResponse.json()).reports.some((report) => report.id === defectReport.id));
  const defectReviewResponse = await fetch(
    `${baseUrl}/api/admin/machine-defects/${defectReport.id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({ status: "accepted", reviewerNote: "Zur Prüfung angenommen." })
    }
  );
  assert.equal(defectReviewResponse.status, 200);
  assert.equal(testWaterItem.created_by_email, "admin@example.test");
  assert.equal(toolItem.category, "Werkzeug");
  assert.equal(toolItem.article_number, "WZ-2026-001");
  assert.equal(toolItem.manufacturer, "Bosch");
  assert.equal(toolItem.model, "GSR 18V");
  assert.equal(toolItem.serial_number, "SN-123456");
  assert.equal(toolItem.location, "Werkstatt Regal A");
  assert.equal(toolItem.purchase_date, "2026-01-15");
  assert.equal(toolItem.purchase_price_cents, 15999);
  assert.equal(toolItem.maintenance_date, "2027-01-15");
  assert.equal(forestryItem.equipment_category_id, equipmentSubcategory.id);
  assert.equal(forestryItem.equipment_category_name, "Kettensägen");
  assert.equal(forestryItem.accessories[0].id, toolItemId);

  const selfAccessoryResponse = await fetch(`${baseUrl}/api/inventory/items/${equipmentItem.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: adminCookie },
    body: JSON.stringify({
      name: "Kettensäge",
      category: "Maschinen/Geräte",
      equipmentCategoryId: equipmentSubcategory.id,
      description: "Forstschuppen",
      unit: "Stück",
      accessoryIds: [equipmentItem.id]
    })
  });
  assert.equal(selfAccessoryResponse.status, 400);

  const vehicleCategoriesResponse = await fetch(`${baseUrl}/api/vehicles/categories`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal(vehicleCategoriesResponse.status, 200);
  const vehicleCategories = (await vehicleCategoriesResponse.json()).categories;
  const tractorCategory = vehicleCategories.find((category) => category.name === "Traktoren");
  assert.ok(tractorCategory);
  const subcategoryResponse = await postJson("/api/vehicles/categories", {
    name: "Kompakttraktoren",
    parentId: tractorCategory.id
  }, adminCookie);
  assert.equal(subcategoryResponse.status, 201);
  const vehicleSubcategory = await subcategoryResponse.json();
  const duplicateVehicleSubcategory = await postJson("/api/vehicles/categories", {
    name: "Kompakttraktoren",
    parentId: tractorCategory.id
  }, adminCookie);
  assert.equal(duplicateVehicleSubcategory.status, 409);

  const vehicleResponse = await postJson("/api/vehicles", {
    categoryId: vehicleSubcategory.id,
    name: "Kommunaltraktor",
    vehicleNumber: "FZ-012",
    licensePlate: "SE-EW 12",
    vin: "TESTVIN12345",
    manufacturer: "Beispiel",
    model: "Kompakt 40",
    purpose: "Pflege der Waldwege",
    color: "Grün",
    firstRegistrationYear: 2018,
    fuelType: "Diesel",
    tankCapacityLiters: 42,
    operatingHours: 824.5,
    status: "einsatzbereit",
    nextInspectionDate: "2027-06-30",
    nextServiceDate: "2027-03-01",
    responsiblePerson: "Team Bauhof",
    location: "Maschinenhalle",
    insuranceName: "Testversicherung",
    insuranceNumber: "POL-001",
    notes: "Allrad",
    accessoryIds: [toolItemId]
  }, adminCookie);
  assert.equal(vehicleResponse.status, 201);
  const vehicleId = (await vehicleResponse.json()).id;
  const vehiclesResponse = await fetch(`${baseUrl}/api/vehicles`, {
    headers: { Cookie: teamCookie }
  });
  assert.equal(vehiclesResponse.status, 200);
  const vehicle = (await vehiclesResponse.json()).vehicles.find((entry) => entry.id === vehicleId);
  assert.equal(vehicle.vehicle_number, "FZ-012");
  assert.equal(vehicle.license_plate, "SE-EW 12");
  assert.equal(vehicle.purpose, "Pflege der Waldwege");
  assert.equal(vehicle.tank_capacity_liters, 42);
  assert.equal(vehicle.color, "Grün");
  assert.equal(vehicle.first_registration_year, 2018);
  assert.equal(vehicle.operating_hours, 824.5);
  assert.equal(vehicle.mileage_km, 0);
  assert.equal(vehicle.next_inspection_date, "2027-06-30");
  assert.equal(vehicle.category_name, "Kompakttraktoren");
  assert.equal(vehicle.parent_category_name, "Traktoren");
  assert.equal(vehicle.accessories[0].id, toolItemId);

  const vehiclePhoto = await postJson(`/api/vehicles/${vehicleId}/photo`, {
    dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
  }, adminCookie);
  assert.equal(vehiclePhoto.status, 200);
  const vehiclePhotoRead = await fetch(`${baseUrl}/api/vehicles/${vehicleId}/photo`, {
    headers: { Cookie: teamCookie }
  });
  assert.equal(vehiclePhotoRead.status, 200);
  assert.equal(vehiclePhotoRead.headers.get("content-type"), "image/png");

  const serviceBookPdf = Buffer.from("%PDF-1.4\n%test service book\n").toString("base64");
  const vehiclePdfResponse = await postJson(`/api/vehicles/${vehicleId}/documents`, {
    documentType: "Serviceheft",
    title: "Digitales Serviceheft",
    documentDate: "2026-04-15",
    occasion: "Jahresinspektion",
    fileName: "serviceheft.pdf",
    dataUrl: `data:application/pdf;base64,${serviceBookPdf}`
  }, adminCookie);
  assert.equal(vehiclePdfResponse.status, 201);
  const vehicleDocumentsResponse = await fetch(`${baseUrl}/api/vehicles/${vehicleId}/documents`, {
    headers: { Cookie: teamCookie }
  });
  assert.equal(vehicleDocumentsResponse.status, 200);
  const vehicleDocument = (await vehicleDocumentsResponse.json()).documents[0];
  assert.equal(vehicleDocument.document_date, "2026-04-15");
  assert.equal(vehicleDocument.occasion, "Jahresinspektion");
  const serviceBookRead = await fetch(`${baseUrl}${vehicleDocument.document_url}`, {
    headers: { Cookie: teamCookie }
  });
  assert.equal(serviceBookRead.status, 200);
  assert.equal(serviceBookRead.headers.get("content-type"), "application/pdf");

  const serviceRecord = await postJson(`/api/vehicles/${vehicleId}/service-records`, {
    serviceDate: "2026-04-15",
    serviceType: "Inspektion",
    operatingHours: 830,
    description: "Öl und Filter gewechselt",
    provider: "Werkstatt Test",
    costCents: 25000
  }, adminCookie);
  assert.equal(serviceRecord.status, 201);
  const updatedVehicle = (await (await fetch(`${baseUrl}/api/vehicles`, {
    headers: { Cookie: adminCookie }
  })).json()).vehicles.find((entry) => entry.id === vehicleId);
  assert.equal(updatedVehicle.operating_hours, 830);
  const lowerHoursServiceRecord = await postJson(`/api/vehicles/${vehicleId}/service-records`, {
    serviceDate: "2026-04-16",
    serviceType: "Fehlerhafter Zählerstand",
    operatingHours: 800
  }, adminCookie);
  assert.equal(lowerHoursServiceRecord.status, 400);

  const vehicleStatusUpdate = await postJson(`/api/vehicles/${vehicleId}/status-updates`, {
    recordedAt: "2026-04-20",
    occasion: "Kontrolle nach Waldwegeinsatz",
    status: "einsatzbereit",
    mileageKm: 18350,
    operatingHours: 835,
    description: "Keine Undichtigkeiten, Bereifung in Ordnung",
    parts: "Motorölstand geprüft",
    responsiblePerson: "Team Bauhof",
    photos: [{
      fileName: "zustand.png",
      dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
    }]
  }, adminCookie);
  assert.equal(vehicleStatusUpdate.status, 201);
  const vehicleStatusUpdates = await fetch(`${baseUrl}/api/vehicles/${vehicleId}/status-updates`, {
    headers: { Cookie: teamCookie }
  });
  assert.equal(vehicleStatusUpdates.status, 200);
  const statusUpdateList = (await vehicleStatusUpdates.json()).updates;
  assert.equal(statusUpdateList.length, 1);
  assert.equal(statusUpdateList[0].mileage_km, 18350);
  assert.equal(statusUpdateList[0].operating_hours, 835);
  assert.equal(statusUpdateList[0].photos.length, 1);

  const unauthorizedMachinePhotos = await fetch(
    `${baseUrl}/api/inventory/items/${toolItemId}/photos`
  );
  assert.equal(unauthorizedMachinePhotos.status, 401);
  const firstMachinePhoto = await postJson(
    `/api/inventory/items/${toolItemId}/photos`,
    {
      capturedAt: "2026-03-10",
      occasion: "Jährliche Sicherheitsprüfung",
      note: "Gehäuse und Schutzhaube geprüft",
      fileName: "pruefung-maerz.png",
      dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
    },
    adminCookie
  );
  assert.equal(firstMachinePhoto.status, 201);
  const secondMachinePhoto = await postJson(
    `/api/inventory/items/${toolItemId}/photos`,
    {
      capturedAt: "2026-10-22",
      occasion: "Reparatur nach Defekt",
      note: "",
      fileName: "reparatur-oktober.png",
      dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
    },
    adminCookie
  );
  assert.equal(secondMachinePhoto.status, 201);
  const machinePhotosList = await fetch(
    `${baseUrl}/api/inventory/items/${toolItemId}/photos`,
    { headers: { Cookie: teamCookie } }
  );
  assert.equal(machinePhotosList.status, 200);
  const machinePhotos = (await machinePhotosList.json()).photos;
  assert.equal(machinePhotos.length, 2);
  assert.equal(machinePhotos[0].captured_at, "2026-10-22");
  assert.equal(machinePhotos[0].occasion, "Reparatur nach Defekt");
  assert.equal(machinePhotos[1].captured_at, "2026-03-10");
  assert.equal(machinePhotos[1].occasion, "Jährliche Sicherheitsprüfung");
  const machinePhotoImage = await fetch(`${baseUrl}${machinePhotos[0].photo_url}`, {
    headers: { Cookie: teamCookie }
  });
  assert.equal(machinePhotoImage.status, 200);
  assert.equal(machinePhotoImage.headers.get("content-type"), "image/png");

  const inventoryQr = await fetch(`${baseUrl}/api/inventory/items/${toolItemId}/qr`, {
    headers: { Cookie: teamCookie }
  });
  assert.equal(inventoryQr.status, 200);
  assert.equal(inventoryQr.headers.get("content-type"), "image/png");

  const loanResponse = await postJson(`/api/inventory/items/${toolItemId}/loans`, {
    borrower: "Testteam",
    borrowedAt: "2026-12-01",
    dueAt: "2026-12-02",
    note: "Testausleihe"
  }, adminCookie);
  assert.equal(loanResponse.status, 201);
  const loanList = await fetch(`${baseUrl}/api/inventory/items/${toolItemId}/loans`, {
    headers: { Cookie: teamCookie }
  });
  const loan = (await loanList.json()).loans[0];
  assert.equal(loan.borrower, "Testteam");
  const loanReturn = await fetch(`${baseUrl}/api/inventory/items/${toolItemId}/loans/${loan.id}/return`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: adminCookie },
    body: JSON.stringify({ returnedAt: "2026-12-02" })
  });
  assert.equal(loanReturn.status, 200);

  const forbiddenInventoryPhoto = await postJson(
    `/api/inventory/items/${inventoryItem.id}/photo`,
    { dataUrl: "data:image/png;base64,bm90LWEtcG5n" },
    teamCookie
  );
  assert.equal(forbiddenInventoryPhoto.status, 403);

  const invalidInventoryPhoto = await postJson(
    `/api/inventory/items/${inventoryItem.id}/photo`,
    { dataUrl: "data:image/png;base64,bm90LWEtcG5n" },
    adminCookie
  );
  assert.equal(invalidInventoryPhoto.status, 400);

  const inventoryPhoto = await postJson(
    `/api/inventory/items/${inventoryItem.id}/photo`,
    {
      dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
    },
    adminCookie
  );
  assert.equal(inventoryPhoto.status, 200);
  const unauthorizedInventoryPhotoRead = await fetch(
    `${baseUrl}/api/inventory/items/${inventoryItem.id}/photo`
  );
  assert.equal(unauthorizedInventoryPhotoRead.status, 401);
  const authorizedInventoryPhotoRead = await fetch(
    `${baseUrl}/api/inventory/items/${inventoryItem.id}/photo`,
    { headers: { Cookie: teamCookie } }
  );
  assert.equal(authorizedInventoryPhotoRead.status, 200);
  assert.equal(authorizedInventoryPhotoRead.headers.get("content-type"), "image/png");

  const pendingOutResponse = await postJson("/api/inventory/changes", {
    itemId: inventoryItem.id,
    changeType: "out",
    quantity: 3.5,
    reason: "Gruppenveranstaltung",
    note: "Kiste für Gruppe A"
  }, teamCookie);
  assert.equal(pendingOutResponse.status, 201);
  const pendingOut = await pendingOutResponse.json();
  const inventoryBeforeApproval = await fetch(`${baseUrl}/api/inventory/items`, {
    headers: { Cookie: teamCookie }
  });
  assert.equal((await inventoryBeforeApproval.json()).items[0].quantity, 20);

  const forbiddenInventoryReview = await fetch(
    `${baseUrl}/api/inventory/changes/${pendingOut.id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: teamCookie },
      body: JSON.stringify({ status: "approved", reviewerNote: "" })
    }
  );
  assert.equal(forbiddenInventoryReview.status, 403);

  const approvedOut = await fetch(
    `${baseUrl}/api/inventory/changes/${pendingOut.id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({ status: "approved", reviewerNote: "Menge geprüft" })
    }
  );
  assert.equal(approvedOut.status, 200);
  const afterOutApproval = await fetch(`${baseUrl}/api/inventory/items`, {
    headers: { Cookie: teamCookie }
  });
  assert.equal((await afterOutApproval.json()).items[0].quantity, 16.5);

  const countRequestResponse = await postJson("/api/inventory/changes", {
    itemId: inventoryItem.id,
    changeType: "count",
    quantity: 12,
    reason: "Monatliche Inventur",
    note: ""
  }, adminCookie);
  assert.equal(countRequestResponse.status, 201);
  const countRequest = await countRequestResponse.json();
  const approvedCount = await fetch(
    `${baseUrl}/api/inventory/changes/${countRequest.id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({ status: "approved", reviewerNote: "Gezählt" })
    }
  );
  assert.equal(approvedCount.status, 200);

  const pendingRejectedResponse = await postJson("/api/inventory/changes", {
    itemId: inventoryItem.id,
    changeType: "in",
    quantity: 2,
    reason: "Falsch erfasster Zugang",
    note: ""
  }, teamCookie);
  assert.equal(pendingRejectedResponse.status, 201);
  const pendingRejected = await pendingRejectedResponse.json();
  const rejectedInventoryChange = await fetch(
    `${baseUrl}/api/inventory/changes/${pendingRejected.id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({ status: "rejected", reviewerNote: "Beleg fehlt" })
    }
  );
  assert.equal(rejectedInventoryChange.status, 200);

  const excessiveOutResponse = await postJson("/api/inventory/changes", {
    itemId: inventoryItem.id,
    changeType: "out",
    quantity: 99,
    reason: "Überentnahme testen",
    note: ""
  }, teamCookie);
  const excessiveOut = await excessiveOutResponse.json();
  assert.equal(excessiveOutResponse.status, 201);
  const excessiveOutReview = await fetch(
    `${baseUrl}/api/inventory/changes/${excessiveOut.id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({ status: "approved", reviewerNote: "" })
    }
  );
  assert.equal(excessiveOutReview.status, 409);

  const finalInventoryResponse = await fetch(`${baseUrl}/api/inventory/items`, {
    headers: { Cookie: teamCookie }
  });
  const finalInventoryItems = (await finalInventoryResponse.json()).items;
  assert.equal(finalInventoryItems[0].quantity, 12);
  assert.ok(finalInventoryItems[0].photo_url);

  const memberInventoryChanges = await fetch(`${baseUrl}/api/inventory/changes`, {
    headers: { Cookie: teamCookie }
  });
  const memberChanges = (await memberInventoryChanges.json()).changes;
  assert.equal(memberChanges.length, 3);
  assert.equal(memberChanges.find((change) => change.id === pendingOut.id).quantity_before, 20);
  assert.equal(memberChanges.find((change) => change.id === pendingOut.id).quantity_after, 16.5);
  assert.equal(memberChanges.find((change) => change.id === pendingOut.id).reviewer_email, "admin@example.test");
  assert.equal(memberChanges.find((change) => change.id === pendingRejected.id).status, "rejected");
  assert.equal(memberChanges.find((change) => change.id === excessiveOut.id).status, "pending");

  const adminInventoryChanges = await fetch(`${baseUrl}/api/inventory/changes`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal((await adminInventoryChanges.json()).changes.length, 4);

  const orderCatalog = await fetch(`${baseUrl}/api/order-catalog`, {
    headers: { Cookie: teamCookie }
  });
  assert.equal(orderCatalog.status, 200);
  const availableOrderItems = await orderCatalog.json();
  const orderedMenuItem = availableOrderItems.items.find((item) => item.id === menuItem.id);
  assert.equal(orderedMenuItem.category, "Getränke");
  assert.equal(orderedMenuItem.subcategory, "Säfte/Schorlen");
  assert.equal(orderedMenuItem.supplier_price_cents, 910);

  const invalidQuantityRequest = await postJson("/api/purchase-requests", {
    menuItemId: menuItem.id,
    quantity: 0,
    note: ""
  }, teamCookie);
  assert.equal(invalidQuantityRequest.status, 400);

  const purchaseRequestResponse = await postJson("/api/purchase-requests", {
    menuItemId: menuItem.id,
    quantity: 4,
    note: "Für die nächste Gruppenveranstaltung"
  }, teamCookie);
  assert.equal(purchaseRequestResponse.status, 201);
  const purchaseRequest = await purchaseRequestResponse.json();
  assert.match(purchaseRequest.message, /keine Lieferantenbestellung ausgelöst/);

  const ownerRequestResponse = await postJson("/api/purchase-requests", {
    menuItemId: menuItem.id,
    quantity: 1,
    note: ""
  }, adminCookie);
  assert.equal(ownerRequestResponse.status, 201);

  const staffPurchaseRequests = await fetch(`${baseUrl}/api/purchase-requests`, {
    headers: { Cookie: teamCookie }
  });
  const staffRequestList = await staffPurchaseRequests.json();
  assert.equal(staffRequestList.requests.length, 1);
  assert.equal(staffRequestList.requests[0].requester_email, "team@example.test");
  assert.equal(staffRequestList.requests[0].estimated_total_cents, 3640);
  assert.equal(staffRequestList.requests[0].category, "Getränke");
  assert.equal(staffRequestList.requests[0].subcategory, "Säfte/Schorlen");
  const adminPurchaseRequests = await fetch(`${baseUrl}/api/purchase-requests`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal((await adminPurchaseRequests.json()).requests.length, 2);

  const forbiddenApproval = await fetch(
    `${baseUrl}/api/purchase-requests/${purchaseRequest.id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: teamCookie },
      body: JSON.stringify({ status: "approved", reviewerNote: "" })
    }
  );
  assert.equal(forbiddenApproval.status, 403);

  const approvedPurchase = await fetch(
    `${baseUrl}/api/purchase-requests/${purchaseRequest.id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({ status: "approved", reviewerNote: "Menge geprüft" })
    }
  );
  assert.equal(approvedPurchase.status, 200);
  assert.match((await approvedPurchase.json()).message, /keine externe Bestellung/);

  const orderedPurchase = await fetch(
    `${baseUrl}/api/purchase-requests/${purchaseRequest.id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({ status: "ordered", reviewerNote: "Extern beim Lieferanten bestellt" })
    }
  );
  assert.equal(orderedPurchase.status, 200);

  const today = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date()).reduce((date, part) => {
    if (part.type === "year") date.year = part.value;
    if (part.type === "month") date.month = part.value;
    if (part.type === "day") date.day = part.value;
    return date;
  }, {});
  const requestedDate = `${today.year}-${today.month}-${today.day}`;
  const facilityAvailabilityResponse = await fetch(
    `${baseUrl}/api/facilities?date=${requestedDate}`
  );
  assert.equal(facilityAvailabilityResponse.status, 200);
  const facilityAvailability = await facilityAvailabilityResponse.json();
  assert.equal(facilityAvailability.availabilityDate, requestedDate);
  assert.equal(facilityAvailability.facilities.some((facility) => facility.name === "Grilltonne"), false);
  const ringwallFacility = facilityAvailability.facilities
    .find((facility) => facility.name === "Ringwall-Pavillon");
  assert.ok(ringwallFacility);
  assert.equal(ringwallFacility.available, 1);
  assert.equal(ringwallFacility.priceCents, 6000);
  assert.equal(ringwallFacility.pricePeriod, "pro Tag");
  assert.match(ringwallFacility.publicDetails, /Tischen und Bänken/);
  assert.equal(ringwallFacility.groupName, "Ringwall-Pavillon");
  assert.deepEqual(ringwallFacility.amenities, ["Überdachter Sitzbereich", "Tische", "Bänke"]);
  assert.equal(ringwallFacility.publicRules, "");
  assert.equal(Object.hasOwn(ringwallFacility, "notes"), false);
  const kotaFacilityPublic = facilityAvailability.facilities
    .find((facility) => facility.name === "Finnische Grill-Kota");
  assert.equal(kotaFacilityPublic.priceCents, null);
  const missingFacilityBooking = await postJson("/api/bookings", {
    offer: "Grillplatz",
    requestedDate,
    guests: 8,
    name: "Test Familie",
    email: "gast@example.test",
    foodMode: "bring",
    foodItems: [],
    menuItems: [],
    accessibilityItems: []
  });
  assert.equal(missingFacilityBooking.status, 400);
  const overCapacityBooking = await postJson("/api/bookings", {
    offer: "Grillplatz",
    requestedDate,
    facilityId: ringwallFacility.id,
    guests: 51,
    name: "Große Testgruppe",
    email: "gruppe@example.test",
    foodMode: "bring",
    foodItems: [],
    menuItems: [],
    accessibilityItems: []
  });
  assert.equal(overCapacityBooking.status, 400);

  const pastBooking = await postJson("/api/bookings", {
    offer: "Grillplatz",
    requestedDate: "2000-01-01",
    guests: 8,
    name: "Test Familie",
    email: "gast@example.test",
    foodMode: "bring",
    foodItems: [],
    accessibilityItems: []
  });
  assert.equal(pastBooking.status, 400);

  const bookingResponse = await postJson("/api/bookings", {
    offer: "Grillplatz",
    requestedDate,
    facilityId: ringwallFacility.id,
    guests: 8,
    name: "Test Familie",
    email: "gast@example.test",
    phone: "",
    foodMode: "request",
    foodItems: [],
    menuItems: [{ id: menuItem.id, variantId: crateVariant.id, quantity: 3 }],
    foodNotes: "Testangabe",
    accessibilityItems: [],
    accessibilityNotes: ""
  });
  assert.equal(bookingResponse.status, 201);
  const booking = await bookingResponse.json();
  assert.equal(booking.status, "pending");
  const pendingHandover = await fetch(`${baseUrl}/api/bookings/${booking.id}/handover`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: adminCookie },
    body: JSON.stringify({
      keysGiven: true,
      keyRecipientName: "Test Familie",
      recipientIdChecked: false,
      keysReturned: false,
      notes: ""
    })
  });
  assert.equal(pendingHandover.status, 409);

  const occupiedFacilityAvailability = await fetch(
    `${baseUrl}/api/facilities?date=${requestedDate}`
  );
  const occupiedFacilities = (await occupiedFacilityAvailability.json()).facilities;
  assert.equal(occupiedFacilities.find((facility) => facility.id === ringwallFacility.id).available, 0);
  const duplicateFacilityBooking = await postJson("/api/bookings", {
    offer: "Grillplatz",
    requestedDate,
    facilityId: ringwallFacility.id,
    guests: 8,
    name: "Weitere Testfamilie",
    email: "weitere@example.test",
    foodMode: "bring",
    foodItems: [],
    menuItems: [],
    accessibilityItems: []
  });
  assert.equal(duplicateFacilityBooking.status, 409);
  const duplicateBlock = await postJson("/api/admin/facility-blocks", {
    facilityId: ringwallFacility.id,
    date: requestedDate,
    reason: "Doppelte Prüfung"
  }, adminCookie);
  assert.equal(duplicateBlock.status, 409);

  const adminFacilitiesResponse = await fetch(`${baseUrl}/api/admin/facilities`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal(adminFacilitiesResponse.status, 200);
  const managedFacilities = await adminFacilitiesResponse.json();
  const customFacilityResponse = await postJson("/api/admin/facilities", {
    name: "Testplatz",
    groupName: "Testgruppe",
    capacity: 12,
    publicDetails: "Überdachter Sitzbereich.",
    amenities: "Tische\nBänke",
    publicRules: "Nur nach Teamfreigabe.",
    priceCents: 2500,
    pricePeriod: "pro Tag",
    notes: "Interner Vermerk",
    active: true
  }, adminCookie);
  assert.equal(customFacilityResponse.status, 201);
  const customFacility = await customFacilityResponse.json();
  const updateCustomFacilityResponse = await fetch(
    `${baseUrl}/api/admin/facilities/${customFacility.id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({
        name: "Testplatz",
        groupName: "Testgruppe",
        capacity: 12,
        publicDetails: "Überdachter Sitzbereich mit Bänken.",
        amenities: "Tische\nBänke\nÜberdacht",
        publicRules: "Bitte die Hütte sauber hinterlassen.",
        priceCents: 3000,
        pricePeriod: "",
        notes: "Interner Vermerk",
        active: true
      })
    }
  );
  assert.equal(updateCustomFacilityResponse.status, 200);
  const customFacilityPublicResponse = await fetch(
    `${baseUrl}/api/facilities?date=${requestedDate}`
  );
  const customFacilityPublic = (await customFacilityPublicResponse.json()).facilities
    .find((facility) => facility.id === customFacility.id);
  assert.equal(customFacilityPublic.priceCents, 3000);
  assert.equal(customFacilityPublic.pricePeriod, "");
  assert.equal(customFacilityPublic.publicDetails, "Überdachter Sitzbereich mit Bänken.");
  assert.equal(customFacilityPublic.groupName, "Testgruppe");
  assert.deepEqual(customFacilityPublic.amenities, ["Tische", "Bänke", "Überdacht"]);
  assert.equal(customFacilityPublic.publicRules, "Bitte die Hütte sauber hinterlassen.");
  assert.equal(Object.hasOwn(customFacilityPublic, "notes"), false);
  const secondUnitResponse = await postJson("/api/admin/facilities", {
    name: "Testplatz 2",
    groupName: "Testgruppe",
    capacity: 12,
    publicDetails: "",
    amenities: "",
    publicRules: "",
    notes: "",
    active: true
  }, adminCookie);
  assert.equal(secondUnitResponse.status, 201);
  const secondUnit = await secondUnitResponse.json();
  assert.notEqual(secondUnit.id, customFacility.id);
  const checkResponse = await postJson("/api/admin/facility-checks", {
    facilityId: customFacility.id,
    checkedDate: requestedDate,
    phase: "before",
    cleaned: true,
    equipmentPresent: true,
    damageFound: false,
    notes: ""
  }, adminCookie);
  assert.equal(checkResponse.status, 200);
  const updatedCheckResponse = await postJson("/api/admin/facility-checks", {
    facilityId: customFacility.id,
    checkedDate: requestedDate,
    phase: "before",
    cleaned: false,
    equipmentPresent: true,
    damageFound: true,
    notes: "Kleiner Schaden am Tisch"
  }, adminCookie);
  assert.equal(updatedCheckResponse.status, 200);
  const calendarResponse = await fetch(
    `${baseUrl}/api/admin/facility-calendar?month=${requestedDate.slice(0, 7)}&facilityId=${customFacility.id}`,
    { headers: { Cookie: adminCookie } }
  );
  assert.equal(calendarResponse.status, 200);
  const calendar = await calendarResponse.json();
  assert.equal(calendar.checks.length, 1);
  assert.equal(calendar.checks[0].phase, "before");
  assert.equal(calendar.checks[0].damage_found, 1);
  assert.equal(calendar.checks[0].notes, "Kleiner Schaden am Tisch");
  const unauthorizedCalendar = await fetch(
    `${baseUrl}/api/admin/facility-calendar?month=${requestedDate.slice(0, 7)}`
  );
  assert.equal(unauthorizedCalendar.status, 401);
  const kotaFacility = managedFacilities.facilities.find((facility) =>
    facility.name === "Finnische Grill-Kota");
  const blockResponse = await postJson("/api/admin/facility-blocks", {
    facilityId: kotaFacility.id,
    date: requestedDate,
    reason: "Telefonische Reservierung"
  }, adminCookie);
  assert.equal(blockResponse.status, 201);
  const blockedAvailability = await fetch(`${baseUrl}/api/facilities?date=${requestedDate}`);
  assert.equal(
    (await blockedAvailability.json()).facilities
      .find((facility) => facility.id === kotaFacility.id).available,
    0
  );
  const blockList = await fetch(`${baseUrl}/api/admin/facilities`, {
    headers: { Cookie: adminCookie }
  });
  const createdBlock = (await blockList.json()).blocks
    .find((block) => block.facility_id === kotaFacility.id && block.blocked_date === requestedDate);
  const unblockResponse = await fetch(`${baseUrl}/api/admin/facility-blocks/${createdBlock.id}`, {
    method: "DELETE",
    headers: { Cookie: adminCookie }
  });
  assert.equal(unblockResponse.status, 200);

  const listed = await fetch(`${baseUrl}/api/bookings`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal(listed.status, 200);
  const list = await listed.json();
  assert.equal(list.bookings.length, 1);
  assert.equal(list.bookings[0].name, "Test Familie");
  assert.equal(list.bookings[0].facility_name, "Ringwall-Pavillon");
  assert.deepEqual(list.bookings[0].food_items, []);
  assert.deepEqual(list.bookings[0].menu_items, [{
    id: menuItem.id,
    variant_id: crateVariant.id,
    category: "Getränke",
    subcategory: "Säfte/Schorlen",
    name: "Apfelschorle",
    size: "0,33 l",
    variant_label: "Kiste",
    package_units: 12,
    unit_price_cents: 2400,
    discount_percent: 10,
    subtotal_cents: 6480,
    deposit_per_unit_cents: 300,
    deposit_total_cents: 900,
    quantity: 3,
    total_cents: 7380
  }]);

  const updatedMenuItem = await fetch(`${baseUrl}/api/menu/${menuItem.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: adminCookie },
    body: JSON.stringify({
      category: "Getränke",
      subcategoryId: juiceSubcategory.id,
      name: "Apfelschorle",
      size: "0,33 l",
      variants: publicItems.items[0].variants.map((variant) => ({
        id: variant.id,
        label: variant.label,
        packageUnits: variant.package_units,
        priceCents: variant.price_cents + 25,
        depositCents: variant.deposit_cents,
        discountMinQuantity: variant.discount_min_quantity,
        discountPercent: variant.discount_percent
      })),
      active: false
    })
  });
  assert.equal(updatedMenuItem.status, 200);
  const publicMenuAfterUpdate = await fetch(`${baseUrl}/api/menu`);
  assert.deepEqual((await publicMenuAfterUpdate.json()).items, []);
  const purchaseHistory = await fetch(`${baseUrl}/api/purchase-requests`, {
    headers: { Cookie: adminCookie }
  });
  const retainedPurchase = (await purchaseHistory.json()).requests
    .find((item) => item.id === purchaseRequest.id);
  assert.equal(retainedPurchase.status, "ordered");
  assert.equal(retainedPurchase.supplier_price_cents, 910);
  assert.equal(retainedPurchase.estimated_total_cents, 3640);
  assert.equal(retainedPurchase.supplier_url, "https://www.hofladen-weissenbach.de/p/test-produkt");

  const unavailableMenuItem = await postJson("/api/bookings", {
    offer: "Grillplatz",
    requestedDate,
    guests: 8,
    name: "Test Familie",
    email: "gast@example.test",
    foodMode: "request",
    foodItems: [],
    menuItems: [{ id: unapprovedMenuItem.id, quantity: 1 }],
    accessibilityItems: []
  });
  assert.equal(unavailableMenuItem.status, 400);

  const updated = await fetch(`${baseUrl}/api/bookings/${booking.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: adminCookie },
    body: JSON.stringify({ status: "confirmed", staffNote: "Testnotiz" })
  });
  assert.equal(updated.status, 200);

  const returnedWithoutHandover = await fetch(`${baseUrl}/api/bookings/${booking.id}/handover`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: adminCookie },
    body: JSON.stringify({
      keysGiven: false,
      keyRecipientName: "",
      recipientIdChecked: false,
      keysReturned: true,
      notes: ""
    })
  });
  assert.equal(returnedWithoutHandover.status, 400);
  const missingRecipient = await fetch(`${baseUrl}/api/bookings/${booking.id}/handover`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: teamCookie },
    body: JSON.stringify({
      keysGiven: true,
      keyRecipientName: "",
      recipientIdChecked: false,
      keysReturned: false,
      notes: ""
    })
  });
  assert.equal(missingRecipient.status, 400);
  const handoverResponse = await fetch(`${baseUrl}/api/bookings/${booking.id}/handover`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: teamCookie },
    body: JSON.stringify({
      keysGiven: true,
      keyRecipientName: "Erwachsene Testperson",
      recipientIdChecked: true,
      keysReturned: false,
      notes: "Schlüssel am Empfang"
    })
  });
  assert.equal(handoverResponse.status, 200);
  const returnedKeysResponse = await fetch(`${baseUrl}/api/bookings/${booking.id}/handover`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: teamCookie },
    body: JSON.stringify({
      keysGiven: true,
      keyRecipientName: "Erwachsene Testperson",
      recipientIdChecked: true,
      keysReturned: true,
      notes: "Zurück am Empfang"
    })
  });
  assert.equal(returnedKeysResponse.status, 200);
  const bookingWithHandover = await fetch(`${baseUrl}/api/bookings`, {
    headers: { Cookie: adminCookie }
  });
  const savedHandoverBooking = (await bookingWithHandover.json()).bookings
    .find((item) => item.id === booking.id);
  assert.ok(savedHandoverBooking.keys_given_at);
  assert.ok(savedHandoverBooking.keys_returned_at);
  assert.equal(savedHandoverBooking.key_recipient_name, "Erwachsene Testperson");
  assert.equal(savedHandoverBooking.recipient_id_checked, true);
  assert.equal(savedHandoverBooking.handover_notes, "Zurück am Empfang");

  const maintenanceResponse = await postJson("/api/facility-maintenance", {
    facilityId: ringwallFacility.id,
    description: "Lockere Sitzbank dokumentiert",
    severity: "high",
    photos: [{
      fileName: "bank.png",
      dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/r7sAAAAASUVORK5CYII="
    }]
  }, teamCookie);
  assert.equal(maintenanceResponse.status, 201);
  const maintenanceReport = await maintenanceResponse.json();
  const maintenanceListResponse = await fetch(`${baseUrl}/api/facility-maintenance`, {
    headers: { Cookie: teamCookie }
  });
  assert.equal(maintenanceListResponse.status, 200);
  const maintenanceList = await maintenanceListResponse.json();
  const savedMaintenanceReport = maintenanceList.reports
    .find((report) => report.id === maintenanceReport.id);
  assert.ok(savedMaintenanceReport);
  assert.equal(savedMaintenanceReport.photo_count, 1);
  const maintenancePhoto = await fetch(
    `${baseUrl}/api/facility-maintenance/${maintenanceReport.id}/photos/${savedMaintenanceReport.photos[0].id}`,
    { headers: { Cookie: teamCookie } }
  );
  assert.equal(maintenancePhoto.status, 200);
  assert.equal(maintenancePhoto.headers.get("content-type"), "image/png");
  const staffReviewResponse = await fetch(
    `${baseUrl}/api/admin/facility-maintenance/${maintenanceReport.id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: teamCookie },
      body: JSON.stringify({ status: "resolved", adminNote: "" })
    }
  );
  assert.equal(staffReviewResponse.status, 403);
  const reviewedMaintenance = await fetch(
    `${baseUrl}/api/admin/facility-maintenance/${maintenanceReport.id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({
        status: "in_progress",
        adminNote: "Ersatzbank organisieren",
        createTask: true
      })
    }
  );
  assert.equal(reviewedMaintenance.status, 200);
  const reviewedResult = await reviewedMaintenance.json();
  assert.ok(reviewedResult.taskId);
  const adminMaintenanceList = await fetch(`${baseUrl}/api/facility-maintenance`, {
    headers: { Cookie: adminCookie }
  });
  const adminReport = (await adminMaintenanceList.json()).reports
    .find((report) => report.id === maintenanceReport.id);
  assert.equal(adminReport.status, "in_progress");
  assert.equal(adminReport.task_id, reviewedResult.taskId);
  const unauthorizedFacilityQr = await fetch(
    `${baseUrl}/api/admin/facilities/${ringwallFacility.id}/qr`
  );
  assert.equal(unauthorizedFacilityQr.status, 401);
  const unconfiguredFacilityQr = await fetch(
    `${baseUrl}/api/admin/facilities/${ringwallFacility.id}/qr`,
    { headers: { Cookie: adminCookie } }
  );
  assert.equal(unconfiguredFacilityQr.status, 503);
  const qrApp = createApplication({
    databasePath: path.join(temporaryDirectory, "qr-test.sqlite"),
    setupToken: "qr-test-setup-token",
    publicBaseUrl: "https://booking.example.test"
  });
  await new Promise((resolve) => qrApp.server.listen(0, "127.0.0.1", resolve));
  try {
    const qrBaseUrl = `http://127.0.0.1:${qrApp.server.address().port}`;
    const qrSetup = await fetch(`${qrBaseUrl}/api/setup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        setupToken: "qr-test-setup-token",
        email: "qr-admin@example.test",
        password: "qr-test-password-long-enough"
      })
    });
    assert.equal(qrSetup.status, 201);
    const qrLogin = await fetch(`${qrBaseUrl}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "qr-admin@example.test",
        password: "qr-test-password-long-enough"
      })
    });
    assert.equal(qrLogin.status, 200);
    const qrCookie = qrLogin.headers.get("set-cookie").split(";")[0];
    const configuredQr = await fetch(`${qrBaseUrl}/api/admin/facilities/1/qr`, {
      headers: { Cookie: qrCookie }
    });
    assert.equal(configuredQr.status, 200);
    assert.equal(configuredQr.headers.get("content-type"), "image/png");
  } finally {
    await qrApp.close();
  }
  const exportFrom = new Date(Math.min(
    Date.parse(`${requestedDate}T00:00:00Z`),
    Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`)
  )).toISOString().slice(0, 10);
  const exportThrough = new Date(Math.max(
    Date.parse(`${requestedDate}T00:00:00Z`),
    Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`)
  )).toISOString().slice(0, 10);
  const facilityExport = await fetch(
    `${baseUrl}/api/admin/export/facilities?from=${exportFrom}&through=${exportThrough}`,
    { headers: { Cookie: adminCookie } }
  );
  assert.equal(facilityExport.status, 200);
  const facilityExportCsv = await facilityExport.text();
  assert.match(facilityExportCsv, /Zustandsprüfung/);
  assert.match(facilityExportCsv, /Mängelmeldung/);
  assert.match(facilityExportCsv, /Schlüssel übergeben/);
  assert.match(facilityExportCsv, /Empfänger\/in/);
  assert.match(facilityExportCsv, /Ausweis vorgezeigt/);
  assert.match(facilityExportCsv, /Erwachsene Testperson/);

  const forbiddenUsers = await fetch(`${baseUrl}/api/users`, {
    headers: { Cookie: teamCookie }
  });
  assert.equal(forbiddenUsers.status, 403);

  const forbiddenMenuManagement = await fetch(`${baseUrl}/api/menu/manage`, {
    headers: { Cookie: teamCookie }
  });
  assert.equal(forbiddenMenuManagement.status, 403);

  const forbiddenMenuCreate = await postJson("/api/menu", {
    category: "Getränke",
    subcategoryId: juiceSubcategory.id,
    name: "Nicht erlaubt",
    size: "0,5 l",
    variants: [{
      label: "Einzeln",
      packageUnits: 1,
      priceCents: 300,
      depositCents: 25,
      discountMinQuantity: 0,
      discountPercent: 0
    }],
    active: true
  }, teamCookie);
  assert.equal(forbiddenMenuCreate.status, 403);

  const taskResponse = await postJson("/api/tasks", {
    title: "Testaufgabe für die Verwaltung",
    dueAt: "2030-01-15"
  }, teamCookie);
  assert.equal(taskResponse.status, 201);
  const task = await taskResponse.json();
  const tasksResponse = await fetch(`${baseUrl}/api/tasks`, {
    headers: { Cookie: teamCookie }
  });
  assert.equal((await tasksResponse.json()).tasks.some((entry) => entry.id === task.id), true);

  const overviewResponse = await fetch(`${baseUrl}/api/admin/overview`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal(overviewResponse.status, 200);
  assert.equal(typeof (await overviewResponse.json()).pendingBookings, "number");

  const backupResponse = await postJson("/api/admin/backups", {}, adminCookie);
  assert.equal(backupResponse.status, 201);
  const backup = await backupResponse.json();
  assert.ok(fs.existsSync(path.join(temporaryDirectory, "test-backups", backup.backup.fileName)));

  const exportResponse = await fetch(`${baseUrl}/api/admin/export/bookings`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal(exportResponse.status, 200);
  assert.match(exportResponse.headers.get("content-type"), /text\/csv/);
  assert.match(await exportResponse.text(), /requested_date/);

  const auditResponse = await fetch(`${baseUrl}/api/admin/audit`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal(auditResponse.status, 200);
  assert.ok((await auditResponse.json()).entries.length > 0);

  const limitedPermissions = await fetch(`${baseUrl}/api/users/2/permissions`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: adminCookie },
    body: JSON.stringify({ permissions: ["bookings"] })
  });
  assert.equal(limitedPermissions.status, 200);
  const limitedLogin = await postJson("/api/login", {
    email: "team@example.test",
    password: "another-long-test-password"
  });
  assert.equal(limitedLogin.status, 200);
  const limitedCookie = limitedLogin.headers.get("set-cookie").split(";")[0];
  const deniedInventory = await fetch(`${baseUrl}/api/inventory/items`, {
    headers: { Cookie: limitedCookie }
  });
  assert.equal(deniedInventory.status, 403);

  const deactivated = await fetch(`${baseUrl}/api/users/2`, {
    method: "DELETE",
    headers: { Cookie: adminCookie }
  });
  assert.equal(deactivated.status, 200);
  const revokedSession = await fetch(`${baseUrl}/api/session`, {
    headers: { Cookie: teamCookie }
  });
  assert.deepEqual(await revokedSession.json(), { authenticated: false });

  const finalList = await fetch(`${baseUrl}/api/bookings`, {
    headers: { Cookie: adminCookie }
  });
  const finalBookings = await finalList.json();
  assert.equal(finalBookings.bookings[0].status, "confirmed");
  assert.equal(finalBookings.bookings[0].staff_note, "Testnotiz");
  assert.equal(finalBookings.bookings[0].menu_items[0].unit_price_cents, 2400);
  assert.equal(finalBookings.bookings[0].menu_items[0].discount_percent, 10);
  assert.equal(finalBookings.bookings[0].menu_items[0].deposit_total_cents, 900);
  assert.equal(finalBookings.bookings[0].menu_items[0].total_cents, 7380);

  const guestSalt = crypto.randomBytes(16);
  const guestPassword = "guest-long-test-password";
  const guestAccount = app.database.prepare(`
    INSERT INTO guest_accounts (email, display_name, password_hash, salt, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    "family@example.test",
    "Testfamilie",
    crypto.scryptSync(guestPassword, guestSalt, 64).toString("hex"),
    guestSalt.toString("hex"),
    new Date().toISOString()
  );
  const guestBookingId = "90000000-0000-4000-8000-000000000002";
  const yesterday = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const facilityId = app.database.prepare("SELECT id FROM facilities ORDER BY id LIMIT 1").get().id;
  const createdAt = new Date().toISOString();
  app.database.prepare(`
    INSERT INTO bookings (
      id, offer, requested_date, facility_id, guests, name, email, phone, food_mode,
      food_items, menu_items, food_notes, accessibility_items, accessibility_notes,
      status, created_at, updated_at
    ) VALUES (?, 'Grillplatz', ?, ?, 3, 'Testfamilie', 'family@example.test', '',
      'request', '["Wasser"]', '[]', '', '[]', '', 'confirmed', ?, ?)
  `).run(guestBookingId, yesterday, facilityId, createdAt, createdAt);
  app.database.prepare(`
    INSERT INTO guest_booking_links (booking_id, guest_account_id, created_at)
    VALUES (?, ?, ?)
  `).run(guestBookingId, guestAccount.lastInsertRowid, createdAt);
  const guestLogin = await postJson("/api/guest/login", {
    email: "family@example.test",
    password: guestPassword
  });
  assert.equal(guestLogin.status, 200);
  const guestCookie = guestLogin.headers.get("set-cookie").split(";")[0];
  assert.equal((await postJson("/api/guest/child-mode", {}, null)).status, 401);
  assert.equal((await postJson("/api/guest/child-mode", {}, guestCookie)).status, 200);
  const childSession = await (await fetch(`${baseUrl}/api/guest/session`, {
    headers: { Cookie: guestCookie }
  })).json();
  assert.deepEqual(childSession, { authenticated: true, childMode: true });
  for (const route of ["/api/guest/bookings", "/api/guest/messages", "/api/guest/news"]) {
    assert.equal((await fetch(`${baseUrl}${route}`, {
      headers: { Cookie: guestCookie }
    })).status, 403);
  }
  assert.equal((await postJson("/api/guest/messages", {}, guestCookie)).status, 403);
  assert.equal((await postJson("/api/guest/change-password", {}, guestCookie)).status, 403);
  assert.equal((await postJson("/api/bookings", {}, guestCookie)).status, 403);
  assert.equal((await postJson("/api/guest/child-mode/unlock", {
    password: "wrong-password"
  }, guestCookie)).status, 401);
  assert.equal((await fetch(`${baseUrl}/api/guest/bookings`, {
    headers: { Cookie: guestCookie }
  })).status, 403);
  assert.equal((await postJson("/api/guest/child-mode/unlock", {
    password: guestPassword
  }, guestCookie)).status, 200);
  assert.equal((await fetch(`${baseUrl}/api/guest/bookings`, {
    headers: { Cookie: guestCookie }
  })).status, 200);
  const unauthenticatedNews = await fetch(`${baseUrl}/api/guest/news`);
  assert.equal(unauthenticatedNews.status, 401);
  const guestAdminNews = await fetch(`${baseUrl}/api/admin/guest-news`, {
    headers: { Cookie: guestCookie }
  });
  assert.equal(guestAdminNews.status, 401);
  const publishedNewsResponse = await postJson("/api/admin/guest-news", {
    category: "event",
    title: "Familien-Waldtag",
    body: "Ein gemeinsamer Tag mit spannenden Aktionen im Wald.",
    eventDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  }, adminCookie);
  assert.equal(publishedNewsResponse.status, 201);
  const publishedNews = await publishedNewsResponse.json();
  const publicBeforeRelease = await fetch(`${baseUrl}/api/events`);
  assert.equal((await publicBeforeRelease.json()).events.some((item) => item.id === publishedNews.id), false);
  const releaseEvent = await fetch(`${baseUrl}/api/admin/guest-news/${publishedNews.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: adminCookie },
    body: JSON.stringify({ publicEvent: true })
  });
  assert.equal(releaseEvent.status, 200);
  const publicAfterRelease = await fetch(`${baseUrl}/api/events`);
  const publicEvent = (await publicAfterRelease.json()).events.find((item) => item.id === publishedNews.id);
  assert.equal(publicEvent.title, "Familien-Waldtag");
  assert.deepEqual(Object.keys(publicEvent).sort(), ["body", "eventDate", "id", "imageUrl", "title"]);
  const privateUpdateAttempt = await fetch(`${baseUrl}/api/admin/guest-news/${publishedNews.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: guestCookie },
    body: JSON.stringify({ publicEvent: false })
  });
  assert.equal(privateUpdateAttempt.status, 401);
  const pastPublicEvent = await postJson("/api/admin/guest-news", {
    category: "event",
    title: "Vergangene Veranstaltung",
    body: "Ein bereits vergangener Testtermin im Wald.",
    eventDate: yesterday,
    publicEvent: true,
    imageUrl: "https://example.test/event.jpg"
  }, adminCookie);
  assert.equal(pastPublicEvent.status, 201);
  const pastPublicId = (await pastPublicEvent.json()).id;
  assert.equal((await (await fetch(`${baseUrl}/api/events`)).json()).events.some((item) => item.id === pastPublicId), false);
  const badPublicImage = await postJson("/api/admin/guest-news", {
    category: "event",
    title: "Ungültiges Bild",
    body: "Eine Testveranstaltung mit ungültiger Bildadresse.",
    eventDate: requestedDate,
    publicEvent: true,
    imageUrl: "javascript:alert(1)"
  }, adminCookie);
  assert.equal(badPublicImage.status, 400);
  const publicNonEvent = await postJson("/api/admin/guest-news", {
    category: "news",
    title: "Private Neuigkeit",
    body: "Diese Mitteilung darf nicht als Event erscheinen.",
    publicEvent: true
  }, adminCookie);
  assert.equal(publicNonEvent.status, 400);
  const guestNewsResponse = await fetch(`${baseUrl}/api/guest/news`, {
    headers: { Cookie: guestCookie }
  });
  const guestNews = await guestNewsResponse.json();
  assert.ok(guestNews.news.some((item) => item.id === publishedNews.id));
  const archivedNewsResponse = await fetch(
    `${baseUrl}/api/admin/guest-news/${publishedNews.id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({ active: false })
    }
  );
  assert.equal(archivedNewsResponse.status, 200);
  assert.equal((await (await fetch(`${baseUrl}/api/events`)).json()).events.some((item) => item.id === publishedNews.id), false);
  const newsAfterArchive = await fetch(`${baseUrl}/api/guest/news`, {
    headers: { Cookie: guestCookie }
  });
  assert.equal((await newsAfterArchive.json()).news.some((item) => item.id === publishedNews.id), false);
  const invalidNewsResponse = await postJson("/api/admin/guest-news", {
    category: "event",
    title: "Datum fehlt",
    body: "Veranstaltungen benötigen ein gültiges Datum."
  }, adminCookie);
  assert.equal(invalidNewsResponse.status, 400);

  const guestMessageResponse = await postJson("/api/guest/messages", {
    category: "event",
    subject: "Mehr Familienveranstaltungen",
    message: "Könnte es im Sommer mehr Termine für Familien geben?"
  }, guestCookie);
  assert.equal(guestMessageResponse.status, 201);
  const guestMessage = await guestMessageResponse.json();
  const adminMessagesResponse = await fetch(`${baseUrl}/api/admin/guest-messages`, {
    headers: { Cookie: adminCookie }
  });
  const adminMessages = await adminMessagesResponse.json();
  assert.ok(adminMessages.messages.some((item) =>
    item.id === guestMessage.id && item.familyEmail === "family@example.test"));
  const messageStatusResponse = await fetch(
    `${baseUrl}/api/admin/guest-messages/${guestMessage.id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({ status: "reviewed" })
    }
  );
  assert.equal(messageStatusResponse.status, 200);
  const familyMessagesResponse = await fetch(`${baseUrl}/api/guest/messages`, {
    headers: { Cookie: guestCookie }
  });
  const familyMessages = await familyMessagesResponse.json();
  assert.ok(familyMessages.messages.some((item) =>
    item.id === guestMessage.id && item.status === "reviewed"));

  const guestBookingList = await fetch(`${baseUrl}/api/guest/bookings`, {
    headers: { Cookie: guestCookie }
  });
  const guestBookings = await guestBookingList.json();
  assert.equal(guestBookingList.status, 200);
  assert.equal(guestBookings.bookings.length, 1);
  assert.equal(guestBookings.bookings[0].canReview, true);
  assert.equal(guestBookings.bookings[0].hasCatering, true);
  const guestFeedback = {
    placeRating: 5,
    foodRating: 4,
    serviceRating: 5,
    overallRating: 5,
    comment: "Sehr schön."
  };
  const feedbackResponse = await postJson(
    `/api/guest/bookings/${guestBookingId}/feedback`,
    guestFeedback,
    guestCookie
  );
  assert.equal(feedbackResponse.status, 201);
  const duplicateFeedback = await postJson(
    `/api/guest/bookings/${guestBookingId}/feedback`,
    guestFeedback,
    guestCookie
  );
  assert.equal(duplicateFeedback.status, 409);

  const linkedRequestDate = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000)
    .toISOString().slice(0, 10);
  const linkedBookingResponse = await postJson("/api/bookings", {
    offer: "Gruppenangebot",
    requestedDate: linkedRequestDate,
    guests: 3,
    name: "Testfamilie",
    email: "family@example.test",
    phone: "",
    foodMode: "bring",
    foodItems: [],
    menuItems: [],
    accessibilityItems: [],
    accessibilityNotes: ""
  }, guestCookie);
  assert.equal(linkedBookingResponse.status, 201);
  const linkedBooking = await linkedBookingResponse.json();
  const refreshedGuestBookingList = await fetch(`${baseUrl}/api/guest/bookings`, {
    headers: { Cookie: guestCookie }
  });
  const refreshedGuestBookings = await refreshedGuestBookingList.json();
  assert.equal(refreshedGuestBookings.bookings.length, 2);
  assert.ok(refreshedGuestBookings.bookings.some((item) => item.id === linkedBooking.id));

  const conditionResponse = await fetch(
    `${baseUrl}/api/bookings/${guestBookingId}/condition`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({ conditionLevel: "light_litter", notes: "Etwas Papier." })
    }
  );
  assert.equal(conditionResponse.status, 200);
  const internalBookingsResponse = await fetch(`${baseUrl}/api/bookings`, {
    headers: { Cookie: adminCookie }
  });
  const internalBookings = await internalBookingsResponse.json();
  const internalGuestBooking = internalBookings.bookings.find((item) => item.id === guestBookingId);
  assert.equal(internalGuestBooking.guest_feedback.placeRating, 5);
  assert.equal(internalGuestBooking.condition_report.conditionLevel, "light_litter");

  const resetStaffCreated = await postJson("/api/users", {
    email: "password-reset-team@example.test",
    password: "original-long-team-password"
  }, adminCookie);
  assert.equal(resetStaffCreated.status, 201);
  const usersResponse = await fetch(`${baseUrl}/api/users`, {
    headers: { Cookie: adminCookie }
  });
  const resetStaff = (await usersResponse.json()).users
    .find((item) => item.email === "password-reset-team@example.test");
  const oldStaffLogin = await postJson("/api/login", {
    email: resetStaff.email,
    password: "original-long-team-password"
  });
  assert.equal(oldStaffLogin.status, 200);
  const oldStaffCookie = oldStaffLogin.headers.get("set-cookie").split(";")[0];
  const deniedStaffReset = await postJson(
    `/api/users/${resetStaff.id}/reset-password`,
    {},
    oldStaffCookie
  );
  assert.equal(deniedStaffReset.status, 403);
  const staffResetResponse = await postJson(
    `/api/users/${resetStaff.id}/reset-password`,
    {},
    adminCookie
  );
  assert.equal(staffResetResponse.status, 200);
  const staffTemporaryPassword = (await staffResetResponse.json()).temporaryPassword;
  assert.ok(staffTemporaryPassword.length >= 12);
  const revokedStaffSession = await fetch(`${baseUrl}/api/bookings`, {
    headers: { Cookie: oldStaffCookie }
  });
  assert.equal(revokedStaffSession.status, 401);
  const temporaryStaffLogin = await postJson("/api/login", {
    email: resetStaff.email,
    password: staffTemporaryPassword
  });
  assert.equal(temporaryStaffLogin.status, 200);
  const temporaryStaffCookie = temporaryStaffLogin.headers.get("set-cookie").split(";")[0];
  assert.equal((await temporaryStaffLogin.json()).mustChangePassword, true);
  const blockedStaffApi = await fetch(`${baseUrl}/api/bookings`, {
    headers: { Cookie: temporaryStaffCookie }
  });
  assert.equal(blockedStaffApi.status, 403);
  const shortStaffPassword = await postJson("/api/change-password", {
    currentPassword: staffTemporaryPassword,
    newPassword: "too-short"
  }, temporaryStaffCookie);
  assert.equal(shortStaffPassword.status, 400);
  const changedStaffPassword = await postJson("/api/change-password", {
    currentPassword: staffTemporaryPassword,
    newPassword: "new-long-team-password-2026!"
  }, temporaryStaffCookie);
  assert.equal(changedStaffPassword.status, 200);
  const changedStaffSession = await fetch(`${baseUrl}/api/session`, {
    headers: { Cookie: temporaryStaffCookie }
  });
  assert.equal((await changedStaffSession.json()).mustChangePassword, false);

  const familyResetResponse = await postJson(
    `/api/admin/guest-accounts/${guestAccount.lastInsertRowid}/reset-password`,
    {},
    adminCookie
  );
  assert.equal(familyResetResponse.status, 200);
  const familyTemporaryPassword = (await familyResetResponse.json()).temporaryPassword;
  const revokedFamilySession = await fetch(`${baseUrl}/api/guest/bookings`, {
    headers: { Cookie: guestCookie }
  });
  assert.equal(revokedFamilySession.status, 401);
  const temporaryFamilyLogin = await postJson("/api/guest/login", {
    email: "family@example.test",
    password: familyTemporaryPassword
  });
  assert.equal(temporaryFamilyLogin.status, 200);
  const temporaryFamilyCookie = temporaryFamilyLogin.headers.get("set-cookie").split(";")[0];
  assert.equal((await temporaryFamilyLogin.json()).mustChangePassword, true);
  const blockedFamilyApi = await fetch(`${baseUrl}/api/guest/news`, {
    headers: { Cookie: temporaryFamilyCookie }
  });
  assert.equal(blockedFamilyApi.status, 403);
  const changedFamilyPassword = await postJson("/api/guest/change-password", {
    currentPassword: familyTemporaryPassword,
    newPassword: "new-long-family-password-2026!"
  }, temporaryFamilyCookie);
  assert.equal(changedFamilyPassword.status, 200);
  const changedFamilySession = await fetch(`${baseUrl}/api/guest/session`, {
    headers: { Cookie: temporaryFamilyCookie }
  });
  assert.equal((await changedFamilySession.json()).mustChangePassword, false);
  const familyPortalAfterChange = await fetch(`${baseUrl}/api/guest/news`, {
    headers: { Cookie: temporaryFamilyCookie }
  });
  assert.equal(familyPortalAfterChange.status, 200);

  const programRequest = {
    offer: "Kindergeburtstag",
    offerDetail: "Walddetektive",
    requestedDate,
    guests: 8,
    name: "Test Familie",
    email: "gast@example.test",
    foodMode: "bring",
    foodItems: [],
    menuItems: [],
    accessibilityItems: []
  };
  const programResponse = await postJson("/api/bookings", programRequest, temporaryFamilyCookie);
  assert.equal(programResponse.status, 201);
  const programId = (await programResponse.json()).id;
  const teamBookings = await fetch(`${baseUrl}/api/bookings`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal((await teamBookings.json()).bookings.find((item) => item.id === programId).offer_detail, "Walddetektive");
  const familyBookings = await fetch(`${baseUrl}/api/guest/bookings`, {
    headers: { Cookie: temporaryFamilyCookie }
  });
  assert.equal((await familyBookings.json()).bookings.find((item) => item.id === programId).offerDetail, "Walddetektive");
  const programExport = await fetch(`${baseUrl}/api/admin/export/bookings`, {
    headers: { Cookie: adminCookie }
  });
  assert.match(await programExport.text(), /Walddetektive/);
  assert.equal((await postJson("/api/bookings", {
    ...programRequest,
    offerDetail: "x".repeat(161)
  })).status, 400);
  assert.equal((await postJson("/api/bookings", {
    ...programRequest,
    offer: "Grillplatz",
    facilityId: ringwallFacility.id
  })).status, 400);

  const rejectedRestore = await postJson("/api/admin/backups/restore", {
    fileName: backup.backup.fileName,
    confirmation: "wrong"
  }, adminCookie);
  assert.equal(rejectedRestore.status, 400);
  const stagedRestore = await postJson("/api/admin/backups/restore", {
    fileName: backup.backup.fileName,
    confirmation: "RESTORE"
  }, adminCookie);
  assert.equal(stagedRestore.status, 202);
});
