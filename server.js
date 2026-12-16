"use strict";

const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const QRCode = require("qrcode");
const { DatabaseSync } = require("node:sqlite");
const {
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual
} = require("node:crypto");

const ROOT = __dirname;
const DEFAULT_PORT = 4177;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 32 * 1024;
const STAFF_PERMISSIONS = ["bookings", "inventory", "vehicles", "purchases"];
const MAX_IMAGE_BODY_BYTES = 2.2 * 1024 * 1024;
const MAX_INVENTORY_PHOTO_BYTES = 1.5 * 1024 * 1024;
const MAX_FACILITY_PHOTO_COUNT = 5;
const MAX_FACILITY_REPORT_BODY_BYTES = 12 * 1024 * 1024;
const MAX_VEHICLE_DOCUMENT_BYTES = 5 * 1024 * 1024;
const MAX_VEHICLE_DOCUMENT_BODY_BYTES = 7 * 1024 * 1024;
const MAX_VEHICLE_UPDATE_PHOTO_COUNT = 10;
const MAX_VEHICLE_UPDATE_BODY_BYTES = 22 * 1024 * 1024;
const MAX_SUPPLIER_PAGE_BYTES = 1024 * 1024;
const MAX_SUPPLIER_CATALOG_BYTES = 3 * 1024 * 1024;
const SUPPLIER_HOST = "www.hofladen-weissenbach.de";
const SUPPLIER_WATER_CATALOG_URL =
  "https://www.hofladen-weissenbach.de/m/getraenke/wasser-saefte-limonaden?path=/n_5/g_58";
const OFFERS = new Set([
  "Grillplatz",
  "Gruppenangebot",
  "Führung",
  "Kindergeburtstag",
  "Sonstiges Angebot"
]);
const FOOD_ITEMS = new Set(["Würstchen / Grillgut", "Getränke", "Kuchen / Snacks"]);
const ACCESSIBILITY_ITEMS = new Set([
  "Bitte rollstuhlgerechtes WC bestätigen",
  "Bitte barrierefreie Wege/Zugänge klären"
]);
const MENU_SUBCATEGORY_DEFAULTS = {
  Getränke: ["Wasser", "Säfte/Schorlen", "Limonaden", "Heißgetränke"],
  Snacks: ["Süßes", "Herzhaftes", "Kuchen/Backwaren", "Obst"],
  Grillgut: ["Würstchen", "Fleisch", "Vegetarisch/vegan", "Beilagen/Saucen"],
  Sonstiges: ["Geschirr/Zubehör"]
};
const MENU_CATEGORIES = new Set(Object.keys(MENU_SUBCATEGORY_DEFAULTS));
const INVENTORY_CATEGORIES = new Set([
  "Maschinen/Geräte",
  "Maschinen",
  "Werkzeug",
  "Essen",
  "Getränke",
  "Material",
  "Sonstiges"
]);
const MACHINE_STATUSES = new Set([
  "einsatzbereit",
  "in Wartung",
  "defekt",
  "ausgeliehen",
  "stillgelegt"
]);
const VEHICLE_STATUSES = new Set([
  "einsatzbereit",
  "in Wartung",
  "defekt",
  "stillgelegt"
]);
const DEFAULT_FACILITIES = [
  {
    name: "Ringwall-Pavillon",
    capacity: 50,
    priceCents: 6000,
    pricePeriod: "pro Tag",
    publicDetails: "Komplett überdacht und mit Tischen und Bänken ausgestattet.",
    amenities: ["Überdachter Sitzbereich", "Tische", "Bänke"],
    notes: "Offizielle Website nennt ca. 50 Personen."
  },
  {
    name: "Finnische Grill-Kota",
    capacity: 20,
    priceCents: null,
    pricePeriod: "",
    publicDetails: "Rustikales Grillhaus mit Grill sowie Tischen und Bänken.",
    amenities: ["Innenraum", "Grill im Haus", "Tische", "Bänke"],
    notes: "Offizielle Website nennt ca. 20 Personen; dort ist kein Mietpreis angegeben."
  },
  {
    name: "Grillhaus",
    capacity: 16,
    priceCents: 5000,
    pricePeriod: "",
    publicDetails: "Abschließbarer Raum mit Tischen, Bänken und Schwenkgrill sowie überdachter Terrasse.",
    amenities: ["Abschließbarer Raum", "Schwenkgrill", "Tische", "Bänke", "Überdachte Terrasse"],
    notes: "Offizielle Website nennt ca. 16 Personen. Anzahl der Grillhäuser bitte im Team prüfen."
  },
  {
    name: "Joda-Pavillon",
    capacity: 20,
    priceCents: 3000,
    pricePeriod: "",
    publicDetails: "Am Pavillon liegen sieben Grillplätze; die Picknickbänke sind überdacht, die Grills nicht.",
    amenities: ["Sieben Grillplätze am Pavillon", "Überdachte Sitzplätze", "Grills nicht überdacht"],
    notes: "Offizielle Website nennt ca. 20 Personen; Zuordnung eines konkreten Platzes bitte prüfen."
  },
  {
    name: "Köhlerhütte",
    capacity: 70,
    priceCents: 10000,
    pricePeriod: "pro Tag",
    publicDetails: "Mit Tischen und Bänken; Grillholz ist inklusive.",
    amenities: ["Tische", "Bänke", "Grillholz inklusive"],
    notes: "Offizielle Website nennt ca. 50 bis 70 Personen."
  },
  {
    name: "Grillpilz",
    capacity: 40,
    priceCents: 6000,
    pricePeriod: "",
    publicDetails: "Sitzplätze und Grill sind überdacht.",
    amenities: ["Überdachte Sitzplätze", "Überdachter Grill"],
    notes: "Offizielle Website nennt ca. 30 bis 40 Personen. Anzahl einzelner Grillpilze bitte im Team prüfen."
  },
  {
    name: "Grillgarten",
    capacity: 12,
    priceCents: 3000,
    pricePeriod: "",
    publicDetails: "Tisch-Bank-Kombinationen mit Grill; Sitzgruppen sind teilweise überdacht.",
    amenities: ["Tische", "Bänke", "Teilweise überdachte Sitzgruppen"],
    notes: "Offizielle Website nennt ca. 10 bis 12 Personen; gewünschten Platz bei Anmeldung angeben."
  }
];

function validInventoryQuantity(value, allowZero = false) {
  if (typeof value !== "number" || !Number.isFinite(value) ||
      value > 1000000 || value < (allowZero ? 0 : 0.001)) {
    return null;
  }
  const rounded = Math.round(value * 1000) / 1000;
  return Math.abs(value - rounded) < 0.0000001 ? rounded : null;
}

function validInventoryDate(value) {
  if (value === "" || value === undefined || value === null) return "";
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T12:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
  return value;
}

function parseVehiclePayload(body) {
  const textFields = {
    name: 100,
    vehicleNumber: 80,
    licensePlate: 30,
    vin: 40,
    manufacturer: 100,
    model: 100,
    purpose: 300,
    color: 50,
    fuelType: 50,
    status: 30,
    responsiblePerson: 100,
    location: 100,
    insuranceName: 100,
    insuranceNumber: 100,
    notes: 1000
  };
  const values = {};
  for (const [field, maxLength] of Object.entries(textFields)) {
    const raw = field === "status" ? (body[field] || "einsatzbereit") : (body[field] || "");
    values[field] = cleanText(raw, maxLength);
    if (values[field] === null) return null;
  }
  const categoryId = body.categoryId;
  const registrationYear = body.firstRegistrationYear === "" ||
    body.firstRegistrationYear === undefined || body.firstRegistrationYear === null
    ? null
    : body.firstRegistrationYear;
  const tankCapacity = body.tankCapacityLiters === "" ||
    body.tankCapacityLiters === undefined || body.tankCapacityLiters === null
    ? null
    : body.tankCapacityLiters;
  const operatingHours = body.operatingHours === "" ||
    body.operatingHours === undefined || body.operatingHours === null
    ? 0
    : body.operatingHours;
  const mileageKm = body.mileageKm === "" ||
    body.mileageKm === undefined || body.mileageKm === null
    ? 0
    : body.mileageKm;
  const nextInspectionDate = validInventoryDate(body.nextInspectionDate);
  const nextServiceDate = validInventoryDate(body.nextServiceDate);
  const accessoryIds = body.accessoryIds === undefined ? [] : body.accessoryIds;
  const currentYear = new Date().getFullYear();
  if (!Number.isInteger(categoryId) || !values.name || values.name.length < 2 ||
      !VEHICLE_STATUSES.has(values.status) ||
      (registrationYear !== null &&
        (!Number.isInteger(registrationYear) || registrationYear < 1900 || registrationYear > currentYear + 2)) ||
      (tankCapacity !== null &&
        (typeof tankCapacity !== "number" || !Number.isFinite(tankCapacity) ||
         tankCapacity < 0 || tankCapacity > 2000)) ||
      typeof operatingHours !== "number" || !Number.isFinite(operatingHours) ||
      operatingHours < 0 || operatingHours > 10000000 ||
      typeof mileageKm !== "number" || !Number.isFinite(mileageKm) ||
      mileageKm < 0 || mileageKm > 10000000 ||
      nextInspectionDate === null || nextServiceDate === null ||
      !Array.isArray(accessoryIds) || accessoryIds.length > 100 ||
      accessoryIds.some((id) => !Number.isInteger(id) || id < 1) ||
      new Set(accessoryIds).size !== accessoryIds.length) {
    return null;
  }
  return {
    ...values,
    categoryId,
    firstRegistrationYear: registrationYear,
    tankCapacityLiters: tankCapacity,
    operatingHours,
    mileageKm,
    nextInspectionDate,
    nextServiceDate,
    accessoryIds
  };
}

function inventoryPhotoType(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (bytes.length >= 8 &&
      bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return "image/png";
  }
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString() === "RIFF" &&
      bytes.subarray(8, 12).toString() === "WEBP") {
    return "image/webp";
  }
  return null;
}

function currentBerlinDate() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function isIsoDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

function cleanText(value, maxLength) {
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  if (cleaned.length > maxLength) return null;
  return cleaned;
}

function cleanFacilityAmenities(value) {
  const cleaned = cleanText(value, 1000);
  if (cleaned === null) return null;
  const amenities = [...new Set(cleaned.split(/\r?\n/).map((item) => item.trim()).filter(Boolean))];
  if (amenities.length > 15 || amenities.some((item) => item.length > 80)) return null;
  return amenities.join("\n");
}

function normalizePublicBaseUrl(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value.trim());
    const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
    if (!["http:", "https:"].includes(url.protocol) ||
        (url.protocol !== "https:" && !loopbackHosts.has(url.hostname)) ||
        url.username || url.password || url.search || url.hash || url.pathname !== "/") {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

function validSupplierUrl(value) {
  if (!value) return "";
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== SUPPLIER_HOST ||
        url.port || url.username || url.password || !url.pathname.startsWith("/p/")) {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

function validSupplierWaterCatalogUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== SUPPLIER_HOST ||
        url.port || url.username || url.password ||
        url.pathname !== "/m/getraenke/wasser-saefte-limonaden" ||
        url.searchParams.get("path") !== "/n_5/g_58") {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

function decodeHtmlText(value) {
  return value
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (match, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (match, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/\s+/g, " ")
    .trim();
}

function extractDivSection(html, className) {
  const escapedClass = className.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const openingTag = new RegExp(`<div\\b(?=[^>]*\\bclass=["'][^"']*\\b${escapedClass}\\b)[^>]*>`, "i");
  const match = openingTag.exec(html);
  if (!match) return "";
  const start = match.index + match[0].length;
  const divTags = /<\/?div\b[^>]*>/gi;
  divTags.lastIndex = start;
  let depth = 1;
  let tag;
  while ((tag = divTags.exec(html))) {
    if (/^<\/div/i.test(tag[0])) depth -= 1;
    else depth += 1;
    if (depth === 0) return html.slice(start, tag.index);
  }
  return "";
}

function extractSectionText(html, className) {
  const section = extractDivSection(html, className);
  if (!section) return "";
  const paragraphs = [...section.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((match) => decodeHtmlText(match[1]))
    .filter(Boolean);
  return paragraphs.length ? paragraphs.join("; ") : decodeHtmlText(section);
}

function parseSupplierProduct(html) {
  const priceMatches = [...html.matchAll(
    /class=["']product__price["'][^>]*>\s*([0-9][0-9.,]*)\s*(?:€|&euro;)/gi
  )];
  const prices = [...new Set(priceMatches.map((match) => {
    const amount = Number(match[1].replace(/\./g, "").replace(",", "."));
    return Number.isFinite(amount) ? Math.round(amount * 100) : null;
  }).filter((amount) => amount !== null))];
  if (prices.length !== 1) {
    throw new Error("Auf der Produktseite wurde kein eindeutiger Anbieterpreis gefunden.");
  }

  const imageMatch = html.match(
    /<div\b[^>]*class=["'][^"']*\bproduct__image\b[^"']*["'][^>]*>\s*<img\b[^>]*src=["']([^"']+)["']/i
  );
  const imageUrl = imageMatch ? imageMatch[1] : "";
  if (imageUrl && !isAllowedSupplierImage(imageUrl)) {
    throw new Error("Die Bildquelle liegt außerhalb des freigegebenen Hofladen-Servers.");
  }

  return {
    priceCents: prices[0],
    imageUrl,
    ingredients: extractSectionText(html, "oo-dnr-ingredients-container"),
    allergens: extractSectionText(html, "oo-dnr-gefahr-container"),
    nutrition: extractSectionText(html, "oo-dnr-nwae-container")
  };
}

function parseSupplierWaterProduct(html) {
  const parsed = parseSupplierProduct(html);
  const nameMatch = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const descriptionTag = [...html.matchAll(/<meta\b[^>]*>/gi)]
    .map((match) => match[0])
    .find((tag) => /\bname=["']description["']/i.test(tag));
  const sizeMatch = descriptionTag && descriptionTag.match(/\bcontent=["']([^"']*)["']/i);
  const name = nameMatch ? cleanText(decodeHtmlText(nameMatch[1]), 100) : null;
  const size = sizeMatch ? cleanText(decodeHtmlText(sizeMatch[1]), 50) : "";
  if (!name || size === null) {
    throw new Error("Name oder Gebindegröße fehlt auf der Wasser-Produktseite.");
  }
  return { ...parsed, name, size };
}

function parseSupplierWaterCatalog(html) {
  const productLinks = /<h3\b[^>]*class=["'][^"']*\bproduct-list-tile__name\b[^"']*["'][^>]*>\s*<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>\s*<\/h3>/gi;
  const products = [];
  const seenUrls = new Set();
  let match;
  while ((match = productLinks.exec(html))) {
    let productUrl;
    try {
      productUrl = new URL(decodeHtmlText(match[1]), SUPPLIER_WATER_CATALOG_URL);
    } catch {
      continue;
    }
    if (productUrl.searchParams.get("path") !== "/n_5/g_58/sg_10") continue;
    const supplierUrl = validSupplierUrl(productUrl.href);
    const name = cleanText(decodeHtmlText(match[2]), 100);
    if (!supplierUrl || !name || name.length < 2 || seenUrls.has(supplierUrl)) continue;
    seenUrls.add(supplierUrl);
    products.push({ name, supplier_url: supplierUrl });
    if (products.length > 100) {
      throw new Error("Die Wasser-Produktliste enthält unerwartet viele Einträge.");
    }
  }
  if (products.length === 0) {
    throw new Error("Auf der Händlerseite wurden keine Wasserprodukte erkannt.");
  }
  return products;
}

function isAllowedSupplierImage(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === SUPPLIER_HOST &&
      !url.port && !url.username && !url.password;
  } catch {
    return false;
  }
}

function validList(value, allowedItems) {
  if (!Array.isArray(value) || value.length > allowedItems.size) return null;
  if (value.some((item) => typeof item !== "string" || !allowedItems.has(item))) return null;
  return [...new Set(value)];
}

function hashPassword(password, salt = randomBytes(16)) {
  return {
    salt: salt.toString("hex"),
    hash: scryptSync(password, salt, 64).toString("hex")
  };
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left));
  const rightBuffer = Buffer.from(String(right));
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function createApplication(options = {}) {
  const publicBaseUrlSetting = options.publicBaseUrl === undefined
    ? process.env.PUBLIC_BASE_URL || ""
    : options.publicBaseUrl;
  const publicBaseUrl = normalizePublicBaseUrl(publicBaseUrlSetting);
  if (publicBaseUrl === null) {
    throw new Error("PUBLIC_BASE_URL muss eine gültige HTTPS-Adresse ohne Pfad oder Zugangsdaten sein.");
  }
  const databasePath = options.databasePath || process.env.DATABASE_PATH ||
    path.join(ROOT, "data", "bookings.sqlite");
  const dataDirectory = path.dirname(databasePath);
  const backupDirectory = path.join(
    dataDirectory,
    path.basename(databasePath) === "bookings.sqlite"
      ? "backups"
      : `${path.basename(databasePath, path.extname(databasePath))}-backups`
  );
  fs.mkdirSync(dataDirectory, { recursive: true });

  const restoreRequestPath = `${databasePath}.restore-request.json`;
  if (fs.existsSync(restoreRequestPath)) {
    const restoreRequest = JSON.parse(fs.readFileSync(restoreRequestPath, "utf8"));
    if (!restoreRequest || !/^bookings-[\dTZ-]+\.sqlite$/.test(restoreRequest.fileName)) {
      throw new Error("Die vorgemerkte Datenwiederherstellung enthält einen ungültigen Dateinamen.");
    }
    const backupPath = path.join(backupDirectory, restoreRequest.fileName);
    if (!fs.existsSync(backupPath) || path.dirname(backupPath) !== backupDirectory) {
      throw new Error("Die vorgemerkte Sicherung wurde nicht gefunden.");
    }
    const probe = new DatabaseSync(backupPath);
    try {
      if (probe.prepare("PRAGMA integrity_check").get().integrity_check !== "ok") {
        throw new Error("Die vorgemerkte Sicherung ist beschädigt.");
      }
    } finally {
      probe.close();
    }
    const archivePath = path.join(dataDirectory, `pre-restore-${new Date().toISOString().replace(/[:.]/g, "-")}`);
    fs.mkdirSync(archivePath, { recursive: true });
    const temporaryRestorePath = `${databasePath}.restore`;
    fs.copyFileSync(backupPath, temporaryRestorePath);
    try {
      for (const suffix of ["", "-wal", "-shm"]) {
        const currentPath = `${databasePath}${suffix}`;
        if (fs.existsSync(currentPath)) fs.renameSync(currentPath, path.join(archivePath, path.basename(currentPath)));
      }
      fs.renameSync(temporaryRestorePath, databasePath);
      fs.unlinkSync(restoreRequestPath);
      console.log(`Datenbank aus Sicherung wiederhergestellt. Vorheriger Stand: ${archivePath}`);
    } catch (error) {
      if (fs.existsSync(temporaryRestorePath)) fs.unlinkSync(temporaryRestorePath);
      for (const suffix of ["", "-wal", "-shm"]) {
        const archivedPath = path.join(archivePath, path.basename(`${databasePath}${suffix}`));
        if (fs.existsSync(archivedPath)) fs.renameSync(archivedPath, `${databasePath}${suffix}`);
      }
      throw error;
    }
  }
  const database = new DatabaseSync(databasePath);
  const supplierFetch = options.fetch || globalThis.fetch;
  const checkingSupplierItems = new Set();
  let syncingWaterCatalog = false;
  let supplierCheckTimer = null;
  let backupCheckTimer = null;
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'staff')),
      permissions TEXT NOT NULL DEFAULT '["bookings","inventory","vehicles","purchases"]',
      active INTEGER NOT NULL DEFAULT 1,
      must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1)),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS guest_accounts (
      id INTEGER PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1)),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS facilities (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      group_name TEXT NOT NULL DEFAULT '',
      capacity INTEGER,
      notes TEXT NOT NULL DEFAULT '',
      price_cents INTEGER CHECK (price_cents IS NULL OR price_cents >= 0),
      price_period TEXT NOT NULL DEFAULT '',
      public_details TEXT NOT NULL DEFAULT '',
      amenities TEXT NOT NULL DEFAULT '',
      public_rules TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS facility_blocks (
      id INTEGER PRIMARY KEY,
      facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE RESTRICT,
      blocked_date TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      created_by INTEGER NOT NULL REFERENCES users(id),
      created_by_email TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (facility_id, blocked_date)
    );
    CREATE TABLE IF NOT EXISTS facility_checks (
      id INTEGER PRIMARY KEY,
      facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE RESTRICT,
      checked_date TEXT NOT NULL,
      phase TEXT NOT NULL CHECK (phase IN ('before', 'after')),
      cleaned INTEGER NOT NULL CHECK (cleaned IN (0, 1)),
      equipment_present INTEGER NOT NULL CHECK (equipment_present IN (0, 1)),
      damage_found INTEGER NOT NULL CHECK (damage_found IN (0, 1)),
      notes TEXT NOT NULL DEFAULT '',
      created_by INTEGER NOT NULL REFERENCES users(id),
      created_by_email TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (facility_id, checked_date, phase)
    );
    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY,
      offer TEXT NOT NULL,
      offer_detail TEXT NOT NULL DEFAULT '',
      requested_date TEXT NOT NULL,
      facility_id INTEGER REFERENCES facilities(id) ON DELETE SET NULL,
      guests INTEGER NOT NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      food_mode TEXT NOT NULL CHECK (food_mode IN ('bring', 'request')),
      food_items TEXT NOT NULL,
      menu_items TEXT NOT NULL DEFAULT '[]',
      food_notes TEXT NOT NULL,
      accessibility_items TEXT NOT NULL,
      accessibility_notes TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'confirmed', 'rejected')),
      staff_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS guest_booking_links (
      booking_id TEXT PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE,
      guest_account_id INTEGER NOT NULL REFERENCES guest_accounts(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS guest_booking_links_account
      ON guest_booking_links (guest_account_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS guest_catering_requests (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      guest_account_id INTEGER NOT NULL REFERENCES guest_accounts(id) ON DELETE CASCADE,
      request_data TEXT NOT NULL,
      menu_items TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'rejected')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by_email TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS guest_catering_requests_booking
      ON guest_catering_requests (booking_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS guest_feedback (
      booking_id TEXT PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE,
      guest_account_id INTEGER NOT NULL REFERENCES guest_accounts(id) ON DELETE CASCADE,
      place_rating INTEGER NOT NULL CHECK (place_rating BETWEEN 1 AND 5),
      food_rating INTEGER CHECK (food_rating IS NULL OR food_rating BETWEEN 1 AND 5),
      service_rating INTEGER NOT NULL CHECK (service_rating BETWEEN 1 AND 5),
      overall_rating INTEGER NOT NULL CHECK (overall_rating BETWEEN 1 AND 5),
      comment TEXT NOT NULL DEFAULT '',
      submitted_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS guest_quiz_results (
      id TEXT PRIMARY KEY,
      guest_account_id INTEGER NOT NULL REFERENCES guest_accounts(id) ON DELETE CASCADE,
      part INTEGER NOT NULL CHECK (part BETWEEN 1 AND 102),
      score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 12),
      answers TEXT NOT NULL,
      completed_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS guest_quiz_results_account
      ON guest_quiz_results (guest_account_id, completed_at DESC);
    CREATE TABLE IF NOT EXISTS guest_messages (
      id INTEGER PRIMARY KEY,
      guest_account_id INTEGER NOT NULL REFERENCES guest_accounts(id) ON DELETE CASCADE,
      category TEXT NOT NULL CHECK (category IN ('idea', 'event', 'feedback')),
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'reviewed', 'closed')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by_email TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS guest_messages_account
      ON guest_messages (guest_account_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS guest_news (
      id INTEGER PRIMARY KEY,
      category TEXT NOT NULL CHECK (category IN ('event', 'assortment', 'news')),
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      event_date TEXT,
      public_event INTEGER NOT NULL DEFAULT 0 CHECK (public_event IN (0, 1)),
      image_url TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      created_by INTEGER NOT NULL REFERENCES users(id),
      created_by_email TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS guest_news_active
      ON guest_news (is_active, created_at DESC);
    CREATE TABLE IF NOT EXISTS booking_condition_reports (
      booking_id TEXT PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE,
      condition_level TEXT NOT NULL CHECK (
        condition_level IN ('clean', 'light_litter', 'heavy_litter')
      ),
      notes TEXT NOT NULL DEFAULT '',
      updated_by INTEGER NOT NULL REFERENCES users(id),
      updated_by_email TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS facility_handovers (
      id INTEGER PRIMARY KEY,
      booking_id TEXT NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
      keys_given_at TEXT NOT NULL DEFAULT '',
      keys_given_by TEXT NOT NULL DEFAULT '',
      key_recipient_name TEXT NOT NULL DEFAULT '',
      recipient_id_checked INTEGER NOT NULL DEFAULT 0 CHECK (recipient_id_checked IN (0, 1)),
      keys_returned_at TEXT NOT NULL DEFAULT '',
      keys_returned_by TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      updated_by INTEGER NOT NULL REFERENCES users(id),
      updated_by_email TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS bookings_date_status
      ON bookings (requested_date, status);
    CREATE TABLE IF NOT EXISTS menu_subcategories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      name TEXT NOT NULL COLLATE NOCASE,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (category, name)
    );
    CREATE TABLE IF NOT EXISTS menu_items (
      id INTEGER PRIMARY KEY,
      category TEXT NOT NULL,
      subcategory_id INTEGER REFERENCES menu_subcategories(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      size TEXT NOT NULL DEFAULT '',
      price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
      sales_options TEXT NOT NULL DEFAULT '[]',
      supplier_url TEXT NOT NULL DEFAULT '',
      supplier_price_cents INTEGER,
      requires_sale_price INTEGER NOT NULL DEFAULT 0 CHECK (requires_sale_price IN (0, 1)),
      supplier_previous_price_cents INTEGER,
      supplier_checked_at TEXT,
      supplier_status TEXT NOT NULL DEFAULT '',
      supplier_error TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      ingredients TEXT NOT NULL DEFAULT '',
      allergens TEXT NOT NULL DEFAULT '',
      additives TEXT NOT NULL DEFAULT '',
      nutrition TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 0,
      updated_by INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS purchase_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      menu_item_id INTEGER REFERENCES menu_items(id) ON DELETE SET NULL,
      product_name TEXT NOT NULL,
      category TEXT NOT NULL,
      subcategory TEXT NOT NULL DEFAULT '',
      size TEXT NOT NULL,
      supplier_url TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 1000),
      supplier_price_cents INTEGER,
      estimated_total_cents INTEGER,
      note TEXT NOT NULL DEFAULT '',
      requester_user_id INTEGER NOT NULL REFERENCES users(id),
      requester_email TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'ordered', 'rejected')),
      reviewer_user_id INTEGER REFERENCES users(id),
      reviewer_email TEXT NOT NULL DEFAULT '',
      reviewer_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS purchase_requests_status_date
      ON purchase_requests (status, created_at);
    CREATE TABLE IF NOT EXISTS equipment_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      parent_id INTEGER REFERENCES equipment_categories(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS equipment_categories_parent_name
      ON equipment_categories (COALESCE(parent_id, 0), name COLLATE NOCASE);
    CREATE TABLE IF NOT EXISTS inventory_items (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      equipment_category_id INTEGER REFERENCES equipment_categories(id) ON DELETE SET NULL,
      description TEXT NOT NULL DEFAULT '',
      quantity REAL NOT NULL DEFAULT 0 CHECK (quantity >= 0),
      unit TEXT NOT NULL,
      photo_data BLOB,
      photo_type TEXT,
      photo_updated_at TEXT,
      created_by INTEGER NOT NULL REFERENCES users(id),
      created_by_email TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS inventory_items_category_name
      ON inventory_items (category, name);
    CREATE TABLE IF NOT EXISTS inventory_item_accessories (
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
      accessory_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      note TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (item_id, accessory_item_id)
    );
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY,
      actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      actor_email TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      entity TEXT NOT NULL,
      entity_id TEXT NOT NULL DEFAULT '',
      changed_fields TEXT NOT NULL DEFAULT '[]',
      response_status INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS audit_log_created_at ON audit_log (created_at DESC);
    CREATE TABLE IF NOT EXISTS management_tasks (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      due_at TEXT NOT NULL DEFAULT '',
      assigned_user_id INTEGER NOT NULL REFERENCES users(id),
      assigned_email TEXT NOT NULL,
      created_by INTEGER NOT NULL REFERENCES users(id),
      created_by_email TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
      created_at TEXT NOT NULL,
      completed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS management_tasks_status_due ON management_tasks (status, due_at);
    CREATE TABLE IF NOT EXISTS facility_maintenance_reports (
      id INTEGER PRIMARY KEY,
      facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE RESTRICT,
      reporter_user_id INTEGER NOT NULL REFERENCES users(id),
      reporter_email TEXT NOT NULL,
      description TEXT NOT NULL,
      severity TEXT NOT NULL CHECK (severity IN ('low', 'normal', 'high')),
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved')),
      admin_note TEXT NOT NULL DEFAULT '',
      task_id INTEGER REFERENCES management_tasks(id) ON DELETE SET NULL,
      reviewed_by INTEGER REFERENCES users(id),
      reviewed_by_email TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      reviewed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS facility_maintenance_reports_status_date
      ON facility_maintenance_reports (status, created_at DESC);
    CREATE TABLE IF NOT EXISTS facility_maintenance_photos (
      id INTEGER PRIMARY KEY,
      report_id INTEGER NOT NULL REFERENCES facility_maintenance_reports(id) ON DELETE CASCADE,
      file_name TEXT NOT NULL,
      photo_data BLOB NOT NULL,
      photo_type TEXT NOT NULL,
      uploaded_by INTEGER NOT NULL REFERENCES users(id),
      uploaded_by_email TEXT NOT NULL,
      uploaded_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS machine_defect_reports (
      id INTEGER PRIMARY KEY,
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      reporter_user_id INTEGER NOT NULL REFERENCES users(id),
      reporter_email TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'resolved')),
      reviewer_user_id INTEGER REFERENCES users(id),
      reviewer_email TEXT NOT NULL DEFAULT '',
      reviewer_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      reviewed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS machine_defect_reports_status_date
      ON machine_defect_reports (status, created_at DESC);
    CREATE TABLE IF NOT EXISTS inventory_changes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      item_name TEXT NOT NULL,
      category TEXT NOT NULL,
      unit TEXT NOT NULL,
      change_type TEXT NOT NULL CHECK (change_type IN ('in', 'out', 'count')),
      change_quantity REAL NOT NULL CHECK (change_quantity >= 0),
      quantity_before REAL,
      quantity_after REAL,
      reason TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      requested_by INTEGER NOT NULL REFERENCES users(id),
      requester_email TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected')),
      reviewer_id INTEGER REFERENCES users(id),
      reviewer_email TEXT NOT NULL DEFAULT '',
      reviewer_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      reviewed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS inventory_changes_status_date
      ON inventory_changes (status, created_at);
    CREATE TABLE IF NOT EXISTS machine_loans (
      id INTEGER PRIMARY KEY,
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      borrower TEXT NOT NULL,
      borrowed_at TEXT NOT NULL,
      due_at TEXT,
      returned_at TEXT,
      note TEXT NOT NULL DEFAULT '',
      created_by INTEGER NOT NULL REFERENCES users(id),
      created_by_email TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS machine_maintenance (
      id INTEGER PRIMARY KEY,
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      maintenance_type TEXT NOT NULL,
      maintenance_date TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      cost_cents INTEGER,
      performed_by TEXT NOT NULL DEFAULT '',
      document_url TEXT NOT NULL DEFAULT '',
      created_by INTEGER NOT NULL REFERENCES users(id),
      created_by_email TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS machine_documents (
      id INTEGER PRIMARY KEY,
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      title TEXT NOT NULL,
      document_url TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_by INTEGER NOT NULL REFERENCES users(id),
      created_by_email TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS machine_photos (
      id INTEGER PRIMARY KEY,
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      captured_at TEXT NOT NULL,
      occasion TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      file_name TEXT NOT NULL,
      photo_data BLOB NOT NULL,
      photo_type TEXT NOT NULL,
      uploaded_by INTEGER NOT NULL REFERENCES users(id),
      uploaded_by_email TEXT NOT NULL,
      uploaded_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS machine_photos_item_date
      ON machine_photos (item_id, captured_at DESC, id DESC);
    CREATE TABLE IF NOT EXISTS vehicle_categories (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      parent_id INTEGER REFERENCES vehicle_categories(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS vehicle_categories_parent_name
      ON vehicle_categories (COALESCE(parent_id, 0), name COLLATE NOCASE);
    CREATE TABLE IF NOT EXISTS vehicles (
      id INTEGER PRIMARY KEY,
      category_id INTEGER NOT NULL REFERENCES vehicle_categories(id) ON DELETE RESTRICT,
      name TEXT NOT NULL,
      vehicle_number TEXT NOT NULL DEFAULT '',
      license_plate TEXT NOT NULL DEFAULT '',
      vin TEXT NOT NULL DEFAULT '',
      manufacturer TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      purpose TEXT NOT NULL DEFAULT '',
      color TEXT NOT NULL DEFAULT '',
      first_registration_year INTEGER,
      fuel_type TEXT NOT NULL DEFAULT '',
      tank_capacity_liters REAL,
      operating_hours REAL NOT NULL DEFAULT 0 CHECK (operating_hours >= 0),
      mileage_km REAL NOT NULL DEFAULT 0 CHECK (mileage_km >= 0),
      status TEXT NOT NULL DEFAULT 'einsatzbereit',
      next_inspection_date TEXT NOT NULL DEFAULT '',
      next_service_date TEXT NOT NULL DEFAULT '',
      responsible_person TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      insurance_name TEXT NOT NULL DEFAULT '',
      insurance_number TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      photo_data BLOB,
      photo_type TEXT,
      photo_updated_at TEXT,
      created_by INTEGER NOT NULL REFERENCES users(id),
      created_by_email TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS vehicles_category_name ON vehicles (category_id, name);
    CREATE TABLE IF NOT EXISTS vehicle_accessories (
      vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
      inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      note TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (vehicle_id, inventory_item_id)
    );
    CREATE TABLE IF NOT EXISTS vehicle_documents (
      id INTEGER PRIMARY KEY,
      vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
      document_type TEXT NOT NULL,
      title TEXT NOT NULL,
      document_date TEXT NOT NULL DEFAULT '',
      occasion TEXT NOT NULL DEFAULT '',
      file_name TEXT NOT NULL,
      file_data BLOB NOT NULL,
      created_by INTEGER NOT NULL REFERENCES users(id),
      created_by_email TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS vehicle_documents_vehicle_date
      ON vehicle_documents (vehicle_id, document_date DESC, id DESC);
    CREATE TABLE IF NOT EXISTS vehicle_service_records (
      id INTEGER PRIMARY KEY,
      vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
      service_date TEXT NOT NULL,
      service_type TEXT NOT NULL,
      operating_hours REAL,
      description TEXT NOT NULL DEFAULT '',
      provider TEXT NOT NULL DEFAULT '',
      cost_cents INTEGER,
      created_by INTEGER NOT NULL REFERENCES users(id),
      created_by_email TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS vehicle_service_vehicle_date
      ON vehicle_service_records (vehicle_id, service_date DESC, id DESC);
    CREATE TABLE IF NOT EXISTS vehicle_status_updates (
      id INTEGER PRIMARY KEY,
      vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
      recorded_at TEXT NOT NULL,
      occasion TEXT NOT NULL,
      mileage_km REAL,
      operating_hours REAL,
      status TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      parts TEXT NOT NULL DEFAULT '',
      responsible_person TEXT NOT NULL DEFAULT '',
      created_by INTEGER NOT NULL REFERENCES users(id),
      created_by_email TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS vehicle_status_updates_vehicle_date
      ON vehicle_status_updates (vehicle_id, recorded_at DESC, id DESC);
    CREATE TABLE IF NOT EXISTS vehicle_update_photos (
      id INTEGER PRIMARY KEY,
      update_id INTEGER NOT NULL REFERENCES vehicle_status_updates(id) ON DELETE CASCADE,
      vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
      file_name TEXT NOT NULL,
      photo_data BLOB NOT NULL,
      photo_type TEXT NOT NULL,
      uploaded_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS machine_loans (
      id INTEGER PRIMARY KEY,
      item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      borrower TEXT NOT NULL,
      borrowed_at TEXT NOT NULL,
      due_at TEXT,
      returned_at TEXT,
      note TEXT NOT NULL DEFAULT '',
      created_by INTEGER NOT NULL REFERENCES users(id),
      created_by_email TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  const userColumns = database.prepare("PRAGMA table_info(users)").all()
    .map((column) => column.name);
  if (!userColumns.includes("permissions")) {
    database.exec(`ALTER TABLE users ADD COLUMN permissions TEXT NOT NULL DEFAULT '["bookings","inventory","vehicles","purchases"]'`);
  }
  if (!userColumns.includes("must_change_password")) {
    database.exec("ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0");
  }
  const guestAccountColumns = database.prepare("PRAGMA table_info(guest_accounts)").all()
    .map((column) => column.name);
  if (!guestAccountColumns.includes("must_change_password")) {
    database.exec("ALTER TABLE guest_accounts ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0");
  }
  const guestNewsColumns = database.prepare("PRAGMA table_info(guest_news)").all()
    .map((column) => column.name);
  if (!guestNewsColumns.includes("public_event")) {
    database.exec("ALTER TABLE guest_news ADD COLUMN public_event INTEGER NOT NULL DEFAULT 0 CHECK (public_event IN (0, 1))");
  }
  if (!guestNewsColumns.includes("image_url")) {
    database.exec("ALTER TABLE guest_news ADD COLUMN image_url TEXT NOT NULL DEFAULT ''");
  }
  const handoverColumns = database.prepare("PRAGMA table_info(facility_handovers)").all()
    .map((column) => column.name);
  if (!handoverColumns.includes("key_recipient_name")) {
    database.exec("ALTER TABLE facility_handovers ADD COLUMN key_recipient_name TEXT NOT NULL DEFAULT ''");
  }
  if (!handoverColumns.includes("recipient_id_checked")) {
    database.exec("ALTER TABLE facility_handovers ADD COLUMN recipient_id_checked INTEGER NOT NULL DEFAULT 0");
  }
  const categorySeedTime = new Date().toISOString();
  const insertMenuSubcategory = database.prepare(`
    INSERT OR IGNORE INTO menu_subcategories (category, name, created_at, updated_at)
    VALUES (?, ?, ?, ?)
  `);
  for (const [category, names] of Object.entries(MENU_SUBCATEGORY_DEFAULTS)) {
    for (const name of names) {
      insertMenuSubcategory.run(category, name, categorySeedTime, categorySeedTime);
    }
  }
  const bookingColumns = database.prepare("PRAGMA table_info(bookings)").all()
    .map((column) => column.name);
  if (!bookingColumns.includes("offer_detail")) {
    database.exec("ALTER TABLE bookings ADD COLUMN offer_detail TEXT NOT NULL DEFAULT ''");
  }
  if (!bookingColumns.includes("facility_id")) {
    database.exec("ALTER TABLE bookings ADD COLUMN facility_id INTEGER REFERENCES facilities(id) ON DELETE SET NULL");
  }
  const facilityColumns = database.prepare("PRAGMA table_info(facilities)").all()
    .map((column) => column.name);
  const additionalFacilityColumns = {
    group_name: "TEXT NOT NULL DEFAULT ''",
    price_cents: "INTEGER CHECK (price_cents IS NULL OR price_cents >= 0)",
    price_period: "TEXT NOT NULL DEFAULT ''",
    public_details: "TEXT NOT NULL DEFAULT ''",
    amenities: "TEXT NOT NULL DEFAULT ''",
    public_rules: "TEXT NOT NULL DEFAULT ''"
  };
  const addedFacilityColumns = new Set();
  for (const [column, definition] of Object.entries(additionalFacilityColumns)) {
    if (!facilityColumns.includes(column)) {
      database.exec(`ALTER TABLE facilities ADD COLUMN ${column} ${definition}`);
      addedFacilityColumns.add(column);
    }
  }
  database.exec("CREATE INDEX IF NOT EXISTS bookings_facility_date_status ON bookings (facility_id, requested_date, status)");
  if (!bookingColumns.includes("menu_items")) {
    database.exec("ALTER TABLE bookings ADD COLUMN menu_items TEXT NOT NULL DEFAULT '[]'");
  }
  if (database.prepare("SELECT COUNT(*) AS count FROM facilities").get().count === 0) {
    const facilitySeedTime = new Date().toISOString();
    const seedFacility = database.prepare(`
      INSERT INTO facilities (
        name, group_name, capacity, notes, price_cents, price_period, public_details,
        amenities, public_rules, active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', 1, ?, ?)
    `);
    for (const facility of DEFAULT_FACILITIES) {
      seedFacility.run(
        facility.name,
        facility.name,
        facility.capacity,
        facility.notes,
        facility.priceCents,
        facility.pricePeriod,
        facility.publicDetails,
        facility.amenities.join("\n"),
        facilitySeedTime,
        facilitySeedTime
      );
    }
  } else {
    if (addedFacilityColumns.has("group_name")) {
      database.exec("UPDATE facilities SET group_name = name WHERE group_name = ''");
    }
    const updateFacilityDefaults = [];
    if (addedFacilityColumns.has("price_cents")) updateFacilityDefaults.push("price_cents = ?");
    if (addedFacilityColumns.has("price_period")) updateFacilityDefaults.push("price_period = ?");
    if (addedFacilityColumns.has("public_details")) updateFacilityDefaults.push("public_details = ?");
    if (addedFacilityColumns.has("amenities")) updateFacilityDefaults.push("amenities = ?");
    if (updateFacilityDefaults.length) {
      const updateFacilityDetails = database.prepare(`
        UPDATE facilities SET ${updateFacilityDefaults.join(", ")} WHERE name = ? COLLATE NOCASE
      `);
      for (const facility of DEFAULT_FACILITIES) {
        const values = [];
        if (addedFacilityColumns.has("price_cents")) values.push(facility.priceCents);
        if (addedFacilityColumns.has("price_period")) values.push(facility.pricePeriod);
        if (addedFacilityColumns.has("public_details")) values.push(facility.publicDetails);
        if (addedFacilityColumns.has("amenities")) values.push(facility.amenities.join("\n"));
        values.push(facility.name);
        updateFacilityDetails.run(...values);
      }
    }
  }
  if (addedFacilityColumns.has("group_name")) {
    const updateFacilityGroup = database.prepare(`
      UPDATE facilities SET group_name = ? WHERE name = ? COLLATE NOCASE
    `);
    for (const facility of DEFAULT_FACILITIES) {
      updateFacilityGroup.run(facility.name, facility.name);
    }
  }
  const menuColumns = database.prepare("PRAGMA table_info(menu_items)").all()
    .map((column) => column.name);
  if (!menuColumns.includes("sales_options")) {
    database.exec("ALTER TABLE menu_items ADD COLUMN sales_options TEXT NOT NULL DEFAULT '[]'");
  }
  const additionalMenuColumns = {
    supplier_url: "TEXT NOT NULL DEFAULT ''",
    supplier_price_cents: "INTEGER",
    requires_sale_price: "INTEGER NOT NULL DEFAULT 0",
    supplier_previous_price_cents: "INTEGER",
    supplier_checked_at: "TEXT",
    supplier_status: "TEXT NOT NULL DEFAULT ''",
    supplier_error: "TEXT NOT NULL DEFAULT ''",
    image_url: "TEXT NOT NULL DEFAULT ''",
    ingredients: "TEXT NOT NULL DEFAULT ''",
    allergens: "TEXT NOT NULL DEFAULT ''",
    additives: "TEXT NOT NULL DEFAULT ''",
    nutrition: "TEXT NOT NULL DEFAULT ''"
  };
  for (const [column, definition] of Object.entries(additionalMenuColumns)) {
    if (!menuColumns.includes(column)) {
      database.exec(`ALTER TABLE menu_items ADD COLUMN ${column} ${definition}`);
    }
  }
  if (!menuColumns.includes("subcategory_id")) {
    database.exec("ALTER TABLE menu_items ADD COLUMN subcategory_id INTEGER REFERENCES menu_subcategories(id) ON DELETE SET NULL");
  }
  const purchaseRequestColumns = database.prepare("PRAGMA table_info(purchase_requests)").all()
    .map((column) => column.name);
  if (!purchaseRequestColumns.includes("subcategory")) {
    database.exec("ALTER TABLE purchase_requests ADD COLUMN subcategory TEXT NOT NULL DEFAULT ''");
  }
  const vehicleColumns = database.prepare("PRAGMA table_info(vehicles)").all()
    .map((column) => column.name);
  if (!vehicleColumns.includes("mileage_km")) {
    database.exec("ALTER TABLE vehicles ADD COLUMN mileage_km REAL NOT NULL DEFAULT 0 CHECK (mileage_km >= 0)");
  }
  const inventoryColumns = database.prepare("PRAGMA table_info(inventory_items)").all()
    .map((column) => column.name);
  const additionalInventoryColumns = {
    article_number: "TEXT NOT NULL DEFAULT ''",
    manufacturer: "TEXT NOT NULL DEFAULT ''",
    model: "TEXT NOT NULL DEFAULT ''",
    serial_number: "TEXT NOT NULL DEFAULT ''",
    equipment_category_id: "INTEGER REFERENCES equipment_categories(id) ON DELETE SET NULL",
    location: "TEXT NOT NULL DEFAULT ''",
    purchase_date: "TEXT NOT NULL DEFAULT ''",
    purchase_price_cents: "INTEGER",
    maintenance_date: "TEXT NOT NULL DEFAULT ''",
    supplier: "TEXT NOT NULL DEFAULT ''",
    notes: "TEXT NOT NULL DEFAULT ''",
    machine_status: "TEXT NOT NULL DEFAULT 'einsatzbereit'",
    responsible_person: "TEXT NOT NULL DEFAULT ''",
    inspection_date: "TEXT NOT NULL DEFAULT ''",
    cost_center: "TEXT NOT NULL DEFAULT ''",
    insurance_name: "TEXT NOT NULL DEFAULT ''",
    insurance_number: "TEXT NOT NULL DEFAULT ''",
    spare_parts: "TEXT NOT NULL DEFAULT ''",
    qr_code_token: "TEXT NOT NULL DEFAULT ''"
  };
  for (const [column, definition] of Object.entries(additionalInventoryColumns)) {
    if (!inventoryColumns.includes(column)) {
      database.exec(`ALTER TABLE inventory_items ADD COLUMN ${column} ${definition}`);
    }
  }
  const equipmentCategorySeedTime = new Date().toISOString();
  const insertEquipmentCategory = database.prepare(`
    INSERT OR IGNORE INTO equipment_categories (name, parent_id, created_at, updated_at)
    VALUES (?, ?, ?, ?)
  `);
  insertEquipmentCategory.run("Maschinen/Geräte", null, equipmentCategorySeedTime, equipmentCategorySeedTime);
  const equipmentCategoryRoot = database.prepare(`
    SELECT id FROM equipment_categories
    WHERE parent_id IS NULL AND name = 'Maschinen/Geräte' COLLATE NOCASE
  `).get();
  const equipmentCategoryGroups = [
    ["Forstpflege", ["Motorsägen", "Häcksler"]],
    ["Grünpflege", ["Mäher", "Trimmer"]],
    ["Reinigung", ["Hochdruckreiniger", "Sauger"]],
    ["Versorgung", ["Stromerzeuger", "Pumpen"]],
    ["Werkstatt", ["Messgeräte", "Schweißtechnik"]]
  ];
  for (const [groupName, children] of equipmentCategoryGroups) {
    insertEquipmentCategory.run(groupName, equipmentCategoryRoot.id, equipmentCategorySeedTime, equipmentCategorySeedTime);
    const group = database.prepare(`
      SELECT id FROM equipment_categories
      WHERE parent_id = ? AND name = ? COLLATE NOCASE
    `).get(equipmentCategoryRoot.id, groupName);
    for (const childName of children) {
      insertEquipmentCategory.run(childName, group.id, equipmentCategorySeedTime, equipmentCategorySeedTime);
    }
  }
  const equipmentCategoryRootId = Number(equipmentCategoryRoot.id);
  function isEquipmentCategoryInTree(categoryId) {
    let current = database.prepare(`
      SELECT id, parent_id FROM equipment_categories WHERE id = ?
    `).get(categoryId);
    while (current) {
      if (Number(current.id) === equipmentCategoryRootId) return true;
      current = current.parent_id === null
        ? null
        : database.prepare(`
          SELECT id, parent_id FROM equipment_categories WHERE id = ?
        `).get(current.parent_id);
    }
    return false;
  }
  const vehicleCategorySeedTime = new Date().toISOString();
  const insertVehicleCategory = database.prepare(`
    INSERT OR IGNORE INTO vehicle_categories (name, parent_id, created_at, updated_at)
    VALUES (?, ?, ?, ?)
  `);
  insertVehicleCategory.run("Fahrzeuge", null, vehicleCategorySeedTime, vehicleCategorySeedTime);
  const vehicleRoot = database.prepare(`
    SELECT id FROM vehicle_categories WHERE parent_id IS NULL AND name = 'Fahrzeuge'
  `).get();
  for (const name of ["PKW", "Transporter", "Traktoren", "Anhänger", "Arbeitsmaschinen"]) {
    insertVehicleCategory.run(name, vehicleRoot.id, vehicleCategorySeedTime, vehicleCategorySeedTime);
  }
  database.exec(`
    UPDATE menu_items SET category = 'Getränke' WHERE category = 'Getränk';
    UPDATE menu_items SET category = 'Snacks' WHERE category = 'Snack';
    UPDATE purchase_requests SET category = 'Getränke' WHERE category = 'Getränk';
    UPDATE purchase_requests SET category = 'Snacks' WHERE category = 'Snack';
  `);

  const sessions = new Map();
  const guestSessions = new Map();
  const attempts = new Map();
  let setupToken = options.setupToken || randomBytes(24).toString("hex");

  function getUserCount() {
    return database.prepare("SELECT COUNT(*) AS count FROM users").get().count;
  }

  function sendJson(response, status, value, extraHeaders = {}) {
    response.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders
    });
    response.end(JSON.stringify(value));
  }

  function sendPage(response, fileName) {
    const body = fs.readFileSync(path.join(ROOT, fileName));
    response.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store"
    });
    response.end(body);
  }

  async function readJson(request, maxBytes = MAX_BODY_BYTES) {
    if (!String(request.headers["content-type"] || "").includes("application/json")) {
      const error = new Error("Bitte sende die Daten im JSON-Format.");
      error.statusCode = 415;
      throw error;
    }

    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > maxBytes) {
        const error = new Error("Die Anfrage ist zu groß.");
        error.statusCode = 413;
        throw error;
      }
      chunks.push(chunk);
    }

    try {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        const error = new Error("Die Anfrage enthält ungültige Daten.");
        error.statusCode = 400;
        throw error;
      }
      request.auditFields = Object.keys(body)
        .filter((key) => /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(key) &&
          !/(password|token|email|phone|name|address|note|description|data|photo)/i.test(key))
        .sort();
      return body;
    } catch {
      const error = new Error("Die Anfrage enthält ungültige Daten.");
      error.statusCode = 400;
      throw error;
    }
  }

  function requestAllowed(request) {
    const origin = request.headers.origin;
    if (!origin) return true;

    try {
      const parsed = new URL(origin);
      return parsed.host === request.headers.host &&
        (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
    } catch {
      return false;
    }
  }

  function getSession(request) {
    const cookie = String(request.headers.cookie || "")
      .split(";")
      .map((item) => item.trim())
      .find((item) => item.startsWith("booking_session="));
    if (!cookie) return null;

    const token = cookie.slice("booking_session=".length);
    const session = sessions.get(token);
    if (!session) return null;
    if (session.expiresAt <= Date.now()) {
      sessions.delete(token);
      return null;
    }
    return { token, ...session };
  }

  function getGuestSession(request) {
    const cookie = String(request.headers.cookie || "")
      .split(";")
      .map((item) => item.trim())
      .find((item) => item.startsWith("guest_session="));
    if (!cookie) return null;

    const token = cookie.slice("guest_session=".length);
    const session = guestSessions.get(token);
    if (!session) return null;
    if (session.expiresAt <= Date.now()) {
      guestSessions.delete(token);
      return null;
    }
    return { token, ...session };
  }

  function requireGuest(request, response, { allowChildMode = false } = {}) {
    const session = getGuestSession(request);
    if (!session) {
      sendJson(response, 401, { error: "Bitte melde dich mit deinem Familienkonto an." });
      return null;
    }
    const pathname = new URL(request.url, `http://${request.headers.host || "127.0.0.1"}`).pathname;
    if (session.mustChangePassword && pathname !== "/api/guest/change-password") {
      sendJson(response, 403, { error: "Bitte ändere zuerst dein temporäres Passwort." });
      return null;
    }
    if (session.childMode && !allowChildMode && pathname !== "/api/guest/child-mode/unlock") {
      sendJson(response, 403, { error: "Bitte entsperre zuerst das Familienkonto." });
      return null;
    }
    return session;
  }

  function requireUser(request, response, adminOnly = false) {
    const session = getSession(request);
    if (!session) {
      sendJson(response, 401, { error: "Bitte melde dich zuerst an." });
      return null;
    }
    const pathname = new URL(request.url, `http://${request.headers.host || "127.0.0.1"}`).pathname;
    if (session.mustChangePassword && pathname !== "/api/change-password") {
      sendJson(response, 403, { error: "Bitte ändere zuerst dein temporäres Passwort." });
      return null;
    }
    if (session.role !== "admin") {
      const permission = pathname.startsWith("/api/bookings") ? "bookings"
        : /^\/api\/vehicles(?:\/|$)/.test(pathname) ? "vehicles"
          : /^\/api\/(?:inventory|equipment|loans|machine-defects)(?:\/|$)/.test(pathname) ? "inventory"
            : /^\/api\/(?:purchases|purchase-requests)(?:\/|$)/.test(pathname) ? "purchases"
              : null;
      if (permission && !(session.permissions || STAFF_PERMISSIONS).includes(permission)) {
        sendJson(response, 403, { error: "Du hast keine Berechtigung für diesen Bereich." });
        return null;
      }
    }
    if (adminOnly && session.role !== "admin") {
      sendJson(response, 403, { error: "Diese Aktion ist nur für Admins erlaubt." });
      return null;
    }
    return session;
  }

  function isRateLimited(key, limit, windowMs) {
    const now = Date.now();
    const entry = attempts.get(key);
    if (!entry || entry.expiresAt <= now) {
      attempts.set(key, { count: 1, expiresAt: now + windowMs });
      return false;
    }
    if (entry.count >= limit) return true;
    entry.count += 1;
    return false;
  }

  function createBackup() {
    fs.mkdirSync(backupDirectory, { recursive: true });
    const fileName = `bookings-${new Date().toISOString().replace(/[:.]/g, "-")}.sqlite`;
    const backupPath = path.join(backupDirectory, fileName);
    database.exec(`VACUUM INTO '${backupPath.replace(/'/g, "''")}'`);
    const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
    for (const entry of fs.readdirSync(backupDirectory, { withFileTypes: true })) {
      if (!entry.isFile() || !/^bookings-.*\.sqlite$/.test(entry.name)) continue;
      const entryPath = path.join(backupDirectory, entry.name);
      if (fs.statSync(entryPath).mtimeMs < cutoff) fs.unlinkSync(entryPath);
    }
    return { fileName, createdAt: new Date().toISOString(), sizeBytes: fs.statSync(backupPath).size };
  }

  function createBackupIfDue() {
    const today = new Date().toISOString().slice(0, 10);
    if (fs.existsSync(backupDirectory) &&
        fs.readdirSync(backupDirectory).some((name) =>
          /^bookings-.*\.sqlite$/.test(name) &&
          fs.statSync(path.join(backupDirectory, name)).mtime.toISOString().slice(0, 10) === today)) {
      return null;
    }
    return createBackup();
  }

  function recordAudit(request, response, pathname) {
    if (!["POST", "PATCH", "PUT", "DELETE"].includes(request.method) ||
        !pathname.startsWith("/api/") ||
        pathname.startsWith("/api/guest/quiz-results") ||
        response.statusCode >= 400 ||
        ["/api/login", "/api/logout", "/api/setup"].includes(pathname)) return;
    const session = getSession(request);
    if (!session) return;
    const segments = pathname.split("/").filter(Boolean);
    const entity = segments[1] || "api";
    const id = segments.find((segment) => /^\d+$/.test(segment) || /^[0-9a-f-]{20,}$/i.test(segment)) || "";
    database.prepare(`
      INSERT INTO audit_log
        (actor_user_id, actor_email, action, entity, entity_id, changed_fields, response_status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      session.userId,
      session.email,
      request.method,
      entity,
      id,
      JSON.stringify(request.auditFields || []),
      response.statusCode || 200,
      new Date().toISOString()
    );
  }

  function serializeBooking(row) {
    return {
      ...row,
      food_items: JSON.parse(row.food_items),
      menu_items: JSON.parse(row.menu_items),
      accessibility_items: JSON.parse(row.accessibility_items)
    };
  }

  function serializeMenuItem(row) {
    const storedOptions = JSON.parse(row.sales_options || "[]");
    const salesOptions = storedOptions.length > 0
      ? storedOptions
      : [{
        id: `legacy-${row.id}`,
        label: "Einzel",
        package_units: 1,
        price_cents: row.price_cents,
        deposit_cents: 0,
        discount_min_quantity: 0,
        discount_percent: 0
      }];
    return {
      ...row,
      subcategory: row.subcategory || row.subcategory_name || "",
      active: Boolean(row.active),
      requires_sale_price: Boolean(row.requires_sale_price),
      variants: salesOptions
    };
  }

  function parseMenuSelection(items) {
    if (!Array.isArray(items) || items.length > 30) return null;
    const requested = new Map();
    for (const item of items) {
      if (!item || !Number.isInteger(item.id) ||
          typeof item.variantId !== "string" || item.variantId.length > 80 ||
          !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100 ||
          requested.has(item.id)) return null;
      requested.set(item.id, { variantId: item.variantId, quantity: item.quantity });
    }
    return requested;
  }

  function createMenuSnapshot(requested) {
    if (requested.size === 0) return { items: [] };
    const placeholders = [...requested.keys()].map(() => "?").join(", ");
    const approvedItems = database.prepare(`
      SELECT menu_items.id, menu_items.category,
        menu_subcategories.name AS subcategory,
        menu_items.name, menu_items.size, menu_items.price_cents, menu_items.sales_options
      FROM menu_items
      LEFT JOIN menu_subcategories ON menu_subcategories.id = menu_items.subcategory_id
      WHERE menu_items.active = 1 AND menu_items.requires_sale_price = 0
        AND menu_items.id IN (${placeholders})
    `).all(...requested.keys());
    if (approvedItems.length !== requested.size) {
      return { error: "Ein ausgewählter Artikel ist nicht mehr verfügbar. Bitte lade die Seite neu." };
    }
    const items = [];
    for (const item of approvedItems) {
      const selection = requested.get(item.id);
      const variant = serializeMenuItem(item).variants.find((option) => option.id === selection.variantId);
      if (!variant) {
        return { error: "Ein ausgewähltes Verkaufsformat ist nicht mehr verfügbar. Bitte lade die Seite neu." };
      }
      const quantity = selection.quantity;
      const discountPercent = variant.discount_min_quantity > 0 &&
        quantity >= variant.discount_min_quantity ? variant.discount_percent : 0;
      const subtotalCents = Math.round(variant.price_cents * quantity * (100 - discountPercent) / 100);
      const depositTotalCents = variant.deposit_cents * quantity;
      items.push({
        id: item.id, variant_id: variant.id, category: item.category,
        subcategory: item.subcategory || "", name: item.name, size: item.size,
        variant_label: variant.label, package_units: variant.package_units,
        unit_price_cents: variant.price_cents, discount_percent: discountPercent,
        subtotal_cents: subtotalCents, deposit_per_unit_cents: variant.deposit_cents,
        deposit_total_cents: depositTotalCents, quantity,
        total_cents: subtotalCents + depositTotalCents
      });
    }
    return { items };
  }

  function serializeCateringRequest(row) {
    return {
      id: row.id, bookingId: row.booking_id, status: row.status,
      items: JSON.parse(row.menu_items), notes: row.notes,
      createdAt: row.created_at, updatedAt: row.updated_at
    };
  }

  function serializePublicMenuItem(row) {
    const item = serializeMenuItem(row);
    return {
      id: item.id,
      category: item.category,
      subcategory_id: item.subcategory_id,
      subcategory: item.subcategory,
      name: item.name,
      size: item.size,
      variants: item.variants,
      image_url: item.image_url,
      supplier_url: item.supplier_url,
      ingredients: item.ingredients,
      allergens: item.allergens,
      additives: item.additives,
      nutrition: item.nutrition
    };
  }

  function validateMenuItem(body) {
    const category = cleanText(body.category, 30);
    const subcategoryId = body.subcategoryId === "" || body.subcategoryId === undefined
      ? null
      : body.subcategoryId;
    const name = cleanText(body.name, 100);
    const size = cleanText(body.size || "", 50);
    const active = body.active;
    if (!category || !MENU_CATEGORIES.has(category) || !name || name.length < 2 ||
        size === null || typeof active !== "boolean" ||
        !Array.isArray(body.variants) || body.variants.length < 1 || body.variants.length > 10) {
      return null;
    }
    if (!Number.isInteger(subcategoryId) ||
        !database.prepare(`
          SELECT 1 FROM menu_subcategories WHERE id = ? AND category = ?
        `).get(subcategoryId, category)) {
      return null;
    }

    const usedIds = new Set();
    const variants = [];
    for (const variant of body.variants) {
      if (!variant || typeof variant !== "object") return null;
      const label = cleanText(variant.label, 60);
      const id = cleanText(variant.id || "", 80) || randomUUID();
      const packageUnits = variant.packageUnits;
      const priceCents = variant.priceCents;
      const depositCents = variant.depositCents;
      const discountMinQuantity = variant.discountMinQuantity;
      const discountPercent = variant.discountPercent;
      if (!label || label.length < 1 || usedIds.has(id) ||
          !Number.isInteger(packageUnits) || packageUnits < 1 || packageUnits > 1000 ||
          !Number.isInteger(priceCents) || priceCents < 0 || priceCents > 100000 ||
          !Number.isInteger(depositCents) || depositCents < 0 || depositCents > 100000 ||
          !Number.isInteger(discountMinQuantity) || discountMinQuantity < 0 || discountMinQuantity > 1000 ||
          !Number.isInteger(discountPercent) || discountPercent < 0 || discountPercent > 100 ||
          ((discountMinQuantity === 0) !== (discountPercent === 0))) {
        return null;
      }
      usedIds.add(id);
      variants.push({
        id,
        label,
        package_units: packageUnits,
        price_cents: priceCents,
        deposit_cents: depositCents,
        discount_min_quantity: discountMinQuantity,
        discount_percent: discountPercent
      });
    }

    const supplierUrlValue = cleanText(body.supplierUrl || "", 1000);
    const imageUrl = cleanText(body.imageUrl || "", 1000);
    const ingredients = cleanText(body.ingredients || "", 2000);
    const allergens = cleanText(body.allergens || "", 1000);
    const additives = cleanText(body.additives || "", 1000);
    const nutrition = cleanText(body.nutrition || "", 2000);
    const supplierUrl = supplierUrlValue === "" ? "" : validSupplierUrl(supplierUrlValue);
    if (supplierUrlValue === null || supplierUrl === null ||
        imageUrl === null || (imageUrl && !isAllowedSupplierImage(imageUrl)) ||
        ingredients === null || allergens === null || additives === null || nutrition === null) {
      return null;
    }

    return {
      category, subcategory_id: subcategoryId, name, size, active, variants,
      supplier_url: supplierUrl,
      image_url: imageUrl,
      ingredients,
      allergens,
      additives,
      nutrition
    };
  }

  async function fetchSupplierPage(initialUrl, validateUrl, maxBytes, invalidUrlMessage, sizeErrorMessage) {
    let target = validateUrl(initialUrl);
    if (!target) throw new Error(invalidUrlMessage);
    for (let redirects = 0; redirects <= 3; redirects += 1) {
      const response = await supplierFetch(target, {
        redirect: "manual",
        headers: { Accept: "text/html" },
        signal: AbortSignal.timeout(12000)
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location || redirects === 3) throw new Error("Zu viele oder ungültige Weiterleitungen der Produktseite.");
        target = validateUrl(new URL(location, target).href);
        if (!target) throw new Error("Die Weiterleitung führt außerhalb des freigegebenen Hofladen-Servers.");
        continue;
      }
      if (!response.ok) throw new Error(`Die Lieferantenseite antwortet mit HTTP ${response.status}.`);
      const contentType = response.headers.get("content-type") || "";
      if (!contentType.toLowerCase().includes("text/html")) {
        throw new Error("Die Lieferantenquelle hat keine HTML-Seite geliefert.");
      }
      const html = await response.text();
      if (Buffer.byteLength(html, "utf8") > maxBytes) {
        throw new Error(sizeErrorMessage);
      }
      return html;
    }
    throw new Error("Die Lieferantenseite konnte nicht geladen werden.");
  }

  async function fetchSupplierProductPage(initialUrl) {
    return fetchSupplierPage(
      initialUrl,
      validSupplierUrl,
      MAX_SUPPLIER_PAGE_BYTES,
      "Die Lieferanten-URL muss eine HTTPS-Produktseite des Hofladens sein.",
      "Die Produktseite ist größer als zulässig."
    );
  }

  async function fetchSupplierWaterCatalogPage() {
    return fetchSupplierPage(
      SUPPLIER_WATER_CATALOG_URL,
      validSupplierWaterCatalogUrl,
      MAX_SUPPLIER_CATALOG_BYTES,
      "Die feste Wasser-Produktliste ist keine gültige HTTPS-Seite des Hofladens.",
      "Die Wasser-Produktliste ist größer als zulässig."
    );
  }

  function recordSupplierProduct(item, product, now = new Date().toISOString()) {
    const changed = item.supplier_price_cents !== null &&
      item.supplier_price_cents !== undefined &&
      item.supplier_price_cents !== product.priceCents;
    const needsReview = changed || item.supplier_status === "Änderung prüfen";
    database.prepare(`
      UPDATE menu_items
      SET name = CASE WHEN ? = 1 THEN ? ELSE name END,
          size = CASE WHEN ? = 1 THEN ? ELSE size END,
          supplier_previous_price_cents = CASE
            WHEN ? = 1 THEN supplier_price_cents ELSE supplier_previous_price_cents END,
          supplier_price_cents = ?,
          supplier_checked_at = ?,
          supplier_status = ?,
          supplier_error = '',
          image_url = CASE WHEN ? <> '' THEN ? ELSE image_url END,
          ingredients = CASE WHEN ? <> '' THEN ? ELSE ingredients END,
          allergens = CASE WHEN ? <> '' THEN ? ELSE allergens END,
          nutrition = CASE WHEN ? <> '' THEN ? ELSE nutrition END
      WHERE id = ?
    `).run(
      Number(Boolean(product.name)), product.name || "",
      Number(Boolean(product.size)), product.size || "",
      Number(changed),
      product.priceCents,
      now,
      needsReview ? "Änderung prüfen" : "Geprüft",
      product.imageUrl, product.imageUrl,
      product.ingredients, product.ingredients,
      product.allergens, product.allergens,
      product.nutrition, product.nutrition,
      item.id
    );
    return { changed, priceCents: product.priceCents, checkedAt: now };
  }

  async function checkSupplierPrice(itemId) {
    if (checkingSupplierItems.has(itemId)) {
      const error = new Error("Für diesen Artikel läuft bereits eine Quellenprüfung.");
      error.statusCode = 409;
      throw error;
    }
    const item = database.prepare(`
      SELECT id, supplier_url, supplier_price_cents, supplier_status
      FROM menu_items WHERE id = ?
    `).get(itemId);
    if (!item) {
      const error = new Error("Dieser Angebotseintrag wurde nicht gefunden.");
      error.statusCode = 404;
      throw error;
    }
    if (!validSupplierUrl(item.supplier_url)) {
      const error = new Error("Hinterlege zuerst eine gültige HTTPS-Produktseite des Hofladens.");
      error.statusCode = 400;
      throw error;
    }

    checkingSupplierItems.add(itemId);
    try {
      const product = parseSupplierProduct(await fetchSupplierProductPage(item.supplier_url));
      return recordSupplierProduct(item, product);
    } catch (error) {
      const message = cleanText(error.message, 300) || "Unbekannter Fehler bei der Quellenprüfung.";
      database.prepare(`
        UPDATE menu_items
        SET supplier_checked_at = ?,
            supplier_status = CASE
              WHEN supplier_status = 'Änderung prüfen' THEN supplier_status
              ELSE 'Prüfung fehlgeschlagen'
            END,
            supplier_error = ?
        WHERE id = ?
      `).run(new Date().toISOString(), message, itemId);
      throw error;
    } finally {
      checkingSupplierItems.delete(itemId);
    }
  }

  async function checkDueSupplierPrices() {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const items = database.prepare(`
      SELECT id FROM menu_items
      WHERE supplier_url <> '' AND (supplier_checked_at IS NULL OR supplier_checked_at <= ?)
      ORDER BY id
    `).all(cutoff);
    for (const item of items) {
      try {
        await checkSupplierPrice(item.id);
      } catch (error) {
        console.error(`Quellenprüfung für Artikel ${item.id} fehlgeschlagen:`, error.message);
      }
    }
  }

  async function mapWithConcurrency(items, concurrency, callback) {
    const results = new Array(items.length);
    let nextIndex = 0;
    const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (nextIndex < items.length) {
        const index = nextIndex;
        nextIndex += 1;
        results[index] = await callback(items[index]);
      }
    });
    await Promise.all(workers);
    return results;
  }

  function defaultImportedSalesOption(size) {
    const packageUnitsMatch = size.match(/\b(\d+)\s*x\b/i);
    const packageUnits = packageUnitsMatch ? Number(packageUnitsMatch[1]) : 1;
    return {
      id: randomUUID(),
      label: /kiste/i.test(size) ? "Kiste" : "Gebinde",
      package_units: Number.isInteger(packageUnits) && packageUnits > 0 ? packageUnits : 1,
      price_cents: 0,
      deposit_cents: 0,
      discount_min_quantity: 0,
      discount_percent: 0
    };
  }

  async function syncSupplierWaterCatalog(updatedBy) {
    const catalogProducts = parseSupplierWaterCatalog(await fetchSupplierWaterCatalogPage());
    const existingProducts = database.prepare(`
      SELECT id, supplier_url, supplier_price_cents, supplier_previous_price_cents,
        supplier_status FROM menu_items WHERE supplier_url <> ''
    `).all();
    const existingByUrl = new Map(existingProducts.map((item) => [item.supplier_url, item]));
    const matchedItems = catalogProducts
      .map((product) => existingByUrl.get(product.supplier_url))
      .filter(Boolean);
    if (matchedItems.some((item) => checkingSupplierItems.has(item.id))) {
      const error = new Error("Für mindestens einen Wasserartikel läuft bereits eine Quellenprüfung.");
      error.statusCode = 409;
      throw error;
    }

    const waterSubcategory = database.prepare(`
      SELECT id FROM menu_subcategories WHERE category = 'Getränke' AND name = 'Wasser'
    `).get();
    if (!waterSubcategory) {
      const error = new Error("Die Unterkategorie „Getränke → Wasser“ wurde nicht gefunden.");
      error.statusCode = 409;
      throw error;
    }

    for (const item of matchedItems) checkingSupplierItems.add(item.id);
    try {
      const checkedProducts = await mapWithConcurrency(catalogProducts, 4, async (sourceProduct) => {
        try {
          const html = await fetchSupplierProductPage(sourceProduct.supplier_url);
          return {
            ...sourceProduct,
            product: parseSupplierWaterProduct(html),
            error: ""
          };
        } catch (error) {
          return {
            ...sourceProduct,
            product: null,
            error: cleanText(error.message, 300) || "Produktseite konnte nicht geprüft werden."
          };
        }
      });

      let inserted = 0;
      let updated = 0;
      let failed = 0;
      const failures = [];
      const now = new Date().toISOString();
      database.exec("BEGIN");
      try {
        for (const sourceProduct of checkedProducts) {
          const existing = existingByUrl.get(sourceProduct.supplier_url);
          if (existing) {
            if (sourceProduct.product) {
              recordSupplierProduct(existing, sourceProduct.product, now);
            } else {
              database.prepare(`
                UPDATE menu_items
                SET supplier_checked_at = ?,
                    supplier_status = CASE
                      WHEN supplier_status = 'Änderung prüfen' THEN supplier_status
                      ELSE 'Prüfung fehlgeschlagen'
                    END,
                    supplier_error = ?
                WHERE id = ?
              `).run(now, sourceProduct.error, existing.id);
            }
            updated += 1;
          } else {
            const product = sourceProduct.product;
            const itemName = product ? product.name : sourceProduct.name;
            const size = product ? product.size : "";
            const variants = [defaultImportedSalesOption(size)];
            database.prepare(`
              INSERT INTO menu_items (
                category, subcategory_id, name, size, price_cents, sales_options,
                supplier_url, supplier_price_cents, requires_sale_price,
                supplier_checked_at, supplier_status, supplier_error,
                image_url, ingredients, allergens, nutrition, active,
                updated_by, created_at, updated_at
              ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
            `).run(
              "Getränke",
              waterSubcategory.id,
              itemName,
              size,
              JSON.stringify(variants),
              sourceProduct.supplier_url,
              product ? product.priceCents : null,
              now,
              product ? "Geprüft" : "Prüfung fehlgeschlagen",
              sourceProduct.error,
              product ? product.imageUrl : "",
              product ? product.ingredients : "",
              product ? product.allergens : "",
              product ? product.nutrition : "",
              updatedBy,
              now,
              now
            );
            inserted += 1;
          }
          if (!sourceProduct.product) {
            failed += 1;
            failures.push({ name: sourceProduct.name, error: sourceProduct.error });
          }
        }
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }

      return {
        total: checkedProducts.length,
        inserted,
        updated,
        failed,
        failures
      };
    } finally {
      for (const item of matchedItems) checkingSupplierItems.delete(item.id);
    }
  }

  async function handle(request, response) {
    const url = new URL(request.url, `http://${request.headers.host || "127.0.0.1"}`);
    const pathname = url.pathname;
    const method = request.method || "GET";

    if (["POST", "PATCH", "DELETE"].includes(method) && !requestAllowed(request)) {
      sendJson(response, 403, { error: "Ungültige Herkunft der Anfrage." });
      return;
    }

    if (method === "GET" && pathname === "/") {
      sendPage(response, "index.html");
      return;
    }
    if (method === "GET" && pathname === "/familienbuchung") {
      if (!requireGuest(request, response)) return;
      sendPage(response, "index.html");
      return;
    }
    if (method === "GET" && pathname === "/team") {
      sendPage(response, "team.html");
      return;
    }
    if (method === "GET" && pathname === "/gast") {
      sendPage(response, "guests.html");
      return;
    }
    const trackPhotoMatch = pathname.match(/^\/assets\/track-photos\/([a-z]+(?:-[a-z]+)*)\.jpg$/);
    if (method === "GET" && trackPhotoMatch) {
      const photoPath = path.join(ROOT, "assets", "track-photos", `${trackPhotoMatch[1]}.jpg`);
      if (!fs.existsSync(photoPath)) {
        sendJson(response, 404, { error: "Tierfoto nicht gefunden." });
        return;
      }
      const photo = fs.readFileSync(photoPath);
      response.writeHead(200, {
        "Content-Type": "image/jpeg",
        "Cache-Control": "public, max-age=3600"
      });
      response.end(photo);
      return;
    }
    const animalSoundMatch = pathname.match(/^\/assets\/animal-sounds\/([a-z]+)\.wav$/);
    if (method === "GET" && animalSoundMatch) {
      const soundPath = path.join(ROOT, "assets", "animal-sounds", `${animalSoundMatch[1]}.wav`);
      if (!fs.existsSync(soundPath)) {
        sendJson(response, 404, { error: "Tierstimme nicht gefunden." });
        return;
      }
      const sound = fs.readFileSync(soundPath);
      response.writeHead(200, {
        "Content-Type": "audio/wav",
        "Content-Length": sound.length,
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff"
      });
      response.end(sound);
      return;
    }
    if (method === "GET" && pathname === "/setup" && getUserCount() === 0) {
      sendPage(response, "setup.html");
      return;
    }

    if (method === "GET" && pathname === "/api/status") {
      sendJson(response, 200, { setupRequired: getUserCount() === 0 });
      return;
    }

    if (method === "POST" && pathname === "/api/guest/login") {
      const ip = request.socket.remoteAddress || "local";
      if (isRateLimited(`guest-login:${ip}`, 8, 15 * 60 * 1000)) {
        sendJson(response, 429, { error: "Zu viele Anmeldeversuche. Bitte warte 15 Minuten." });
        return;
      }
      const body = await readJson(request);
      const email = cleanText(body.email, 254);
      const password = typeof body.password === "string" ? body.password : "";
      if (password.length > 200) {
        sendJson(response, 400, { error: "Das Passwort ist zu lang." });
        return;
      }
      const account = email
        ? database.prepare("SELECT * FROM guest_accounts WHERE email = ? AND active = 1")
          .get(email.toLowerCase())
        : null;

      let passwordMatches = false;
      if (account) {
        const expected = Buffer.from(account.password_hash, "hex");
        const actual = Buffer.from(
          scryptSync(password, Buffer.from(account.salt, "hex"), 64).toString("hex"),
          "hex"
        );
        passwordMatches = expected.length === actual.length && timingSafeEqual(expected, actual);
      } else {
        scryptSync(password || "invalid-password", Buffer.alloc(16), 64);
      }
      if (!account || !passwordMatches) {
        sendJson(response, 401, { error: "E-Mail-Adresse oder Passwort ist nicht korrekt." });
        return;
      }

      const token = randomBytes(32).toString("hex");
      guestSessions.set(token, {
        accountId: account.id,
        email: account.email,
        displayName: account.display_name,
        mustChangePassword: Boolean(account.must_change_password),
        expiresAt: Date.now() + SESSION_TTL_MS
      });
      sendJson(response, 200, {
        email: account.email,
        displayName: account.display_name,
        mustChangePassword: Boolean(account.must_change_password)
      }, {
        "Set-Cookie": `guest_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_MS / 1000}`
      });
      return;
    }

    if (method === "GET" && pathname === "/api/guest/session") {
      const session = getGuestSession(request);
      if (!session) {
        sendJson(response, 200, { authenticated: false });
        return;
      }
      if (session.childMode) {
        sendJson(response, 200, { authenticated: true, childMode: true });
        return;
      }
      sendJson(response, 200, {
        authenticated: true,
        email: session.email,
        displayName: session.displayName,
        mustChangePassword: Boolean(session.mustChangePassword)
      });
      return;
    }

    if (method === "POST" && pathname === "/api/guest/child-mode") {
      const session = requireGuest(request, response);
      if (!session) return;
      guestSessions.get(session.token).childMode = true;
      sendJson(response, 200, { childMode: true });
      return;
    }

    if (method === "POST" && pathname === "/api/guest/child-mode/unlock") {
      const session = requireGuest(request, response);
      if (!session) return;
      if (!session.childMode) {
        sendJson(response, 409, { error: "Der Kinderbereich ist nicht aktiv." });
        return;
      }
      const ip = request.socket.remoteAddress || "local";
      if (isRateLimited(`guest-child-unlock:${ip}`, 8, 15 * 60 * 1000)) {
        sendJson(response, 429, { error: "Zu viele Versuche. Bitte warte 15 Minuten." });
        return;
      }
      const body = await readJson(request);
      const password = typeof body.password === "string" ? body.password : "";
      if (!password || password.length > 200) {
        sendJson(response, 400, { error: "Bitte gib dein Familienkonto-Passwort ein." });
        return;
      }
      const currentSession = getGuestSession(request);
      if (!currentSession || !currentSession.childMode) {
        sendJson(response, 401, { error: "Die Familiensitzung ist nicht mehr aktiv." });
        return;
      }
      const account = database.prepare(`
        SELECT password_hash, salt FROM guest_accounts WHERE id = ? AND active = 1
      `).get(currentSession.accountId);
      if (!account || !safeEqual(
        hashPassword(password, Buffer.from(account.salt, "hex")).hash,
        account.password_hash
      )) {
        sendJson(response, 401, { error: "Das Passwort ist nicht korrekt." });
        return;
      }
      guestSessions.get(currentSession.token).childMode = false;
      sendJson(response, 200, { childMode: false });
      return;
    }

    if (method === "POST" && pathname === "/api/guest/logout") {
      const session = getGuestSession(request);
      if (session) guestSessions.delete(session.token);
      sendJson(response, 200, { message: "Abgemeldet." }, {
        "Set-Cookie": "guest_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"
      });
      return;
    }

    if (method === "POST" && pathname === "/api/guest/change-password") {
      const session = requireGuest(request, response);
      if (!session) return;
      const body = await readJson(request);
      const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
      const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
      if (!currentPassword || currentPassword.length > 200 ||
          newPassword.length < 12 || newPassword.length > 200 ||
          currentPassword === newPassword) {
        sendJson(response, 400, { error: "Das neue Passwort muss mindestens 12 Zeichen haben und sich vom temporären Passwort unterscheiden." });
        return;
      }
      const account = database.prepare(`
        SELECT id, password_hash, salt FROM guest_accounts WHERE id = ? AND active = 1
      `).get(session.accountId);
      if (!account || !safeEqual(
        hashPassword(currentPassword, Buffer.from(account.salt, "hex")).hash,
        account.password_hash
      )) {
        sendJson(response, 401, { error: "Das aktuelle temporäre Passwort ist nicht korrekt." });
        return;
      }
      const credentials = hashPassword(newPassword);
      database.prepare(`
        UPDATE guest_accounts
        SET password_hash = ?, salt = ?, must_change_password = 0
        WHERE id = ?
      `).run(credentials.hash, credentials.salt, account.id);
      for (const [token, activeSession] of guestSessions.entries()) {
        if (activeSession.accountId === account.id) {
          if (token === session.token) activeSession.mustChangePassword = false;
          else guestSessions.delete(token);
        }
      }
      sendJson(response, 200, { message: "Passwort geändert." });
      return;
    }

    if (method === "POST" && pathname === "/api/guest/quiz-results") {
      const session = requireGuest(request, response, { allowChildMode: true });
      if (!session) return;
      if (!session.childMode) {
        sendJson(response, 403, { error: "Ergebnisse können nur aus dem Kinderbereich gespeichert werden." });
        return;
      }
      const body = await readJson(request);
      const currentSession = getGuestSession(request);
      if (!currentSession || currentSession.token !== session.token ||
          currentSession.mustChangePassword || !currentSession.childMode) {
        sendJson(response, 403, { error: "Der Kinderbereich ist nicht mehr aktiv. Das Ergebnis wurde nicht gespeichert." });
        return;
      }
      const validText = (value, maxLength) => typeof value === "string" &&
        value.length > 0 && value.length <= maxLength && value.trim() === value;
      const validId = typeof body.id === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.id);
      if (!validId || !Number.isInteger(body.part) || body.part < 1 || body.part > 102 ||
          !Array.isArray(body.answers) || body.answers.length !== 12 ||
          body.answers.some((answer) => !answer || typeof answer !== "object" || Array.isArray(answer) ||
            !validText(answer.question, 180) ||
            !Array.isArray(answer.scene) || answer.scene.length > 8 ||
            answer.scene.some((label) => !validText(label, 40)) ||
            !validText(answer.firstAnswer, 40) || !validText(answer.correctAnswer, 40))) {
        sendJson(response, 400, { error: "Das Rätselergebnis enthält ungültige Daten." });
        return;
      }
      const answers = body.answers.map(({ question, scene, firstAnswer, correctAnswer }) => ({
        question, scene, firstAnswer, correctAnswer
      }));
      const serialized = JSON.stringify(answers);
      const score = answers.filter((answer) => answer.firstAnswer === answer.correctAnswer).length;
      const existing = database.prepare(`
        SELECT guest_account_id, part, score, answers FROM guest_quiz_results WHERE id = ?
      `).get(body.id);
      if (existing) {
        if (existing.guest_account_id !== currentSession.accountId ||
            existing.part !== body.part || existing.score !== score || existing.answers !== serialized) {
          sendJson(response, 409, { error: "Dieses Rätselergebnis konnte nicht erneut gespeichert werden." });
          return;
        }
        sendJson(response, 200, { id: body.id, score });
        return;
      }
      database.prepare(`
        INSERT INTO guest_quiz_results (id, guest_account_id, part, score, answers, completed_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(body.id, currentSession.accountId, body.part, score, serialized, new Date().toISOString());
      sendJson(response, 201, { id: body.id, score });
      return;
    }

    if (method === "GET" && pathname === "/api/guest/quiz-results") {
      const session = requireGuest(request, response);
      if (!session) return;
      const rows = database.prepare(`
        SELECT id, part, score, answers, completed_at AS completedAt
        FROM guest_quiz_results WHERE guest_account_id = ?
        ORDER BY completed_at DESC, rowid DESC
      `).all(session.accountId);
      const results = rows.map((row) => ({ ...row, answers: JSON.parse(row.answers) }));
      sendJson(response, 200, { results });
      return;
    }

    if (method === "DELETE" && pathname === "/api/guest/quiz-results") {
      const session = requireGuest(request, response);
      if (!session) return;
      database.prepare("DELETE FROM guest_quiz_results WHERE guest_account_id = ?").run(session.accountId);
      sendJson(response, 200, { message: "Die Waldrätsel-Ergebnisse wurden gelöscht." });
      return;
    }

    const quizResultMatch = pathname.match(/^\/api\/guest\/quiz-results\/([0-9a-f-]{36})$/i);
    if (method === "DELETE" && quizResultMatch) {
      const session = requireGuest(request, response);
      if (!session) return;
      const result = database.prepare(`
        DELETE FROM guest_quiz_results WHERE id = ? AND guest_account_id = ?
      `).run(quizResultMatch[1], session.accountId);
      if (!result.changes) {
        sendJson(response, 404, { error: "Das Rätselergebnis wurde nicht gefunden." });
        return;
      }
      sendJson(response, 200, { message: "Das Rätselergebnis wurde gelöscht." });
      return;
    }

    if (method === "GET" && pathname === "/api/guest/bookings") {
      const session = requireGuest(request, response);
      if (!session) return;
      const rows = database.prepare(`
        SELECT b.id, b.offer, b.offer_detail, b.requested_date, b.facility_id, f.name AS facility_name,
          b.guests, b.food_mode, b.food_items, b.menu_items, b.status,
          gf.place_rating, gf.food_rating, gf.service_rating, gf.overall_rating,
          gf.comment AS feedback_comment, gf.submitted_at AS feedback_submitted_at
        FROM guest_booking_links link
        JOIN bookings b ON b.id = link.booking_id
        LEFT JOIN facilities f ON f.id = b.facility_id
        LEFT JOIN guest_feedback gf ON gf.booking_id = b.id
        WHERE link.guest_account_id = ?
        ORDER BY b.requested_date DESC, b.created_at DESC
      `).all(session.accountId);
      const today = currentBerlinDate();
      const cateringRequests = database.prepare(`
        SELECT * FROM guest_catering_requests WHERE guest_account_id = ?
        ORDER BY created_at DESC
      `).all(session.accountId).map(serializeCateringRequest);
      const bookings = rows.map((row) => {
        const foodItems = JSON.parse(row.food_items);
        const menuItems = JSON.parse(row.menu_items);
        const hasCatering = row.food_mode === "request" &&
          (foodItems.length > 0 || menuItems.length > 0);
        const feedback = row.feedback_submitted_at
          ? {
            placeRating: row.place_rating,
            foodRating: row.food_rating,
            serviceRating: row.service_rating,
            overallRating: row.overall_rating,
            comment: row.feedback_comment,
            submittedAt: row.feedback_submitted_at
          }
          : null;
        return {
          id: row.id,
          offer: row.offer,
          offerDetail: row.offer_detail,
          requestedDate: row.requested_date,
          facilityName: row.facility_name,
          guests: row.guests,
          status: row.status,
          foodItems,
          menuItems,
          hasCatering,
          canRequestCatering: row.status !== "rejected" && row.requested_date >= today,
          cateringRequests: cateringRequests.filter((request) => request.bookingId === row.id),
          canReview: row.status === "confirmed" &&
            row.requested_date <= today && !feedback,
          feedback
        };
      });
      sendJson(response, 200, { bookings, cateringRequestsSupported: true });
      return;
    }

    const guestCateringMatch = pathname.match(
      /^\/api\/guest\/bookings\/([0-9a-f-]{36})\/catering-requests$/i
    );
    if (method === "POST" && guestCateringMatch) {
      const session = requireGuest(request, response);
      if (!session) return;
      const body = await readJson(request);
      const currentSession = getGuestSession(request);
      if (!currentSession || currentSession.token !== session.token ||
          currentSession.mustChangePassword || currentSession.childMode) {
        sendJson(response, 403, { error: "Bitte melde dich erneut im entsperrten Familienkonto an." });
        return;
      }
      const booking = database.prepare(`
        SELECT b.id, b.status, b.requested_date FROM bookings b
        JOIN guest_booking_links link ON link.booking_id = b.id
        WHERE b.id = ? AND link.guest_account_id = ?
      `).get(guestCateringMatch[1], session.accountId);
      if (!booking) {
        sendJson(response, 404, { error: "Diese Buchung wurde nicht gefunden." });
        return;
      }
      const validId = typeof body.id === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.id);
      const selected = parseMenuSelection(body.menuItems);
      const notes = cleanText(body.notes === undefined ? "" : body.notes, 500);
      if (!validId || !selected || selected.size === 0 || notes === null) {
        sendJson(response, 400, { error: "Bitte wähle mindestens einen Artikel und prüfe Mengen und Hinweise." });
        return;
      }
      const requestData = JSON.stringify({
        items: [...selected].sort((a, b) => a[0] - b[0]),
        notes
      });
      const existing = database.prepare("SELECT * FROM guest_catering_requests WHERE id = ?").get(body.id);
      if (existing) {
        if (existing.booking_id !== booking.id || existing.guest_account_id !== session.accountId ||
            existing.request_data !== requestData) {
          sendJson(response, 409, { error: "Diese Anfragekennung wird bereits für eine andere Anfrage verwendet." });
          return;
        }
        sendJson(response, 200, { request: serializeCateringRequest(existing) });
        return;
      }
      if (booking.status === "rejected" || booking.requested_date < currentBerlinDate()) {
        sendJson(response, 409, { error: "Für diese Buchung kann keine zusätzliche Verpflegung mehr angefragt werden." });
        return;
      }
      if (isRateLimited(`guest-catering:${session.accountId}`, 20, 60 * 60 * 1000)) {
        sendJson(response, 429, { error: "Zu viele Verpflegungsanfragen. Bitte versuche es später erneut." });
        return;
      }
      const snapshot = createMenuSnapshot(selected);
      if (snapshot.error) {
        sendJson(response, 400, { error: snapshot.error });
        return;
      }
      const now = new Date().toISOString();
      database.prepare(`
        INSERT INTO guest_catering_requests
          (id, booking_id, guest_account_id, request_data, menu_items, notes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(body.id, booking.id, session.accountId, requestData, JSON.stringify(snapshot.items), notes, now, now);
      const saved = database.prepare("SELECT * FROM guest_catering_requests WHERE id = ?").get(body.id);
      sendJson(response, 201, { request: serializeCateringRequest(saved) });
      return;
    }

    const guestFeedbackMatch = pathname.match(
      /^\/api\/guest\/bookings\/([0-9a-f-]{36})\/feedback$/i
    );
    if (method === "POST" && guestFeedbackMatch) {
      const session = requireGuest(request, response);
      if (!session) return;
      if (isRateLimited(`guest-feedback:${session.accountId}`, 10, 60 * 60 * 1000)) {
        sendJson(response, 429, { error: "Zu viele Bewertungen. Bitte versuche es später erneut." });
        return;
      }
      const booking = database.prepare(`
        SELECT b.id, b.status, b.requested_date, b.food_mode, b.food_items, b.menu_items
        FROM guest_booking_links link
        JOIN bookings b ON b.id = link.booking_id
        WHERE link.guest_account_id = ? AND b.id = ?
      `).get(session.accountId, guestFeedbackMatch[1]);
      if (!booking) {
        sendJson(response, 404, { error: "Diese Buchung gehört nicht zu deinem Familienkonto." });
        return;
      }
      if (booking.status !== "confirmed" || booking.requested_date > currentBerlinDate()) {
        sendJson(response, 409, { error: "Eine Bewertung ist erst nach einem bestätigten Besuch möglich." });
        return;
      }

      const body = await readJson(request);
      const foodItems = JSON.parse(booking.food_items);
      const menuItems = JSON.parse(booking.menu_items);
      const hasCatering = booking.food_mode === "request" &&
        (foodItems.length > 0 || menuItems.length > 0);
      const ratings = [body.placeRating, body.serviceRating, body.overallRating];
      const foodRating = body.foodRating === undefined ? null : body.foodRating;
      const comment = cleanText(body.comment || "", 1000);
      if (ratings.some((rating) => !Number.isInteger(rating) || rating < 1 || rating > 5) ||
          (hasCatering
            ? !Number.isInteger(foodRating) || foodRating < 1 || foodRating > 5
            : foodRating !== null) ||
          comment === null) {
        sendJson(response, 400, { error: "Bitte prüfe die Sternebewertungen und den Kommentar." });
        return;
      }

      const result = database.prepare(`
        INSERT OR IGNORE INTO guest_feedback (
          booking_id, guest_account_id, place_rating, food_rating,
          service_rating, overall_rating, comment, submitted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        booking.id,
        session.accountId,
        body.placeRating,
        foodRating,
        body.serviceRating,
        body.overallRating,
        comment,
        new Date().toISOString()
      );
      if (result.changes === 0) {
        sendJson(response, 409, { error: "Für diesen Besuch wurde bereits Feedback abgegeben." });
        return;
      }
      sendJson(response, 201, { message: "Vielen Dank für deine Rückmeldung." });
      return;
    }

    if (method === "GET" && pathname === "/api/events") {
      const events = database.prepare(`
        SELECT id, title, body, event_date AS eventDate, image_url AS imageUrl
        FROM guest_news
        WHERE category = 'event' AND is_active = 1 AND public_event = 1 AND event_date >= ?
        ORDER BY event_date ASC, id ASC
      `).all(currentBerlinDate());
      sendJson(response, 200, { events });
      return;
    }

    if (method === "GET" && pathname === "/api/guest/news") {
      if (!requireGuest(request, response)) return;
      const news = database.prepare(`
        SELECT id, category, title, body, event_date AS eventDate, created_at AS publishedAt
        FROM guest_news
        WHERE is_active = 1
        ORDER BY CASE WHEN event_date IS NULL THEN 1 ELSE 0 END,
          event_date ASC, created_at DESC
      `).all();
      sendJson(response, 200, { news });
      return;
    }

    if (method === "GET" && pathname === "/api/guest/messages") {
      const session = requireGuest(request, response);
      if (!session) return;
      const messages = database.prepare(`
        SELECT id, category, subject, message, status, created_at AS createdAt,
          updated_at AS updatedAt
        FROM guest_messages
        WHERE guest_account_id = ?
        ORDER BY created_at DESC
      `).all(session.accountId);
      sendJson(response, 200, { messages });
      return;
    }

    if (method === "POST" && pathname === "/api/guest/messages") {
      const session = requireGuest(request, response);
      if (!session) return;
      if (isRateLimited(`guest-message:${session.accountId}`, 5, 60 * 60 * 1000)) {
        sendJson(response, 429, { error: "Du hast gerade mehrere Nachrichten gesendet. Bitte versuche es später erneut." });
        return;
      }
      const body = await readJson(request);
      const category = body.category;
      const subject = cleanText(body.subject, 120);
      const message = cleanText(body.message, 2000);
      if (!["idea", "event", "feedback"].includes(category) ||
          !subject || subject.length < 3 || !message || message.length < 10) {
        sendJson(response, 400, { error: "Bitte wähle einen Bereich und gib Betreff sowie Nachricht ein." });
        return;
      }
      const now = new Date().toISOString();
      const result = database.prepare(`
        INSERT INTO guest_messages (
          guest_account_id, category, subject, message, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'open', ?, ?)
      `).run(session.accountId, category, subject, message, now, now);
      sendJson(response, 201, { id: Number(result.lastInsertRowid), message: "Vielen Dank! Deine Nachricht wurde ans Team gesendet." });
      return;
    }

    if (method === "POST" && pathname === "/api/admin/guest-news") {
      const session = requireUser(request, response, true);
      if (!session) return;
      const body = await readJson(request);
      const category = body.category;
      const title = cleanText(body.title, 120);
      const content = cleanText(body.body, 3000);
      const publicEvent = body.publicEvent === undefined ? false : body.publicEvent;
      const imageUrl = cleanText(body.imageUrl === undefined ? "" : body.imageUrl, 1000);
      let validImageUrl = imageUrl === "";
      if (imageUrl) {
        try {
          const parsed = new URL(imageUrl);
          validImageUrl = parsed.protocol === "https:" && !parsed.username && !parsed.password;
        } catch (error) {
          if (!(error instanceof TypeError)) throw error;
          validImageUrl = false;
        }
      }
      const eventDate = body.eventDate === "" || body.eventDate === undefined ||
        body.eventDate === null ? null : body.eventDate;
      if (!["event", "assortment", "news"].includes(category) ||
          !title || title.length < 3 || !content || content.length < 10 ||
          typeof publicEvent !== "boolean" || !validImageUrl ||
          (category !== "event" && (publicEvent || imageUrl)) ||
          (eventDate !== null && !isIsoDate(eventDate)) ||
          (category === "event" && eventDate === null) ||
          (category !== "event" && eventDate !== null)) {
        sendJson(response, 400, { error: "Bitte prüfe Kategorie, Überschrift, Text, Veranstaltungsdatum und gegebenenfalls die HTTPS-Bildadresse." });
        return;
      }
      const now = new Date().toISOString();
      const result = database.prepare(`
        INSERT INTO guest_news (
          category, title, body, event_date, public_event, image_url, is_active, created_by,
          created_by_email, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
      `).run(category, title, content, eventDate, Number(publicEvent), imageUrl, session.userId, session.email, now, now);
      sendJson(response, 201, { id: Number(result.lastInsertRowid), message: "Mitteilung veröffentlicht." });
      return;
    }

    if (method === "GET" && pathname === "/api/admin/guest-news") {
      if (!requireUser(request, response, true)) return;
      const news = database.prepare(`
        SELECT id, category, title, body, event_date AS eventDate, is_active AS active,
          public_event AS publicEvent, image_url AS imageUrl,
          created_by_email AS createdBy, created_at AS createdAt
        FROM guest_news
        ORDER BY is_active DESC, created_at DESC
      `).all().map((item) => ({
        ...item, active: Boolean(item.active), publicEvent: Boolean(item.publicEvent)
      }));
      sendJson(response, 200, { news });
      return;
    }

    const guestNewsMatch = pathname.match(/^\/api\/admin\/guest-news\/(\d+)$/);
    if (method === "PATCH" && guestNewsMatch) {
      const session = requireUser(request, response, true);
      if (!session) return;
      const body = await readJson(request);
      const updatingActive = typeof body.active === "boolean" && body.publicEvent === undefined;
      const updatingPublic = typeof body.publicEvent === "boolean" && body.active === undefined;
      if (!updatingActive && !updatingPublic) {
        sendJson(response, 400, { error: "Bitte wähle, ob die Mitteilung veröffentlicht bleiben soll." });
        return;
      }
      const result = updatingActive
        ? database.prepare(`
          UPDATE guest_news SET is_active = ?, updated_at = ? WHERE id = ?
        `).run(Number(body.active), new Date().toISOString(), Number(guestNewsMatch[1]))
        : database.prepare(`
          UPDATE guest_news SET public_event = ?, updated_at = ? WHERE id = ? AND category = 'event'
        `).run(Number(body.publicEvent), new Date().toISOString(), Number(guestNewsMatch[1]));
      if (!result.changes) {
        sendJson(response, 404, { error: "Mitteilung nicht gefunden." });
        return;
      }
      sendJson(response, 200, {
        message: updatingActive
          ? (body.active ? "Mitteilung wieder veröffentlicht." : "Mitteilung archiviert.")
          : (body.publicEvent ? "Veranstaltung öffentlich freigegeben." : "Öffentliche Freigabe entfernt.")
      });
      return;
    }

    if (method === "GET" && pathname === "/api/admin/guest-messages") {
      if (!requireUser(request, response, true)) return;
      const messages = database.prepare(`
        SELECT gm.id, gm.category, gm.subject, gm.message, gm.status,
          gm.created_at AS createdAt, gm.updated_at AS updatedAt,
          gm.updated_by_email AS updatedBy,
          ga.display_name AS familyName, ga.email AS familyEmail
        FROM guest_messages gm
        JOIN guest_accounts ga ON ga.id = gm.guest_account_id
        ORDER BY CASE gm.status WHEN 'open' THEN 0 WHEN 'reviewed' THEN 1 ELSE 2 END,
          gm.created_at DESC
      `).all();
      sendJson(response, 200, { messages });
      return;
    }

    const guestMessageMatch = pathname.match(/^\/api\/admin\/guest-messages\/(\d+)$/);
    if (method === "PATCH" && guestMessageMatch) {
      const session = requireUser(request, response, true);
      if (!session) return;
      const body = await readJson(request);
      if (!["open", "reviewed", "closed"].includes(body.status)) {
        sendJson(response, 400, { error: "Bitte wähle einen gültigen Bearbeitungsstatus." });
        return;
      }
      const result = database.prepare(`
        UPDATE guest_messages
        SET status = ?, updated_at = ?, updated_by_email = ?
        WHERE id = ?
      `).run(body.status, new Date().toISOString(), session.email, Number(guestMessageMatch[1]));
      if (!result.changes) {
        sendJson(response, 404, { error: "Familiennachricht nicht gefunden." });
        return;
      }
      sendJson(response, 200, { message: "Bearbeitungsstatus gespeichert." });
      return;
    }

    if (method === "GET" && pathname === "/api/facilities") {
      const requestedDate = url.searchParams.get("date");
      if (requestedDate && !isIsoDate(requestedDate)) {
        sendJson(response, 400, { error: "Bitte wähle ein gültiges Datum." });
        return;
      }
      const facilities = requestedDate
        ? database.prepare(`
          SELECT f.id, f.name, f.group_name AS groupName, f.capacity,
            f.public_details AS publicDetails, f.amenities, f.public_rules AS publicRules,
            f.price_cents AS priceCents, f.price_period AS pricePeriod,
            CASE WHEN EXISTS (
              SELECT 1 FROM bookings b
              WHERE b.facility_id = f.id AND b.requested_date = ?
                AND b.status IN ('pending', 'confirmed')
            ) OR EXISTS (
              SELECT 1 FROM facility_blocks fb
              WHERE fb.facility_id = f.id AND fb.blocked_date = ?
            ) THEN 0 ELSE 1 END AS available
          FROM facilities f WHERE f.active = 1 ORDER BY f.name
        `).all(requestedDate, requestedDate)
        : database.prepare(`
          SELECT id, name, group_name AS groupName, capacity,
            public_details AS publicDetails, amenities, public_rules AS publicRules,
            price_cents AS priceCents, price_period AS pricePeriod, 1 AS available
          FROM facilities WHERE active = 1 ORDER BY name
        `).all();
      sendJson(response, 200, {
        facilities: facilities.map((facility) => ({
          ...facility,
          amenities: facility.amenities.split(/\r?\n/).filter(Boolean)
        })),
        availabilityDate: requestedDate || null
      });
      return;
    }

    if (method === "POST" && pathname === "/api/setup") {
      if (getUserCount() !== 0) {
        sendJson(response, 409, { error: "Das Admin-Konto wurde bereits eingerichtet." });
        return;
      }
      const body = await readJson(request);
      const email = cleanText(body.email, 254);
      const password = typeof body.password === "string" ? body.password : "";
      if (!safeEqual(body.setupToken || "", setupToken)) {
        sendJson(response, 403, { error: "Der Einrichtungscode ist ungültig." });
        return;
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        sendJson(response, 400, { error: "Bitte gib eine gültige E-Mail-Adresse ein." });
        return;
      }
      if (password.length < 12 || password.length > 200) {
        sendJson(response, 400, { error: "Das Passwort muss 12 bis 200 Zeichen lang sein." });
        return;
      }
      const credentials = hashPassword(password);
      try {
        database.prepare(`
          INSERT INTO users (email, password_hash, salt, role, created_at)
          VALUES (?, ?, ?, 'admin', ?)
        `).run(email.toLowerCase(), credentials.hash, credentials.salt, new Date().toISOString());
      } catch (error) {
        if (String(error.message).includes("UNIQUE")) {
          sendJson(response, 409, { error: "Für diese E-Mail-Adresse gibt es bereits ein Konto." });
          return;
        }
        throw error;
      }
      setupToken = "";
      sendJson(response, 201, { message: "Admin-Konto erstellt. Du kannst dich jetzt anmelden." });
      return;
    }

    if (method === "POST" && pathname === "/api/login") {
      const ip = request.socket.remoteAddress || "local";
      if (isRateLimited(`login:${ip}`, 8, 15 * 60 * 1000)) {
        sendJson(response, 429, { error: "Zu viele Anmeldeversuche. Bitte warte 15 Minuten." });
        return;
      }
      const body = await readJson(request);
      const email = cleanText(body.email, 254);
      const password = typeof body.password === "string" ? body.password : "";
      if (password.length > 200) {
        sendJson(response, 400, { error: "Das Passwort ist zu lang." });
        return;
      }
      const user = email
        ? database.prepare("SELECT * FROM users WHERE email = ? AND active = 1").get(email.toLowerCase())
        : null;

      let passwordMatches = false;
      if (user) {
        const expected = Buffer.from(user.password_hash, "hex");
        const actual = Buffer.from(scryptSync(password, Buffer.from(user.salt, "hex"), 64).toString("hex"), "hex");
        passwordMatches = expected.length === actual.length && timingSafeEqual(expected, actual);
      } else {
        scryptSync(password || "invalid-password", Buffer.alloc(16), 64);
      }
      if (!user || !passwordMatches) {
        sendJson(response, 401, { error: "E-Mail-Adresse oder Passwort ist nicht korrekt." });
        return;
      }

      const token = randomBytes(32).toString("hex");
      sessions.set(token, {
        userId: user.id,
        email: user.email,
        role: user.role,
        permissions: user.role === "admin" ? [...STAFF_PERMISSIONS] : JSON.parse(user.permissions || "[]"),
        mustChangePassword: Boolean(user.must_change_password),
        expiresAt: Date.now() + SESSION_TTL_MS
      });
      sendJson(response, 200, {
        userId: user.id,
        email: user.email,
        role: user.role,
        permissions: user.role === "admin" ? [...STAFF_PERMISSIONS] : JSON.parse(user.permissions || "[]"),
        mustChangePassword: Boolean(user.must_change_password)
      }, {
        "Set-Cookie": `booking_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_MS / 1000}`
      });
      return;
    }

    if (method === "GET" && pathname === "/api/session") {
      const session = getSession(request);
      if (!session) {
        sendJson(response, 200, { authenticated: false });
        return;
      }
      sendJson(response, 200, {
        authenticated: true,
        userId: session.userId,
        email: session.email,
        role: session.role,
        permissions: session.permissions || [...STAFF_PERMISSIONS],
        mustChangePassword: Boolean(session.mustChangePassword)
      });
      return;
    }

    if (method === "POST" && pathname === "/api/logout") {
      const session = getSession(request);
      if (session) sessions.delete(session.token);
      sendJson(response, 200, { message: "Abgemeldet." }, {
        "Set-Cookie": "booking_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"
      });
      return;
    }

    if (method === "POST" && pathname === "/api/change-password") {
      const session = getSession(request);
      if (!session) {
        sendJson(response, 401, { error: "Bitte melde dich zuerst an." });
        return;
      }
      const body = await readJson(request);
      const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
      const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
      if (!currentPassword || currentPassword.length > 200 ||
          newPassword.length < 12 || newPassword.length > 200 ||
          currentPassword === newPassword) {
        sendJson(response, 400, { error: "Das neue Passwort muss mindestens 12 Zeichen haben und sich vom temporären Passwort unterscheiden." });
        return;
      }
      const account = database.prepare(`
        SELECT id, password_hash, salt FROM users WHERE id = ? AND active = 1
      `).get(session.userId);
      if (!account || !safeEqual(
        hashPassword(currentPassword, Buffer.from(account.salt, "hex")).hash,
        account.password_hash
      )) {
        sendJson(response, 401, { error: "Das aktuelle temporäre Passwort ist nicht korrekt." });
        return;
      }
      const credentials = hashPassword(newPassword);
      database.prepare(`
        UPDATE users
        SET password_hash = ?, salt = ?, must_change_password = 0
        WHERE id = ?
      `).run(credentials.hash, credentials.salt, account.id);
      for (const [token, activeSession] of sessions.entries()) {
        if (activeSession.userId === account.id) {
          if (token === session.token) activeSession.mustChangePassword = false;
          else sessions.delete(token);
        }
      }
      sendJson(response, 200, { message: "Passwort geändert." });
      return;
    }

    if (method === "POST" && (pathname === "/api/bookings" || pathname === "/api/guest/bookings")) {
      const familyRequest = pathname === "/api/guest/bookings";
      const guestSession = familyRequest ? requireGuest(request, response) : getGuestSession(request);
      if (familyRequest && !guestSession) return;
      if (guestSession && guestSession.childMode) {
        sendJson(response, 403, { error: "Bitte entsperre zuerst das Familienkonto." });
        return;
      }
      const ip = request.socket.remoteAddress || "local";
      if (isRateLimited(`booking:${ip}`, 20, 60 * 60 * 1000)) {
        sendJson(response, 429, { error: "Zu viele Anfragen. Bitte versuche es später erneut." });
        return;
      }
      const body = await readJson(request);
      if (familyRequest) {
        const currentSession = getGuestSession(request);
        if (!currentSession || currentSession.token !== guestSession.token ||
            currentSession.mustChangePassword || currentSession.childMode) {
          sendJson(response, 403, { error: "Bitte melde dich erneut im entsperrten Familienkonto an." });
          return;
        }
      }
      const offer = cleanText(body.offer, 80);
      const offerDetail = cleanText(body.offerDetail === undefined ? "" : body.offerDetail, 160);
      const requestedDate = cleanText(body.requestedDate, 10);
      const facilityId = offer === "Grillplatz" ? Number(body.facilityId) : null;
      const guests = Number(body.guests);
      const name = cleanText(body.name, 120);
      const email = cleanText(body.email, 254);
      const phone = cleanText(body.phone || "", 40);
      const foodMode = body.foodMode;
      const foodItems = validList(body.foodItems || [], FOOD_ITEMS);
      const foodNotes = cleanText(body.foodNotes || "", 500);
      const accessibilityItems = validList(body.accessibilityItems, ACCESSIBILITY_ITEMS);
      const accessibilityNotes = cleanText(body.accessibilityNotes || "", 500);
      const requestedMenuItems = parseMenuSelection(body.menuItems);
      if (!requestedMenuItems) {
        sendJson(response, 400, { error: "Bitte prüfe die ausgewählten Speisen und Mengen." });
        return;
      }

      if (!offer || !OFFERS.has(offer) || !requestedDate ||
          !isIsoDate(requestedDate) ||
          requestedDate < currentBerlinDate()) {
        sendJson(response, 400, { error: "Bitte wähle ein Angebot und einen heutigen oder zukünftigen Termin." });
        return;
      }
      if (offerDetail === null || (offer === "Grillplatz" && offerDetail)) {
        sendJson(response, 400, { error: "Bitte prüfe das ausgewählte Programm." });
        return;
      }
      if (!Number.isInteger(guests) || guests < 1 || guests > 100) {
        sendJson(response, 400, { error: "Die Personenzahl muss zwischen 1 und 100 liegen." });
        return;
      }
      if (offer === "Grillplatz") {
        if (!Number.isInteger(facilityId) || facilityId < 1) {
          sendJson(response, 400, { error: "Bitte wähle einen verfügbaren Grillplatz aus." });
          return;
        }
        const facility = database.prepare(`
          SELECT id, name, capacity FROM facilities WHERE id = ? AND active = 1
        `).get(facilityId);
        if (!facility) {
          sendJson(response, 400, { error: "Dieser Grillplatz ist nicht mehr verfügbar. Bitte lade die Seite neu." });
          return;
        }
        if (facility.capacity && guests > facility.capacity) {
          sendJson(response, 400, { error: `${facility.name} ist für höchstens ${facility.capacity} Personen ausgelegt.` });
          return;
        }
        const unavailable = database.prepare(`
          SELECT EXISTS (
            SELECT 1 FROM bookings
            WHERE facility_id = ? AND requested_date = ? AND status IN ('pending', 'confirmed')
          ) OR EXISTS (
            SELECT 1 FROM facility_blocks WHERE facility_id = ? AND blocked_date = ?
          ) AS unavailable
        `).get(facilityId, requestedDate, facilityId, requestedDate).unavailable;
        if (unavailable) {
          sendJson(response, 409, { error: "Dieser Grillplatz ist an dem Tag nicht mehr frei. Bitte wähle einen anderen Platz oder Termin." });
          return;
        }
      }
      if (!name || name.length < 2 || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
          phone === null || foodNotes === null || accessibilityNotes === null ||
          !["bring", "request"].includes(foodMode) || foodItems === null || accessibilityItems === null) {
        sendJson(response, 400, { error: "Bitte prüfe deine Kontaktdaten und Eingaben." });
        return;
      }

      if (requestedMenuItems.size > 0 && foodMode !== "request") {
        sendJson(response, 400, { error: "Wähle bitte zuerst „Verpflegung unverbindlich anfragen“." });
        return;
      }
      const menuSnapshot = createMenuSnapshot(requestedMenuItems);
      if (menuSnapshot.error) {
        sendJson(response, 400, { error: menuSnapshot.error });
        return;
      }
      const menuItemsSnapshot = menuSnapshot.items;

      const id = randomUUID();
      const now = new Date().toISOString();
      database.exec("BEGIN");
      try {
        database.prepare(`
          INSERT INTO bookings (
            id, offer, offer_detail, requested_date, facility_id, guests, name, email, phone, food_mode,
            food_items, menu_items, food_notes, accessibility_items, accessibility_notes,
            status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
        `).run(
          id,
          offer,
          offerDetail,
          requestedDate,
          facilityId,
          guests,
          name,
          email.toLowerCase(),
          phone,
          foodMode,
          JSON.stringify(foodMode === "request" ? foodItems : []),
          JSON.stringify(menuItemsSnapshot),
          foodMode === "request" ? foodNotes : "",
          JSON.stringify(accessibilityItems),
          accessibilityNotes,
          now,
          now
        );
        if (guestSession) {
          database.prepare(`
            INSERT INTO guest_booking_links (booking_id, guest_account_id, created_at)
            VALUES (?, ?, ?)
          `).run(id, guestSession.accountId, now);
        }
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
      sendJson(response, 201, {
        id,
        status: "pending",
        message: "Deine Anfrage wurde lokal gespeichert. Das Team muss den Termin noch bestätigen."
      });
      return;
    }

    if (method === "GET" && pathname === "/api/menu/subcategories") {
      if (!requireUser(request, response, true)) return;
      const subcategories = database.prepare(`
        SELECT id, category, name FROM menu_subcategories
        ORDER BY
          CASE category
            WHEN 'Getränke' THEN 0
            WHEN 'Snacks' THEN 1
            WHEN 'Grillgut' THEN 2
            ELSE 3
          END,
          id
      `).all();
      sendJson(response, 200, {
        categories: [...MENU_CATEGORIES],
        subcategories
      });
      return;
    }

    if (method === "POST" && pathname === "/api/menu/subcategories") {
      if (!requireUser(request, response, true)) return;
      const body = await readJson(request);
      const category = cleanText(body.category, 30);
      const name = cleanText(body.name, 60);
      if (!category || !MENU_CATEGORIES.has(category) || !name || name.length < 2) {
        sendJson(response, 400, { error: "Bitte prüfe Oberkategorie und Unterkategoriename." });
        return;
      }
      const now = new Date().toISOString();
      try {
        const result = database.prepare(`
          INSERT INTO menu_subcategories (category, name, created_at, updated_at)
          VALUES (?, ?, ?, ?)
        `).run(category, name, now, now);
        sendJson(response, 201, {
          id: Number(result.lastInsertRowid),
          message: "Unterkategorie angelegt."
        });
      } catch (error) {
        if (String(error.message).includes("UNIQUE")) {
          sendJson(response, 409, { error: "Diese Unterkategorie gibt es in dieser Oberkategorie bereits." });
          return;
        }
        throw error;
      }
      return;
    }

    const subcategoryMatch = pathname.match(/^\/api\/menu\/subcategories\/(\d+)$/);
    if (method === "PATCH" && subcategoryMatch) {
      if (!requireUser(request, response, true)) return;
      const body = await readJson(request);
      const name = cleanText(body.name, 60);
      if (!name || name.length < 2) {
        sendJson(response, 400, { error: "Der Unterkategoriename muss mindestens zwei Zeichen lang sein." });
        return;
      }
      try {
        const result = database.prepare(`
          UPDATE menu_subcategories SET name = ?, updated_at = ? WHERE id = ?
        `).run(name, new Date().toISOString(), Number(subcategoryMatch[1]));
        if (result.changes === 0) {
          sendJson(response, 404, { error: "Diese Unterkategorie wurde nicht gefunden." });
          return;
        }
        sendJson(response, 200, { message: "Unterkategorie umbenannt." });
      } catch (error) {
        if (String(error.message).includes("UNIQUE")) {
          sendJson(response, 409, { error: "Diese Unterkategorie gibt es in der Oberkategorie bereits." });
          return;
        }
        throw error;
      }
      return;
    }

    if (method === "GET" && pathname === "/api/menu") {
      const items = database.prepare(`
        SELECT menu_items.id, menu_items.category, menu_items.subcategory_id,
          menu_subcategories.name AS subcategory_name,
          menu_items.name, menu_items.size, menu_items.price_cents,
          menu_items.sales_options, menu_items.active,
          menu_items.image_url, menu_items.supplier_url, menu_items.ingredients,
          menu_items.allergens, menu_items.additives, menu_items.nutrition
        FROM menu_items
        LEFT JOIN menu_subcategories ON menu_subcategories.id = menu_items.subcategory_id
        WHERE menu_items.active = 1 AND menu_items.requires_sale_price = 0
        ORDER BY
          CASE menu_items.category
            WHEN 'Getränke' THEN 0
            WHEN 'Snacks' THEN 1
            WHEN 'Grillgut' THEN 2
            ELSE 3
          END,
          menu_subcategories.id,
          menu_items.name
      `).all();
      sendJson(response, 200, { items: items.map(serializePublicMenuItem) });
      return;
    }

    if (method === "GET" && pathname === "/api/order-catalog") {
      if (!requireUser(request, response)) return;
      const items = database.prepare(`
        SELECT menu_items.id, menu_items.category, menu_subcategories.name AS subcategory,
          menu_items.name, menu_items.size, menu_items.supplier_url,
          menu_items.supplier_price_cents, menu_items.supplier_checked_at,
          menu_items.supplier_status
        FROM menu_items
        LEFT JOIN menu_subcategories ON menu_subcategories.id = menu_items.subcategory_id
        WHERE menu_items.supplier_url <> ''
        ORDER BY menu_items.category, menu_subcategories.id, menu_items.name
      `).all();
      sendJson(response, 200, { items });
      return;
    }

    if (method === "POST" && pathname === "/api/purchase-requests") {
      const session = requireUser(request, response);
      if (!session) return;
      const body = await readJson(request);
      const menuItemId = body.menuItemId;
      const quantity = body.quantity;
      const note = cleanText(body.note || "", 500);
      if (!Number.isInteger(menuItemId) || !Number.isInteger(quantity) ||
          quantity < 1 || quantity > 1000 || note === null) {
        sendJson(response, 400, { error: "Bitte prüfe Artikel, Menge und Notiz." });
        return;
      }

      const item = database.prepare(`
        SELECT menu_items.id, menu_items.category, menu_subcategories.name AS subcategory,
          menu_items.name, menu_items.size, menu_items.supplier_url,
          menu_items.supplier_price_cents
        FROM menu_items
        LEFT JOIN menu_subcategories ON menu_subcategories.id = menu_items.subcategory_id
        WHERE menu_items.id = ? AND menu_items.supplier_url <> ''
      `).get(menuItemId);
      if (!item) {
        sendJson(response, 404, { error: "Dieser Artikel hat keine gültige Lieferantenquelle mehr." });
        return;
      }
      const requester = database.prepare("SELECT email FROM users WHERE id = ? AND active = 1")
        .get(session.userId);
      if (!requester) {
        sendJson(response, 401, { error: "Dein Teamkonto ist nicht mehr aktiv." });
        return;
      }

      const estimatedTotal = Number.isSafeInteger(item.supplier_price_cents) &&
          Number.isSafeInteger(item.supplier_price_cents * quantity)
        ? item.supplier_price_cents * quantity
        : null;
      const now = new Date().toISOString();
      const result = database.prepare(`
        INSERT INTO purchase_requests (
          menu_item_id, product_name, category, subcategory, size, supplier_url, quantity,
          supplier_price_cents, estimated_total_cents, note, requester_user_id,
          requester_email, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        item.id,
        item.name,
        item.category,
        item.subcategory || "",
        item.size,
        item.supplier_url,
        quantity,
        item.supplier_price_cents,
        estimatedTotal,
        note,
        session.userId,
        requester.email,
        now,
        now
      );
      sendJson(response, 201, {
        id: Number(result.lastInsertRowid),
        message: "Bedarf wurde zur internen Prüfung eingereicht. Es wurde keine Lieferantenbestellung ausgelöst."
      });
      return;
    }

    if (method === "GET" && pathname === "/api/purchase-requests") {
      const session = requireUser(request, response);
      if (!session) return;
      const query = `
        SELECT * FROM purchase_requests
        ${session.role === "admin" ? "" : "WHERE requester_user_id = ?"}
        ORDER BY
          CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1
            WHEN 'ordered' THEN 2 ELSE 3 END,
          created_at DESC
      `;
      const requests = session.role === "admin"
        ? database.prepare(query).all()
        : database.prepare(query).all(session.userId);
      sendJson(response, 200, { requests });
      return;
    }

    const purchaseRequestMatch = pathname.match(/^\/api\/purchase-requests\/(\d+)$/);
    if (method === "PATCH" && purchaseRequestMatch) {
      const session = requireUser(request, response, true);
      if (!session) return;
      const body = await readJson(request);
      const status = body.status;
      const reviewerNote = cleanText(body.reviewerNote || "", 500);
      if (!["approved", "ordered", "rejected"].includes(status) || reviewerNote === null) {
        sendJson(response, 400, { error: "Bitte prüfe den Bestellstatus und die Verwaltungsnotiz." });
        return;
      }

      const id = Number(purchaseRequestMatch[1]);
      const current = database.prepare("SELECT status FROM purchase_requests WHERE id = ?").get(id);
      if (!current) {
        sendJson(response, 404, { error: "Dieser Bedarfswunsch wurde nicht gefunden." });
        return;
      }
      const allowedNextStatuses = {
        pending: ["approved", "rejected"],
        approved: ["ordered", "rejected"],
        ordered: [],
        rejected: []
      };
      if (!allowedNextStatuses[current.status].includes(status)) {
        sendJson(response, 409, { error: "Dieser Statuswechsel ist für den Bedarfswunsch nicht möglich." });
        return;
      }

      const reviewer = database.prepare("SELECT email FROM users WHERE id = ?").get(session.userId);
      const result = database.prepare(`
        UPDATE purchase_requests
        SET status = ?, reviewer_user_id = ?, reviewer_email = ?,
          reviewer_note = ?, updated_at = ?
        WHERE id = ? AND status = ?
      `).run(
        status,
        session.userId,
        reviewer.email,
        reviewerNote,
        new Date().toISOString(),
        id,
        current.status
      );
      if (result.changes === 0) {
        sendJson(response, 409, { error: "Der Bedarfswunsch wurde zwischenzeitlich geändert. Bitte aktualisiere die Liste." });
        return;
      }
      sendJson(response, 200, {
        message: status === "ordered"
          ? "Als bestellt markiert. Die externe Bestellung muss außerhalb des Systems erfolgt sein."
          : status === "approved"
            ? "Bedarf freigegeben. Die Freigabe löst keine externe Bestellung aus."
            : "Bedarf abgelehnt."
      });
      return;
    }

    if (pathname === "/api/vehicles/categories") {
      if (method === "GET") {
        if (!requireUser(request, response)) return;
        const categories = database.prepare(`
          SELECT child.id, child.name, child.parent_id, parent.name AS parent_name
          FROM vehicle_categories AS child
          LEFT JOIN vehicle_categories AS parent ON parent.id = child.parent_id
          ORDER BY COALESCE(parent.name, child.name), child.name
        `).all();
        sendJson(response, 200, { categories });
        return;
      }
      if (method === "POST") {
        const session = requireUser(request, response, true);
        if (!session) return;
        const body = await readJson(request);
        const name = cleanText(body.name, 60);
        const parentId = body.parentId === "" || body.parentId === undefined || body.parentId === null
          ? null
          : body.parentId;
        if (!name || name.length < 2 ||
            (parentId !== null && (!Number.isInteger(parentId) ||
              !database.prepare("SELECT id FROM vehicle_categories WHERE id = ?").get(parentId)))) {
          sendJson(response, 400, { error: "Bitte gib einen gültigen Namen und eine vorhandene Oberkategorie an." });
          return;
        }
        if (database.prepare(`
          SELECT id FROM vehicle_categories
          WHERE name = ? COLLATE NOCASE AND
            ((parent_id IS NULL AND ? IS NULL) OR parent_id = ?)
        `).get(name, parentId, parentId)) {
          sendJson(response, 409, { error: "Diese Fahrzeugkategorie besteht unter dieser Oberkategorie bereits." });
          return;
        }
        const now = new Date().toISOString();
        const result = database.prepare(`
          INSERT INTO vehicle_categories (name, parent_id, created_at, updated_at)
          VALUES (?, ?, ?, ?)
        `).run(name, parentId, now, now);
        sendJson(response, 201, { id: Number(result.lastInsertRowid), message: "Fahrzeugkategorie angelegt." });
        return;
      }
    }

    if (method === "GET" && pathname === "/api/vehicles") {
      if (!requireUser(request, response)) return;
      const vehicles = database.prepare(`
        SELECT vehicles.id, vehicles.category_id, vehicles.name, vehicles.vehicle_number,
          vehicles.license_plate, vehicles.vin, vehicles.manufacturer, vehicles.model,
          vehicles.purpose, vehicles.color, vehicles.first_registration_year,
          vehicles.fuel_type, vehicles.tank_capacity_liters, vehicles.operating_hours,
          vehicles.mileage_km, vehicles.status, vehicles.next_inspection_date, vehicles.next_service_date,
          vehicles.responsible_person, vehicles.location, vehicles.insurance_name,
          vehicles.insurance_number, vehicles.notes, vehicles.photo_type,
          vehicles.photo_updated_at, vehicles.created_by_email, vehicles.created_at,
          vehicles.updated_at, vehicle_categories.name AS category_name,
          parent.name AS parent_category_name
        FROM vehicles
        JOIN vehicle_categories ON vehicle_categories.id = vehicles.category_id
        LEFT JOIN vehicle_categories AS parent ON parent.id = vehicle_categories.parent_id
        ORDER BY parent.name, vehicle_categories.name, vehicles.name
      `).all().map((vehicle) => ({
        ...vehicle,
        photo_url: vehicle.photo_type ? `/api/vehicles/${vehicle.id}/photo` : "",
        accessories: database.prepare(`
          SELECT inventory_items.id, inventory_items.name, inventory_items.category,
            inventory_items.unit, vehicle_accessories.note
          FROM vehicle_accessories
          JOIN inventory_items ON inventory_items.id = vehicle_accessories.inventory_item_id
          WHERE vehicle_accessories.vehicle_id = ?
          ORDER BY inventory_items.name
        `).all(vehicle.id)
      }));
      sendJson(response, 200, { vehicles });
      return;
    }

    if (method === "POST" && pathname === "/api/vehicles") {
      const session = requireUser(request, response, true);
      if (!session) return;
      const body = await readJson(request);
      const vehicle = parseVehiclePayload(body);
      const category = vehicle && database.prepare(`
        SELECT id FROM vehicle_categories AS c
        WHERE c.id = ? AND NOT EXISTS (
          SELECT 1 FROM vehicle_categories AS child WHERE child.parent_id = c.id
        )
      `).get(vehicle.categoryId);
      const accessoriesExist = vehicle && (vehicle.accessoryIds.length === 0 ||
        database.prepare(`SELECT COUNT(*) AS count FROM inventory_items
          WHERE id IN (${vehicle.accessoryIds.map(() => "?").join(",")})`)
          .get(...vehicle.accessoryIds).count === vehicle.accessoryIds.length);
      if (!vehicle || !category || !accessoriesExist) {
        sendJson(response, 400, { error: "Bitte prüfe Fahrzeugdaten, Kategorie und ausgewähltes Zubehör." });
        return;
      }
      const creator = database.prepare("SELECT email FROM users WHERE id = ?").get(session.userId);
      const now = new Date().toISOString();
      const result = database.prepare(`
        INSERT INTO vehicles (
          category_id, name, vehicle_number, license_plate, vin, manufacturer, model,
          purpose, color, first_registration_year, fuel_type, tank_capacity_liters,
          operating_hours, mileage_km, status, next_inspection_date, next_service_date,
          responsible_person, location, insurance_name, insurance_number, notes,
          created_by, created_by_email, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        vehicle.categoryId, vehicle.name, vehicle.vehicleNumber, vehicle.licensePlate,
        vehicle.vin, vehicle.manufacturer, vehicle.model, vehicle.purpose, vehicle.color,
        vehicle.firstRegistrationYear, vehicle.fuelType, vehicle.tankCapacityLiters,
        vehicle.operatingHours, vehicle.mileageKm, vehicle.status, vehicle.nextInspectionDate,
        vehicle.nextServiceDate, vehicle.responsiblePerson, vehicle.location,
        vehicle.insuranceName, vehicle.insuranceNumber, vehicle.notes,
        session.userId, creator.email, now, now
      );
      const vehicleId = Number(result.lastInsertRowid);
      const addAccessory = database.prepare(`
        INSERT INTO vehicle_accessories (vehicle_id, inventory_item_id)
        VALUES (?, ?)
      `);
      for (const inventoryItemId of vehicle.accessoryIds) addAccessory.run(vehicleId, inventoryItemId);
      sendJson(response, 201, { id: vehicleId, message: "Fahrzeug angelegt." });
      return;
    }

    const vehicleMatch = pathname.match(/^\/api\/vehicles\/(\d+)$/);
    if (method === "PATCH" && vehicleMatch) {
      const session = requireUser(request, response, true);
      if (!session) return;
      const body = await readJson(request);
      const vehicle = parseVehiclePayload(body);
      const category = vehicle && database.prepare(`
        SELECT id FROM vehicle_categories AS c
        WHERE c.id = ? AND NOT EXISTS (
          SELECT 1 FROM vehicle_categories AS child WHERE child.parent_id = c.id
        )
      `).get(vehicle.categoryId);
      const accessoriesExist = vehicle && (vehicle.accessoryIds.length === 0 ||
        database.prepare(`SELECT COUNT(*) AS count FROM inventory_items
          WHERE id IN (${vehicle.accessoryIds.map(() => "?").join(",")})`)
          .get(...vehicle.accessoryIds).count === vehicle.accessoryIds.length);
      if (!vehicle || !category || !accessoriesExist) {
        sendJson(response, 400, { error: "Bitte prüfe Fahrzeugdaten, Kategorie und ausgewähltes Zubehör." });
        return;
      }
      const vehicleId = Number(vehicleMatch[1]);
      const existing = database.prepare("SELECT id FROM vehicles WHERE id = ?").get(vehicleId);
      if (!existing) {
        sendJson(response, 404, { error: "Dieses Fahrzeug wurde nicht gefunden." });
        return;
      }
      const now = new Date().toISOString();
      database.exec("BEGIN");
      try {
        database.prepare(`
          UPDATE vehicles SET
            category_id = ?, name = ?, vehicle_number = ?, license_plate = ?, vin = ?,
            manufacturer = ?, model = ?, purpose = ?, color = ?, first_registration_year = ?,
            fuel_type = ?, tank_capacity_liters = ?, operating_hours = ?, mileage_km = ?, status = ?,
            next_inspection_date = ?, next_service_date = ?, responsible_person = ?,
            location = ?, insurance_name = ?, insurance_number = ?, notes = ?, updated_at = ?
          WHERE id = ?
        `).run(
          vehicle.categoryId, vehicle.name, vehicle.vehicleNumber, vehicle.licensePlate,
          vehicle.vin, vehicle.manufacturer, vehicle.model, vehicle.purpose, vehicle.color,
          vehicle.firstRegistrationYear, vehicle.fuelType, vehicle.tankCapacityLiters,
          vehicle.operatingHours, vehicle.mileageKm, vehicle.status, vehicle.nextInspectionDate,
          vehicle.nextServiceDate, vehicle.responsiblePerson, vehicle.location,
          vehicle.insuranceName, vehicle.insuranceNumber, vehicle.notes, now, vehicleId
        );
        database.prepare("DELETE FROM vehicle_accessories WHERE vehicle_id = ?").run(vehicleId);
        const addAccessory = database.prepare(`
          INSERT INTO vehicle_accessories (vehicle_id, inventory_item_id)
          VALUES (?, ?)
        `);
        for (const inventoryItemId of vehicle.accessoryIds) addAccessory.run(vehicleId, inventoryItemId);
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
      sendJson(response, 200, { message: "Fahrzeugdaten aktualisiert." });
      return;
    }

    const vehiclePhotoMatch = pathname.match(/^\/api\/vehicles\/(\d+)\/photo$/);
    if (vehiclePhotoMatch && method === "GET") {
      if (!requireUser(request, response)) return;
      const vehicle = database.prepare(`
        SELECT photo_data, photo_type FROM vehicles WHERE id = ?
      `).get(Number(vehiclePhotoMatch[1]));
      if (!vehicle || !vehicle.photo_data) {
        sendJson(response, 404, { error: "Für dieses Fahrzeug ist kein Foto hinterlegt." });
        return;
      }
      response.writeHead(200, {
        "Content-Type": vehicle.photo_type,
        "Content-Length": vehicle.photo_data.length,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff"
      });
      response.end(vehicle.photo_data);
      return;
    }
    if (vehiclePhotoMatch && method === "POST") {
      const session = requireUser(request, response, true);
      if (!session) return;
      const body = await readJson(request, MAX_IMAGE_BODY_BYTES);
      const dataUrl = cleanText(body.dataUrl, MAX_IMAGE_BODY_BYTES);
      const match = dataUrl && dataUrl.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
      if (!match) {
        sendJson(response, 400, { error: "Lade bitte ein JPEG-, PNG- oder WebP-Fahrzeugfoto hoch." });
        return;
      }
      const photo = Buffer.from(match[2], "base64");
      const photoType = inventoryPhotoType(photo);
      if (!photo.length || photo.length > MAX_INVENTORY_PHOTO_BYTES ||
          photo.toString("base64") !== match[2]) {
        sendJson(response, 413, { error: "Das Fahrzeugfoto ist leer, ungültig oder größer als 1,5 MB." });
        return;
      }
      if (!photoType || photoType !== `image/${match[1]}`) {
        sendJson(response, 400, { error: "Der Dateityp stimmt nicht mit dem Bildinhalt überein." });
        return;
      }
      const now = new Date().toISOString();
      const result = database.prepare(`
        UPDATE vehicles SET photo_data = ?, photo_type = ?, photo_updated_at = ?, updated_at = ?
        WHERE id = ?
      `).run(photo, photoType, now, now, Number(vehiclePhotoMatch[1]));
      if (result.changes === 0) {
        sendJson(response, 404, { error: "Dieses Fahrzeug wurde nicht gefunden." });
        return;
      }
      sendJson(response, 200, { message: "Fahrzeugfoto gespeichert." });
      return;
    }

    const vehicleStatusPhotoMatch = pathname.match(/^\/api\/vehicles\/(\d+)\/status-updates\/(\d+)\/photos\/(\d+)$/);
    if (vehicleStatusPhotoMatch && method === "GET") {
      if (!requireUser(request, response)) return;
      const vehicleId = Number(vehicleStatusPhotoMatch[1]);
      const updateId = Number(vehicleStatusPhotoMatch[2]);
      const photoId = Number(vehicleStatusPhotoMatch[3]);
      const photo = database.prepare(`
        SELECT photo_data, photo_type FROM vehicle_update_photos
        WHERE id = ? AND update_id = ? AND vehicle_id = ?
      `).get(photoId, updateId, vehicleId);
      if (!photo) {
        sendJson(response, 404, { error: "Dieses Dokumentationsfoto wurde nicht gefunden." });
        return;
      }
      response.writeHead(200, {
        "Content-Type": photo.photo_type,
        "Content-Length": photo.photo_data.length,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff"
      });
      response.end(photo.photo_data);
      return;
    }

    const vehicleStatusMatch = pathname.match(/^\/api\/vehicles\/(\d+)\/status-updates$/);
    if (vehicleStatusMatch) {
      const vehicleId = Number(vehicleStatusMatch[1]);
      const updateId = vehicleStatusMatch[2] ? Number(vehicleStatusMatch[2]) : null;
      if (!requireUser(request, response, method !== "GET")) return;
      if (!database.prepare("SELECT id FROM vehicles WHERE id = ?").get(vehicleId)) {
        sendJson(response, 404, { error: "Dieses Fahrzeug wurde nicht gefunden." });
        return;
      }
      if (method === "GET" && updateId === null) {
        const updates = database.prepare(`
          SELECT * FROM vehicle_status_updates
          WHERE vehicle_id = ? ORDER BY recorded_at DESC, id DESC
        `).all(vehicleId).map((update) => ({
          ...update,
          photos: database.prepare(`
            SELECT id, file_name, photo_type, uploaded_at
            FROM vehicle_update_photos WHERE update_id = ?
            ORDER BY id
          `).all(update.id).map((photo) => ({
            ...photo,
            photo_url: `/api/vehicles/${vehicleId}/status-updates/${update.id}/photos/${photo.id}`
          }))
        }));
        sendJson(response, 200, { updates });
        return;
      }
      if (method === "GET" && updateId !== null && pathname.endsWith("/photos")) {
        const photoIdMatch = pathname.match(/\/photos\/(\d+)$/);
        if (!photoIdMatch) {
          sendJson(response, 404, { error: "Dieses Dokumentationsfoto wurde nicht gefunden." });
          return;
        }
        const photo = database.prepare(`
          SELECT photo_data, photo_type FROM vehicle_update_photos
          WHERE id = ? AND update_id = ? AND vehicle_id = ?
        `).get(Number(photoIdMatch[1]), updateId, vehicleId);
        if (!photo) {
          sendJson(response, 404, { error: "Dieses Dokumentationsfoto wurde nicht gefunden." });
          return;
        }
        response.writeHead(200, {
          "Content-Type": photo.photo_type,
          "Content-Length": photo.photo_data.length,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff"
        });
        response.end(photo.photo_data);
        return;
      }
      if (method === "POST" && updateId === null) {
        const body = await readJson(request, MAX_VEHICLE_UPDATE_BODY_BYTES);
        const recordedAt = validInventoryDate(body.recordedAt);
        const occasion = cleanText(body.occasion, 120);
        const status = cleanText(body.status || "einsatzbereit", 30);
        const description = cleanText(body.description || "", 1000);
        const parts = cleanText(body.parts || "", 500);
        const responsiblePerson = cleanText(body.responsiblePerson || "", 100);
        const mileageKm = body.mileageKm === "" || body.mileageKm === undefined || body.mileageKm === null
          ? null : body.mileageKm;
        const operatingHours = body.operatingHours === "" || body.operatingHours === undefined || body.operatingHours === null
          ? null : body.operatingHours;
        const photos = Array.isArray(body.photos) ? body.photos : [];
        if (!recordedAt || !occasion || !VEHICLE_STATUSES.has(status) ||
            description === null || parts === null || responsiblePerson === null ||
            photos.length > MAX_VEHICLE_UPDATE_PHOTO_COUNT ||
            (mileageKm !== null && (typeof mileageKm !== "number" || !Number.isFinite(mileageKm) ||
              mileageKm < 0 || mileageKm > 10000000)) ||
            (operatingHours !== null && (typeof operatingHours !== "number" ||
              !Number.isFinite(operatingHours) || operatingHours < 0 || operatingHours > 10000000))) {
          sendJson(response, 400, { error: "Bitte prüfe Datum, Anlass, Zustand, Zählerstände und Fotos." });
          return;
        }
        const existing = database.prepare(`
          SELECT mileage_km, operating_hours FROM vehicles WHERE id = ?
        `).get(vehicleId);
        if ((mileageKm !== null && mileageKm < existing.mileage_km) ||
            (operatingHours !== null && operatingHours < existing.operating_hours)) {
          sendJson(response, 400, { error: "Kilometer- oder Betriebsstundenstand darf nicht niedriger als zuvor sein." });
          return;
        }
        const parsedPhotos = [];
        for (const photoPayload of photos) {
          const fileName = cleanText(photoPayload.fileName || "Fahrzeugfoto", 150);
          const dataUrl = cleanText(photoPayload.dataUrl, MAX_IMAGE_BODY_BYTES);
          const match = dataUrl && dataUrl.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
          if (!fileName || !match) {
            sendJson(response, 400, { error: "Bitte lade nur gültige JPEG-, PNG- oder WebP-Fotos hoch." });
            return;
          }
          const photo = Buffer.from(match[2], "base64");
          const photoType = inventoryPhotoType(photo);
          if (!photo.length || photo.length > MAX_INVENTORY_PHOTO_BYTES ||
              photo.toString("base64") !== match[2] ||
              !photoType || photoType !== `image/${match[1]}`) {
            sendJson(response, 400, { error: "Ein Fahrzeugfoto ist leer, ungültig oder größer als 1,5 MB." });
            return;
          }
          parsedPhotos.push({ fileName, photo, photoType });
        }
        const session = requireUser(request, response, true);
        if (!session) return;
        const creator = database.prepare("SELECT email FROM users WHERE id = ?").get(session.userId);
        const now = new Date().toISOString();
        database.exec("BEGIN");
        try {
          const result = database.prepare(`
            INSERT INTO vehicle_status_updates (
              vehicle_id, recorded_at, occasion, mileage_km, operating_hours, status,
              description, parts, responsible_person, created_by, created_by_email, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(vehicleId, recordedAt, occasion, mileageKm, operatingHours, status,
            description, parts, responsiblePerson, session.userId, creator.email, now);
          const updateIdCreated = Number(result.lastInsertRowid);
          for (const photo of parsedPhotos) {
            database.prepare(`
              INSERT INTO vehicle_update_photos (
                update_id, vehicle_id, file_name, photo_data, photo_type, uploaded_at
              ) VALUES (?, ?, ?, ?, ?, ?)
            `).run(updateIdCreated, vehicleId, photo.fileName, photo.photo, photo.photoType, now);
          }
          database.prepare(`
            UPDATE vehicles
            SET status = ?,
                mileage_km = CASE WHEN ? IS NULL THEN mileage_km ELSE ? END,
                operating_hours = CASE WHEN ? IS NULL THEN operating_hours ELSE ? END,
                updated_at = ?
            WHERE id = ?
          `).run(status, mileageKm, mileageKm, operatingHours, operatingHours, now, vehicleId);
          database.exec("COMMIT");
        } catch (error) {
          database.exec("ROLLBACK");
          throw error;
        }
        sendJson(response, 201, { message: "Fahrzeugaktualisierung gespeichert." });
        return;
      }
    }

    const vehicleDocumentsMatch = pathname.match(/^\/api\/vehicles\/(\d+)\/documents(?:\/(\d+))?$/);
    if (vehicleDocumentsMatch) {
      const vehicleId = Number(vehicleDocumentsMatch[1]);
      const documentId = vehicleDocumentsMatch[2] ? Number(vehicleDocumentsMatch[2]) : null;
      if (!requireUser(request, response, method !== "GET")) return;
      if (!database.prepare("SELECT id FROM vehicles WHERE id = ?").get(vehicleId)) {
        sendJson(response, 404, { error: "Dieses Fahrzeug wurde nicht gefunden." });
        return;
      }
      if (method === "GET" && documentId === null) {
        const documents = database.prepare(`
          SELECT id, vehicle_id, document_type, title, document_date, occasion, file_name,
            created_by_email, created_at
          FROM vehicle_documents WHERE vehicle_id = ?
          ORDER BY document_date DESC, id DESC
        `).all(vehicleId).map((document) => ({
          ...document,
          document_url: `/api/vehicles/${vehicleId}/documents/${document.id}`
        }));
        sendJson(response, 200, { documents });
        return;
      }
      if (method === "GET" && documentId !== null) {
        const document = database.prepare(`
          SELECT file_name, file_data FROM vehicle_documents
          WHERE id = ? AND vehicle_id = ?
        `).get(documentId, vehicleId);
        if (!document) {
          sendJson(response, 404, { error: "Dieses Fahrzeugdokument wurde nicht gefunden." });
          return;
        }
        response.writeHead(200, {
          "Content-Type": "application/pdf",
          "Content-Length": document.file_data.length,
          "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(document.file_name)}`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff"
        });
        response.end(document.file_data);
        return;
      }
      if (method === "POST" && documentId === null) {
        const body = await readJson(request, MAX_VEHICLE_DOCUMENT_BODY_BYTES);
        const title = cleanText(body.title, 150);
        const documentType = cleanText(body.documentType, 40);
        const documentDate = validInventoryDate(body.documentDate);
        const occasion = cleanText(body.occasion || "", 200);
        const fileName = cleanText(body.fileName, 180);
        const dataUrl = cleanText(body.dataUrl, MAX_VEHICLE_DOCUMENT_BODY_BYTES);
        const match = dataUrl && dataUrl.match(/^data:application\/pdf;base64,([A-Za-z0-9+/]+={0,2})$/);
        const allowedTypes = new Set(["Serviceheft", "Bedienungsanleitung", "Prüfbericht", "Zulassung", "Sonstiges"]);
        if (!title || !allowedTypes.has(documentType) || documentDate === null ||
            !fileName || !fileName.toLowerCase().endsWith(".pdf") || !match) {
          sendJson(response, 400, { error: "Bitte prüfe Titel, Dokumenttyp, Datum und PDF-Datei." });
          return;
        }
        const fileData = Buffer.from(match[1], "base64");
        if (!fileData.length || fileData.length > MAX_VEHICLE_DOCUMENT_BYTES ||
            fileData.toString("base64") !== match[1]) {
          sendJson(response, 413, { error: "Das PDF ist leer, ungültig oder größer als 5 MB." });
          return;
        }
        if (fileData.subarray(0, 5).toString() !== "%PDF-") {
          sendJson(response, 400, { error: "Die ausgewählte Datei enthält kein gültiges PDF." });
          return;
        }
        const session = requireUser(request, response, true);
        const creator = database.prepare("SELECT email FROM users WHERE id = ?").get(session.userId);
        const now = new Date().toISOString();
        const result = database.prepare(`
          INSERT INTO vehicle_documents (
            vehicle_id, document_type, title, document_date, occasion, file_name,
            file_data, created_by, created_by_email, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(vehicleId, documentType, title, documentDate || "", occasion || "",
          fileName, fileData, session.userId, creator.email, now);
        sendJson(response, 201, { id: Number(result.lastInsertRowid), message: "PDF-Dokument gespeichert." });
        return;
      }
    }

    const vehicleServiceMatch = pathname.match(/^\/api\/vehicles\/(\d+)\/service-records$/);
    if (vehicleServiceMatch) {
      const vehicleId = Number(vehicleServiceMatch[1]);
      const session = requireUser(request, response, method !== "GET");
      if (!session) return;
      if (!database.prepare("SELECT id FROM vehicles WHERE id = ?").get(vehicleId)) {
        sendJson(response, 404, { error: "Dieses Fahrzeug wurde nicht gefunden." });
        return;
      }
      if (method === "GET") {
        const records = database.prepare(`
          SELECT * FROM vehicle_service_records WHERE vehicle_id = ?
          ORDER BY service_date DESC, id DESC
        `).all(vehicleId);
        sendJson(response, 200, { records });
        return;
      }
      if (method === "POST") {
        const body = await readJson(request);
        const serviceDate = validInventoryDate(body.serviceDate);
        const serviceType = cleanText(body.serviceType, 80);
        const operatingHours = body.operatingHours === "" || body.operatingHours === undefined ||
          body.operatingHours === null ? null : body.operatingHours;
        const description = cleanText(body.description || "", 1000);
        const provider = cleanText(body.provider || "", 100);
        const costCents = body.costCents === "" || body.costCents === undefined ||
          body.costCents === null ? null : body.costCents;
        if (!serviceDate || !serviceType || serviceDate === null || description === null ||
            provider === null ||
            (operatingHours !== null && (typeof operatingHours !== "number" ||
              !Number.isFinite(operatingHours) || operatingHours < 0 || operatingHours > 10000000)) ||
            (costCents !== null && (!Number.isInteger(costCents) || costCents < 0 || costCents > 100000000))) {
          sendJson(response, 400, { error: "Bitte prüfe Datum, Art, Betriebsstunden und Kosten." });
          return;
        }
        const existing = database.prepare("SELECT operating_hours FROM vehicles WHERE id = ?").get(vehicleId);
        if (operatingHours !== null && operatingHours < existing.operating_hours) {
          sendJson(response, 400, { error: "Betriebsstunden dürfen nicht kleiner als der aktuelle Zählerstand sein." });
          return;
        }
        const creator = database.prepare("SELECT email FROM users WHERE id = ?").get(session.userId);
        const now = new Date().toISOString();
        database.exec("BEGIN");
        try {
          database.prepare(`
            INSERT INTO vehicle_service_records (
              vehicle_id, service_date, service_type, operating_hours, description,
              provider, cost_cents, created_by, created_by_email, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(vehicleId, serviceDate, serviceType, operatingHours, description,
            provider, costCents, session.userId, creator.email, now);
          if (operatingHours !== null) {
            database.prepare(`
              UPDATE vehicles SET operating_hours = ?, updated_at = ? WHERE id = ?
            `).run(operatingHours, now, vehicleId);
          }
          database.exec("COMMIT");
        } catch (error) {
          database.exec("ROLLBACK");
          throw error;
        }
        sendJson(response, 201, { message: "Serviceeintrag gespeichert." });
        return;
      }
    }

    if (pathname === "/api/inventory/categories") {
      if (method === "GET") {
        if (!requireUser(request, response)) return;
        const categories = database.prepare(`
          SELECT id, name, parent_id FROM equipment_categories
          ORDER BY COALESCE(parent_id, 0), name COLLATE NOCASE
        `).all();
        sendJson(response, 200, { categories });
        return;
      }
      if (method === "POST") {
        const session = requireUser(request, response, true);
        if (!session) return;
        const body = await readJson(request);
        const name = cleanText(body.name, 60);
        const parentId = body.parentId;
        const parent = Number.isSafeInteger(parentId) && parentId > 0
          ? database.prepare(`
            SELECT id FROM equipment_categories WHERE id = ?
          `).get(parentId)
          : null;
        if (!name || name.length < 2 || !parent || !isEquipmentCategoryInTree(parentId)) {
          sendJson(response, 400, { error: "Bitte gib einen gültigen Kategorienamen und eine vorhandene Oberkategorie an." });
          return;
        }
        const duplicate = database.prepare(`
          SELECT id FROM equipment_categories
          WHERE parent_id = ? AND name = ? COLLATE NOCASE
        `).get(parentId, name);
        if (duplicate) {
          sendJson(response, 409, { error: "Diese Unterkategorie gibt es unter der gewählten Oberkategorie bereits." });
          return;
        }
        const now = new Date().toISOString();
        const result = database.prepare(`
          INSERT INTO equipment_categories (name, parent_id, created_at, updated_at)
          VALUES (?, ?, ?, ?)
        `).run(name, parentId, now, now);
        sendJson(response, 201, {
          id: Number(result.lastInsertRowid),
          message: "Maschinen-/Gerätekategorie angelegt."
        });
        return;
      }
    }

    const facilityQrMatch = pathname.match(/^\/api\/admin\/facilities\/(\d+)\/qr$/);
    if (method === "GET" && facilityQrMatch) {
      if (!requireUser(request, response, true)) return;
      if (!publicBaseUrl) {
        sendJson(response, 503, {
          error: "Für Hütten-QR-Codes muss PUBLIC_BASE_URL auf eine erreichbare HTTPS-Adresse gesetzt sein."
        });
        return;
      }
      const facilityId = Number(facilityQrMatch[1]);
      const facility = database.prepare("SELECT id FROM facilities WHERE id = ?").get(facilityId);
      if (!facility) {
        sendJson(response, 404, { error: "Grillplatz nicht gefunden." });
        return;
      }
      const target = new URL(`/team?facility=${facilityId}`, publicBaseUrl).toString();
      try {
        const png = await QRCode.toBuffer(target, {
          type: "png",
          width: 512,
          margin: 2,
          errorCorrectionLevel: "M"
        });
        response.writeHead(200, {
          "Content-Type": "image/png",
          "Content-Length": png.length,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff"
        });
        response.end(png);
      } catch {
        sendJson(response, 500, { error: "Der Hütten-QR-Code konnte nicht erzeugt werden." });
      }
      return;
    }

    const inventoryQrMatch = pathname.match(/^\/api\/inventory\/items\/(\d+)\/qr$/);
    if (inventoryQrMatch && method === "GET") {
      if (!requireUser(request, response)) return;
      const itemId = Number(inventoryQrMatch[1]);
      const item = database.prepare(`
        SELECT id, name, qr_code_token FROM inventory_items WHERE id = ?
      `).get(itemId);
      if (!item) {
        sendJson(response, 404, { error: "Dieser Bestandseintrag wurde nicht gefunden." });
        return;
      }
      const target = `http://127.0.0.1:${process.env.PORT || DEFAULT_PORT}/team?item=${encodeURIComponent(item.qr_code_token || item.id)}`;
      try {
        const png = await QRCode.toBuffer(target, {
          type: "png",
          width: 512,
          margin: 2,
          errorCorrectionLevel: "M"
        });
        response.writeHead(200, {
          "Content-Type": "image/png",
          "Content-Length": png.length,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff"
        });
        response.end(png);
      } catch (error) {
        sendJson(response, 500, { error: "Der QR-Code konnte nicht erzeugt werden." });
      }
      return;
    }

    if (method === "GET" && pathname === "/api/inventory/items") {
      if (!requireUser(request, response)) return;
      const items = database.prepare(`
        SELECT inventory_items.id, inventory_items.name, inventory_items.category,
          inventory_items.equipment_category_id, equipment_categories.name AS equipment_category_name,
          inventory_items.description, inventory_items.quantity, inventory_items.unit,
          inventory_items.article_number, inventory_items.manufacturer, inventory_items.model,
          inventory_items.serial_number, inventory_items.location,
          inventory_items.purchase_date, inventory_items.purchase_price_cents,
          inventory_items.maintenance_date, inventory_items.supplier, inventory_items.notes,
          inventory_items.machine_status, inventory_items.responsible_person,
          inventory_items.inspection_date, inventory_items.cost_center,
          inventory_items.insurance_name, inventory_items.insurance_number,
          inventory_items.spare_parts, inventory_items.qr_code_token,
          inventory_items.photo_type, inventory_items.photo_updated_at,
          inventory_items.created_by_email, inventory_items.created_at, inventory_items.updated_at
        FROM inventory_items
        LEFT JOIN equipment_categories ON equipment_categories.id = inventory_items.equipment_category_id
        ORDER BY inventory_items.category, equipment_categories.name, inventory_items.name
      `).all().map((item) => ({
        ...item,
        photo_url: item.photo_type ? `/api/inventory/items/${item.id}/photo` : "",
        accessories: database.prepare(`
          SELECT inventory_items.id, inventory_items.name, inventory_items.category,
            inventory_items.unit, inventory_item_accessories.note
          FROM inventory_item_accessories
          JOIN inventory_items ON inventory_items.id = inventory_item_accessories.accessory_item_id
          WHERE inventory_item_accessories.item_id = ?
          ORDER BY inventory_items.name
        `).all(item.id)
      }));
      sendJson(response, 200, { items });
      return;
    }

    if (method === "POST" && pathname === "/api/inventory/items") {
      const session = requireUser(request, response, true);
      if (!session) return;
      const body = await readJson(request);
      const name = cleanText(body.name, 100);
      const category = cleanText(body.category, 40);
      const equipmentCategoryId = body.equipmentCategoryId === undefined ||
        body.equipmentCategoryId === null || body.equipmentCategoryId === ""
        ? null
        : body.equipmentCategoryId;
      const description = cleanText(body.description || "", 500);
      const unit = cleanText(body.unit, 30);
      const quantity = validInventoryQuantity(body.quantity, true);
      const articleNumber = cleanText(body.articleNumber || "", 80);
      const manufacturer = cleanText(body.manufacturer || "", 100);
      const model = cleanText(body.model || "", 100);
      const serialNumber = cleanText(body.serialNumber || "", 100);
      const location = cleanText(body.location || "", 100);
      const purchaseDate = validInventoryDate(body.purchaseDate);
      const purchasePriceCents = body.purchasePriceCents === undefined ||
        body.purchasePriceCents === null || body.purchasePriceCents === ""
        ? null
        : body.purchasePriceCents;
      const maintenanceDate = validInventoryDate(body.maintenanceDate);
      const supplier = cleanText(body.supplier || "", 100);
      const notes = cleanText(body.notes || "", 500);
      const machineStatus = cleanText(body.machineStatus || "einsatzbereit", 30);
      const responsiblePerson = cleanText(body.responsiblePerson || "", 100);
      const inspectionDate = validInventoryDate(body.inspectionDate);
      const costCenter = cleanText(body.costCenter || "", 100);
      const insuranceName = cleanText(body.insuranceName || "", 100);
      const insuranceNumber = cleanText(body.insuranceNumber || "", 100);
      const spareParts = cleanText(body.spareParts || "", 500);
      const qrCodeToken = cleanText(body.qrCodeToken || "", 80) || randomUUID();
      const accessoryIds = Array.isArray(body.accessoryIds) ? body.accessoryIds : [];
      if (!name || name.length < 2 || !category || !INVENTORY_CATEGORIES.has(category) ||
          (equipmentCategoryId !== null &&
            (category !== "Maschinen/Geräte" ||
              !Number.isSafeInteger(equipmentCategoryId) ||
              equipmentCategoryId === equipmentCategoryRootId ||
              !isEquipmentCategoryInTree(equipmentCategoryId))) ||
          description === null || !unit || quantity === null ||
          articleNumber === null || manufacturer === null || model === null ||
          serialNumber === null || location === null || purchaseDate === null ||
          maintenanceDate === null || supplier === null || notes === null ||
          !MACHINE_STATUSES.has(machineStatus) ||
          responsiblePerson === null || inspectionDate === null || costCenter === null ||
          insuranceName === null || insuranceNumber === null || spareParts === null ||
          qrCodeToken === null ||
          accessoryIds.length > 100 ||
          accessoryIds.some((id) => !Number.isInteger(id) || id < 1) ||
          new Set(accessoryIds).size !== accessoryIds.length ||
          (purchasePriceCents !== null &&
            (!Number.isInteger(purchasePriceCents) || purchasePriceCents < 0 || purchasePriceCents > 100000000))) {
        sendJson(response, 400, { error: "Bitte prüfe Artikel, Kategorie, Einheit und Eröffnungsbestand." });
        return;
      }
      if (accessoryIds.length) {
        const placeholders = accessoryIds.map(() => "?").join(",");
        const existingCount = database.prepare(
          `SELECT COUNT(*) AS count FROM inventory_items WHERE id IN (${placeholders})`
        ).get(...accessoryIds).count;
        if (existingCount !== accessoryIds.length) {
          sendJson(response, 400, { error: "Mindestens ein Zubehörartikel wurde nicht gefunden." });
          return;
        }
      }
      const creator = database.prepare("SELECT email FROM users WHERE id = ?").get(session.userId);
      const now = new Date().toISOString();
      const result = database.prepare(`
        INSERT INTO inventory_items (
          name, category, equipment_category_id, description, quantity, unit,
          article_number, manufacturer, model, serial_number, location,
          purchase_date, purchase_price_cents, maintenance_date, supplier, notes,
          machine_status, responsible_person, inspection_date, cost_center,
          insurance_name, insurance_number, spare_parts, qr_code_token,
          created_by, created_by_email, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        name, category, equipmentCategoryId, description, quantity, unit,
        articleNumber, manufacturer, model, serialNumber, location,
        purchaseDate, purchasePriceCents, maintenanceDate, supplier, notes,
        machineStatus, responsiblePerson, inspectionDate, costCenter,
        insuranceName, insuranceNumber, spareParts, qrCodeToken,
        session.userId, creator.email, now, now
      );
      const itemId = Number(result.lastInsertRowid);
      if (accessoryIds.length) {
        const placeholders = accessoryIds.map(() => "?").join(",");
        const addAccessory = database.prepare(`
          INSERT INTO inventory_item_accessories (item_id, accessory_item_id)
          VALUES (?, ?)
        `);
        for (const accessoryId of accessoryIds) addAccessory.run(itemId, accessoryId);
      }
      sendJson(response, 201, {
        id: itemId,
        message: "Bestandsartikel angelegt. Der Eröffnungsbestand ist mit Ersteller und Zeitstempel gespeichert."
      });
      return;
    }

    const inventoryItemMatch = pathname.match(/^\/api\/inventory\/items\/(\d+)$/);
    if (method === "PATCH" && inventoryItemMatch) {
      const session = requireUser(request, response, true);
      if (!session) return;
      const body = await readJson(request);
      const name = cleanText(body.name, 100);
      const category = cleanText(body.category, 40);
      const equipmentCategoryId = body.equipmentCategoryId === undefined ||
        body.equipmentCategoryId === null || body.equipmentCategoryId === ""
        ? null
        : body.equipmentCategoryId;
      const description = cleanText(body.description || "", 500);
      const unit = cleanText(body.unit, 30);
      const articleNumber = cleanText(body.articleNumber || "", 80);
      const manufacturer = cleanText(body.manufacturer || "", 100);
      const model = cleanText(body.model || "", 100);
      const serialNumber = cleanText(body.serialNumber || "", 100);
      const location = cleanText(body.location || "", 100);
      const purchaseDate = validInventoryDate(body.purchaseDate);
      const purchasePriceCents = body.purchasePriceCents === undefined ||
        body.purchasePriceCents === null || body.purchasePriceCents === ""
        ? null
        : body.purchasePriceCents;
      const maintenanceDate = validInventoryDate(body.maintenanceDate);
      const supplier = cleanText(body.supplier || "", 100);
      const notes = cleanText(body.notes || "", 500);
      const machineStatus = cleanText(body.machineStatus || "einsatzbereit", 30);
      const responsiblePerson = cleanText(body.responsiblePerson || "", 100);
      const inspectionDate = validInventoryDate(body.inspectionDate);
      const costCenter = cleanText(body.costCenter || "", 100);
      const insuranceName = cleanText(body.insuranceName || "", 100);
      const insuranceNumber = cleanText(body.insuranceNumber || "", 100);
      const spareParts = cleanText(body.spareParts || "", 500);
      const qrCodeToken = cleanText(body.qrCodeToken || "", 80) || randomUUID();
      const accessoryIds = Array.isArray(body.accessoryIds) ? body.accessoryIds : [];
      if (!name || name.length < 2 || !category || !INVENTORY_CATEGORIES.has(category) ||
          (equipmentCategoryId !== null &&
            (category !== "Maschinen/Geräte" ||
              !Number.isSafeInteger(equipmentCategoryId) ||
              equipmentCategoryId === equipmentCategoryRootId ||
              !isEquipmentCategoryInTree(equipmentCategoryId))) ||
          description === null || !unit ||
          articleNumber === null || manufacturer === null || model === null ||
          serialNumber === null || location === null || purchaseDate === null ||
          maintenanceDate === null || supplier === null || notes === null ||
          !MACHINE_STATUSES.has(machineStatus) ||
          responsiblePerson === null || inspectionDate === null || costCenter === null ||
          insuranceName === null || insuranceNumber === null || spareParts === null ||
          qrCodeToken === null ||
          (purchasePriceCents !== null &&
            (!Number.isInteger(purchasePriceCents) || purchasePriceCents < 0 || purchasePriceCents > 100000000))) {
        sendJson(response, 400, { error: "Bitte prüfe Artikel, Kategorie, Einheit und Beschreibung." });
        return;
      }
      const result = database.prepare(`
        UPDATE inventory_items
        SET name = ?, category = ?, equipment_category_id = ?, description = ?, unit = ?,
            article_number = ?, manufacturer = ?, model = ?, serial_number = ?, location = ?,
            purchase_date = ?, purchase_price_cents = ?, maintenance_date = ?, supplier = ?, notes = ?,
            machine_status = ?, responsible_person = ?, inspection_date = ?, cost_center = ?,
            insurance_name = ?, insurance_number = ?, spare_parts = ?, qr_code_token = ?,
            updated_at = ?
        WHERE id = ?
      `).run(
        name, category, equipmentCategoryId, description, unit,
        articleNumber, manufacturer, model, serialNumber, location,
        purchaseDate, purchasePriceCents, maintenanceDate, supplier, notes,
        machineStatus, responsiblePerson, inspectionDate, costCenter,
        insuranceName, insuranceNumber, spareParts, qrCodeToken,
        new Date().toISOString(), Number(inventoryItemMatch[1])
      );
      if (result.changes === 0) {
        sendJson(response, 404, { error: "Dieser Bestandsartikel wurde nicht gefunden." });
        return;
      }
      const itemId = Number(inventoryItemMatch[1]);
      if (accessoryIds.includes(itemId)) {
        sendJson(response, 400, { error: "Ein Artikel kann nicht sich selbst als Zubehör zugeordnet werden." });
        return;
      }
      if (accessoryIds.length) {
        const placeholders = accessoryIds.map(() => "?").join(",");
        const existingCount = database.prepare(
          `SELECT COUNT(*) AS count FROM inventory_items WHERE id IN (${placeholders})`
        ).get(...accessoryIds).count;
        if (existingCount !== accessoryIds.length) {
          sendJson(response, 400, { error: "Mindestens ein Zubehörartikel wurde nicht gefunden." });
          return;
        }
      }
      database.exec("BEGIN");
      try {
        database.prepare("DELETE FROM inventory_item_accessories WHERE item_id = ?").run(itemId);
        const addAccessory = database.prepare(`
          INSERT INTO inventory_item_accessories (item_id, accessory_item_id)
          VALUES (?, ?)
        `);
        for (const accessoryId of accessoryIds) addAccessory.run(itemId, accessoryId);
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
      sendJson(response, 200, { message: "Artikelangaben aktualisiert." });
      return;
    }

    const inventoryPhotoMatch = pathname.match(/^\/api\/inventory\/items\/(\d+)\/photo$/);
    if (inventoryPhotoMatch && method === "GET") {
      if (!requireUser(request, response)) return;
      const item = database.prepare(`
        SELECT photo_data, photo_type FROM inventory_items WHERE id = ?
      `).get(Number(inventoryPhotoMatch[1]));
      if (!item || !item.photo_data) {
        sendJson(response, 404, { error: "Für diesen Artikel ist kein Foto hinterlegt." });
        return;
      }
      response.writeHead(200, {
        "Content-Type": item.photo_type,
        "Content-Length": item.photo_data.length,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff"
      });
      response.end(item.photo_data);
      return;
    }

    if (inventoryPhotoMatch && method === "POST") {
      if (!requireUser(request, response, true)) return;
      const body = await readJson(request, MAX_IMAGE_BODY_BYTES);
      const dataUrl = cleanText(body.dataUrl, MAX_IMAGE_BODY_BYTES);
      const match = dataUrl && dataUrl.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
      if (!match) {
        sendJson(response, 400, { error: "Lade bitte ein JPEG-, PNG- oder WebP-Foto hoch." });
        return;
      }
      const photo = Buffer.from(match[2], "base64");
      if (!photo.length || photo.length > MAX_INVENTORY_PHOTO_BYTES ||
          photo.toString("base64") !== match[2]) {
        sendJson(response, 413, { error: "Das Foto ist leer, ungültig oder größer als 1,5 MB." });
        return;
      }
      const photoType = inventoryPhotoType(photo);
      if (!photoType || photoType !== `image/${match[1]}`) {
        sendJson(response, 400, { error: "Der Dateityp stimmt nicht mit dem Bildinhalt überein." });
        return;
      }
      const now = new Date().toISOString();
      const result = database.prepare(`
        UPDATE inventory_items
        SET photo_data = ?, photo_type = ?, photo_updated_at = ?, updated_at = ?
        WHERE id = ?
      `).run(photo, photoType, now, now, Number(inventoryPhotoMatch[1]));
      if (result.changes === 0) {
        sendJson(response, 404, { error: "Dieser Bestandsartikel wurde nicht gefunden." });
        return;
      }
      sendJson(response, 200, { message: "Artikelbild gespeichert.", photoUpdatedAt: now });
      return;
    }

    const machinePhotosMatch = pathname.match(/^\/api\/inventory\/items\/(\d+)\/photos(?:\/(\d+))?$/);
    if (machinePhotosMatch) {
      const session = requireUser(request, response, method !== "GET");
      if (!session) return;
      const itemId = Number(machinePhotosMatch[1]);
      const photoId = machinePhotosMatch[2] ? Number(machinePhotosMatch[2]) : null;
      const item = database.prepare("SELECT id, category FROM inventory_items WHERE id = ?").get(itemId);
      if (!item || !["Maschinen/Geräte", "Maschinen", "Werkzeug"].includes(item.category)) {
        sendJson(response, 404, { error: "Diese Maschine oder dieses Werkzeug wurde nicht gefunden." });
        return;
      }

      if (method === "GET" && photoId === null) {
        const photos = database.prepare(`
          SELECT id, item_id, captured_at, occasion, note, file_name, photo_type,
            uploaded_by_email, uploaded_at
          FROM machine_photos
          WHERE item_id = ?
          ORDER BY captured_at DESC, id DESC
        `).all(itemId).map((photo) => ({
          ...photo,
          photo_url: `/api/inventory/items/${itemId}/photos/${photo.id}`
        }));
        sendJson(response, 200, { photos });
        return;
      }

      if (method === "GET" && photoId !== null) {
        const photo = database.prepare(`
          SELECT photo_data, photo_type FROM machine_photos
          WHERE id = ? AND item_id = ?
        `).get(photoId, itemId);
        if (!photo) {
          sendJson(response, 404, { error: "Dieses Dokumentationsfoto wurde nicht gefunden." });
          return;
        }
        response.writeHead(200, {
          "Content-Type": photo.photo_type,
          "Content-Length": photo.photo_data.length,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff"
        });
        response.end(photo.photo_data);
        return;
      }

      if (method === "POST" && photoId === null) {
        const body = await readJson(request, MAX_IMAGE_BODY_BYTES);
        const capturedAt = validInventoryDate(body.capturedAt);
        const occasion = cleanText(body.occasion, 120);
        const note = cleanText(body.note || "", 500);
        const fileName = cleanText(body.fileName || "Dokumentationsfoto", 150);
        const dataUrl = cleanText(body.dataUrl, MAX_IMAGE_BODY_BYTES);
        const match = dataUrl && dataUrl.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
        if (capturedAt === null || !capturedAt || !occasion || note === null ||
            !fileName || !match) {
          sendJson(response, 400, { error: "Bitte gib Aufnahmedatum, Anlass und ein gültiges Foto an." });
          return;
        }
        const photo = Buffer.from(match[2], "base64");
        if (!photo.length || photo.length > MAX_INVENTORY_PHOTO_BYTES ||
            photo.toString("base64") !== match[2]) {
          sendJson(response, 413, { error: "Das Foto ist leer, ungültig oder größer als 1,5 MB." });
          return;
        }
        const photoType = inventoryPhotoType(photo);
        if (!photoType || photoType !== `image/${match[1]}`) {
          sendJson(response, 400, { error: "Der Dateityp stimmt nicht mit dem Bildinhalt überein." });
          return;
        }
        const creator = database.prepare("SELECT email FROM users WHERE id = ?").get(session.userId);
        const uploadedAt = new Date().toISOString();
        const result = database.prepare(`
          INSERT INTO machine_photos (
            item_id, captured_at, occasion, note, file_name, photo_data, photo_type,
            uploaded_by, uploaded_by_email, uploaded_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(itemId, capturedAt, occasion, note, fileName, photo, photoType,
          session.userId, creator.email, uploadedAt);
        sendJson(response, 201, {
          id: Number(result.lastInsertRowid),
          message: "Dokumentationsfoto mit Aufnahmedatum und Anlass gespeichert."
        });
        return;
      }
    }

    const machineLoanReturnMatch = pathname.match(/^\/api\/inventory\/items\/(\d+)\/loans\/(\d+)\/return$/);
    if (machineLoanReturnMatch && method === "PATCH") {
      const session = requireUser(request, response, true);
      if (!session) return;
      const itemId = Number(machineLoanReturnMatch[1]);
      const loanId = Number(machineLoanReturnMatch[2]);
      const loan = database.prepare(`
        SELECT id, returned_at FROM machine_loans WHERE id = ? AND item_id = ?
      `).get(loanId, itemId);
      if (!loan) {
        sendJson(response, 404, { error: "Diese Ausleihe wurde nicht gefunden." });
        return;
      }
      if (loan.returned_at) {
        sendJson(response, 409, { error: "Diese Ausleihe ist bereits zurückgegeben." });
        return;
      }
      const body = await readJson(request);
      const returnedAt = validInventoryDate(body.returnedAt);
      if (!returnedAt) {
        sendJson(response, 400, { error: "Bitte ein gültiges Rückgabedatum angeben." });
        return;
      }
      database.prepare(`
        UPDATE machine_loans SET returned_at = ?
        WHERE id = ? AND item_id = ?
      `).run(returnedAt, loanId, itemId);
      sendJson(response, 200, { message: "Rückgabe erfasst." });
      return;
    }

    const machineHistoryMatch = pathname.match(/^\/api\/inventory\/items\/(\d+)\/(loans|maintenance|documents)$/);
    if (machineHistoryMatch) {
      const itemId = Number(machineHistoryMatch[1]);
      const kind = machineHistoryMatch[2];
      if (!requireUser(request, response)) return;
      const item = database.prepare("SELECT id, category FROM inventory_items WHERE id = ?").get(itemId);
      if (!item) {
        sendJson(response, 404, { error: "Dieser Bestandseintrag wurde nicht gefunden." });
        return;
      }
      if (method === "GET") {
        const table = kind === "loans" ? "machine_loans"
          : kind === "maintenance" ? "machine_maintenance"
          : "machine_documents";
        const rows = database.prepare(`SELECT * FROM ${table} WHERE item_id = ? ORDER BY id DESC`).all(itemId);
        sendJson(response, 200, { [kind]: rows });
        return;
      }
      if (method === "POST") {
        const session = requireUser(request, response, true);
        if (!session) return;
        const body = await readJson(request);
        const creator = database.prepare("SELECT email FROM users WHERE id = ?").get(session.userId);
        const now = new Date().toISOString();
        if (kind === "loans") {
          const borrower = cleanText(body.borrower, 100);
          const borrowedAt = validInventoryDate(body.borrowedAt);
          const dueAt = validInventoryDate(body.dueAt);
          const note = cleanText(body.note || "", 500);
          if (!borrower || borrowedAt === null || dueAt === null || note === null) {
            sendJson(response, 400, { error: "Bitte prüfe Ausleiheperson, Datum und Notiz." });
            return;
          }
          database.prepare(`
            INSERT INTO machine_loans (
              item_id, borrower, borrowed_at, due_at, returned_at, note,
              created_by, created_by_email, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(itemId, borrower, borrowedAt, dueAt, "", note, session.userId, creator.email, now);
          sendJson(response, 201, { message: "Ausleihe erfasst." });
          return;
        }
        if (kind === "maintenance") {
          const maintenanceType = cleanText(body.maintenanceType, 60);
          const maintenanceDate = validInventoryDate(body.maintenanceDate);
          const description = cleanText(body.description || "", 1000);
          const performedBy = cleanText(body.performedBy || "", 100);
          const documentUrl = cleanText(body.documentUrl || "", 1000);
          const costCents = body.costCents === null || body.costCents === undefined || body.costCents === ""
            ? null : body.costCents;
          if (!maintenanceType || maintenanceDate === null || description === null ||
              performedBy === null || documentUrl === null ||
              (costCents !== null && (!Number.isInteger(costCents) || costCents < 0 || costCents > 100000000))) {
            sendJson(response, 400, { error: "Bitte prüfe Wartungsart, Datum, Kosten und Angaben." });
            return;
          }
          database.prepare(`
            INSERT INTO machine_maintenance (
              item_id, maintenance_type, maintenance_date, description, cost_cents,
              performed_by, document_url, created_by, created_by_email, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(itemId, maintenanceType, maintenanceDate, description, costCents,
            performedBy, documentUrl, session.userId, creator.email, now);
          sendJson(response, 201, { message: "Wartung erfasst." });
          return;
        }
        const title = cleanText(body.title, 100);
        const documentUrl = cleanText(body.documentUrl, 1000);
        const note = cleanText(body.note || "", 500);
        if (!title || !documentUrl || note === null) {
          sendJson(response, 400, { error: "Bitte prüfe Titel und Dokumentlink." });
          return;
        }
        database.prepare(`
          INSERT INTO machine_documents (
            item_id, title, document_url, note, created_by, created_by_email, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(itemId, title, documentUrl, note, session.userId, creator.email, now);
        sendJson(response, 201, { message: "Dokumentverweis gespeichert." });
        return;
      }
    }

    if (method === "GET" && pathname === "/api/inventory/changes") {
      const session = requireUser(request, response);
      if (!session) return;
      const query = `
        SELECT * FROM inventory_changes
        ${session.role === "admin" ? "" : "WHERE requested_by = ?"}
        ORDER BY
          CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,
          created_at DESC
      `;
      const changes = session.role === "admin"
        ? database.prepare(query).all()
        : database.prepare(query).all(session.userId);
      sendJson(response, 200, { changes });
      return;
    }

    if (method === "POST" && pathname === "/api/inventory/changes") {
      const session = requireUser(request, response);
      if (!session) return;
      const body = await readJson(request);
      const itemId = body.itemId;
      const changeType = body.changeType;
      const quantity = validInventoryQuantity(body.quantity, changeType === "count");
      const reason = cleanText(body.reason, 200);
      const note = cleanText(body.note || "", 500);
      if (!Number.isInteger(itemId) || !["in", "out", "count"].includes(changeType) ||
          quantity === null || (changeType !== "count" && quantity === 0) ||
          !reason || reason.length < 2 || note === null) {
        sendJson(response, 400, { error: "Bitte prüfe Artikel, Bewegungsart, Menge und Anlass." });
        return;
      }
      const item = database.prepare(`
        SELECT id, name, category, unit FROM inventory_items WHERE id = ?
      `).get(itemId);
      if (!item) {
        sendJson(response, 404, { error: "Dieser Bestandsartikel wurde nicht gefunden." });
        return;
      }
      const requester = database.prepare("SELECT email FROM users WHERE id = ? AND active = 1")
        .get(session.userId);
      if (!requester) {
        sendJson(response, 401, { error: "Dein Teamkonto ist nicht mehr aktiv." });
        return;
      }
      const now = new Date().toISOString();
      const result = database.prepare(`
        INSERT INTO inventory_changes (
          item_id, item_name, category, unit, change_type, change_quantity,
          reason, note, requested_by, requester_email, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        item.id, item.name, item.category, item.unit, changeType, quantity,
        reason, note, session.userId, requester.email, now
      );
      sendJson(response, 201, {
        id: Number(result.lastInsertRowid),
        message: "Bestandsänderung zur Prüfung eingereicht. Der aktuelle Bestand bleibt bis zur Freigabe unverändert."
      });
      return;
    }

    const inventoryChangeMatch = pathname.match(/^\/api\/inventory\/changes\/(\d+)$/);
    if (method === "PATCH" && inventoryChangeMatch) {
      const session = requireUser(request, response, true);
      if (!session) return;
      const body = await readJson(request);
      const status = body.status;
      const reviewerNote = cleanText(body.reviewerNote || "", 500);
      if (!["approved", "rejected"].includes(status) || reviewerNote === null) {
        sendJson(response, 400, { error: "Bitte prüfe Freigabe und Prüfernotiz." });
        return;
      }

      const changeId = Number(inventoryChangeMatch[1]);
      const existing = database.prepare(`
        SELECT * FROM inventory_changes WHERE id = ?
      `).get(changeId);
      if (!existing) {
        sendJson(response, 404, { error: "Diese Bestandsänderung wurde nicht gefunden." });
        return;
      }
      if (existing.status !== "pending") {
        sendJson(response, 409, { error: "Diese Bestandsänderung wurde bereits geprüft." });
        return;
      }
      const reviewer = database.prepare("SELECT email FROM users WHERE id = ?").get(session.userId);
      database.exec("BEGIN IMMEDIATE");
      let transactionOpen = true;
      try {
        let quantityBefore = null;
        let quantityAfter = null;
        if (status === "approved") {
          const item = database.prepare(`
            SELECT quantity FROM inventory_items WHERE id = ?
          `).get(existing.item_id);
          if (!item) {
            database.exec("ROLLBACK");
            transactionOpen = false;
            sendJson(response, 404, { error: "Der Bestandsartikel existiert nicht mehr." });
            return;
          }
          quantityBefore = item.quantity;
          if (existing.change_type === "in") quantityAfter = quantityBefore + existing.change_quantity;
          else if (existing.change_type === "out") quantityAfter = quantityBefore - existing.change_quantity;
          else quantityAfter = existing.change_quantity;
          quantityAfter = Math.round(quantityAfter * 1000) / 1000;
          if (quantityAfter < 0 || quantityAfter > 1000000) {
            database.exec("ROLLBACK");
            transactionOpen = false;
            sendJson(response, 409, {
              error: quantityAfter < 0
                ? "Die Entnahme ist größer als der aktuelle Bestand."
                : "Der freizugebende Bestand wäre größer als zulässig."
            });
            return;
          }
          database.prepare(`
            UPDATE inventory_items SET quantity = ?, updated_at = ? WHERE id = ?
          `).run(quantityAfter, new Date().toISOString(), existing.item_id);
        }

        const now = new Date().toISOString();
        const result = database.prepare(`
          UPDATE inventory_changes
          SET status = ?, quantity_before = ?, quantity_after = ?,
            reviewer_id = ?, reviewer_email = ?, reviewer_note = ?, reviewed_at = ?
          WHERE id = ? AND status = 'pending'
        `).run(
          status,
          quantityBefore,
          quantityAfter,
          session.userId,
          reviewer.email,
          reviewerNote,
          now,
          changeId
        );
        if (result.changes === 0) {
          database.exec("ROLLBACK");
          transactionOpen = false;
          sendJson(response, 409, { error: "Die Änderung wurde zwischenzeitlich geprüft." });
          return;
        }
        database.exec("COMMIT");
        transactionOpen = false;
        sendJson(response, 200, {
          message: status === "approved"
            ? "Bestandsänderung geprüft und verbucht."
            : "Bestandsänderung abgelehnt; der Bestand bleibt unverändert."
        });
      } catch (error) {
        if (transactionOpen) database.exec("ROLLBACK");
        throw error;
      }
      return;
    }

    if (method === "GET" && pathname === "/api/menu/manage") {
      if (!requireUser(request, response, true)) return;
      const items = database.prepare(`
        SELECT menu_items.*, menu_subcategories.name AS subcategory_name
        FROM menu_items
        LEFT JOIN menu_subcategories ON menu_subcategories.id = menu_items.subcategory_id
        ORDER BY menu_items.active DESC, menu_items.category, menu_subcategories.id, menu_items.name
      `).all();
      sendJson(response, 200, { items: items.map(serializeMenuItem) });
      return;
    }

    if (method === "POST" && pathname === "/api/menu") {
      const session = requireUser(request, response, true);
      if (!session) return;
      const body = await readJson(request);
      const item = validateMenuItem(body);
      if (!item) {
        sendJson(response, 400, { error: "Bitte gib Kategorie, Artikel, Preis und eine gültige Freigabe an." });
        return;
      }
      if (item.active && item.variants.every((variant) => variant.price_cents === 0)) {
        sendJson(response, 400, {
          error: "Vor dem Online-Stellen bitte einen freigegebenen Verkaufspreis größer 0 eintragen."
        });
        return;
      }
      const now = new Date().toISOString();
      const result = database.prepare(`
        INSERT INTO menu_items (
          category, subcategory_id, name, size, price_cents, sales_options, supplier_url,
          requires_sale_price, image_url,
          ingredients, allergens, additives, nutrition, active, updated_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        item.category,
        item.subcategory_id,
        item.name,
        item.size,
        item.variants[0].price_cents,
        JSON.stringify(item.variants),
        item.supplier_url,
        Number(item.variants.every((variant) => variant.price_cents === 0)),
        item.image_url,
        item.ingredients,
        item.allergens,
        item.additives,
        item.nutrition,
        Number(item.active),
        session.userId,
        now,
        now
      );
      sendJson(response, 201, { id: Number(result.lastInsertRowid), message: "Angebot gespeichert." });
      return;
    }

    const menuMatch = pathname.match(/^\/api\/menu\/(\d+)$/);
    if (menuMatch && method === "PATCH") {
      const session = requireUser(request, response, true);
      if (!session) return;
      const body = await readJson(request);
      const item = validateMenuItem(body);
      if (!item) {
        sendJson(response, 400, { error: "Bitte gib Kategorie, Artikel, Preis und eine gültige Freigabe an." });
        return;
      }
      if (item.active && item.variants.every((variant) => variant.price_cents === 0)) {
        sendJson(response, 400, {
          error: "Vor dem Online-Stellen bitte einen freigegebenen Verkaufspreis größer 0 eintragen."
        });
        return;
      }
      const currentItem = database.prepare("SELECT supplier_url FROM menu_items WHERE id = ?")
        .get(Number(menuMatch[1]));
      if (!currentItem) {
        sendJson(response, 404, { error: "Dieser Angebotseintrag wurde nicht gefunden." });
        return;
      }
      const sourceChanged = currentItem.supplier_url !== item.supplier_url;
      const sourceFields = sourceChanged
        ? { image_url: "", ingredients: "", allergens: "", additives: "", nutrition: "" }
        : item;
      const result = database.prepare(`
        UPDATE menu_items
        SET category = ?, subcategory_id = ?, name = ?, size = ?, price_cents = ?, sales_options = ?,
            supplier_url = ?, requires_sale_price = ?,
            supplier_price_cents = CASE WHEN ? = 1 THEN NULL ELSE supplier_price_cents END,
            supplier_previous_price_cents = CASE WHEN ? = 1 THEN NULL ELSE supplier_previous_price_cents END,
            supplier_checked_at = CASE WHEN ? = 1 THEN NULL ELSE supplier_checked_at END,
            supplier_status = CASE WHEN ? = 1 THEN '' ELSE supplier_status END,
            supplier_error = CASE WHEN ? = 1 THEN '' ELSE supplier_error END,
            image_url = ?, ingredients = ?, allergens = ?, additives = ?,
            nutrition = ?, active = ?, updated_by = ?, updated_at = ?
        WHERE id = ?
      `).run(
        item.category,
        item.subcategory_id,
        item.name,
        item.size,
        item.variants[0].price_cents,
        JSON.stringify(item.variants),
        item.supplier_url,
        Number(item.variants.every((variant) => variant.price_cents === 0)),
        Number(sourceChanged),
        Number(sourceChanged),
        Number(sourceChanged),
        Number(sourceChanged),
        Number(sourceChanged),
        sourceFields.image_url,
        sourceFields.ingredients,
        sourceFields.allergens,
        sourceFields.additives,
        sourceFields.nutrition,
        Number(item.active),
        session.userId,
        new Date().toISOString(),
        Number(menuMatch[1])
      );
      if (result.changes === 0) {
        sendJson(response, 404, { error: "Dieser Angebotseintrag wurde nicht gefunden." });
        return;
      }
      sendJson(response, 200, { message: "Angebot aktualisiert." });
      return;
    }

    if (method === "POST" && pathname === "/api/menu/import-water-catalog") {
      const session = requireUser(request, response, true);
      if (!session) return;
      if (syncingWaterCatalog) {
        sendJson(response, 409, { error: "Der Wasser-Katalog wird bereits aktualisiert." });
        return;
      }
      syncingWaterCatalog = true;
      try {
        const result = await syncSupplierWaterCatalog(session.userId);
        sendJson(response, 200, {
          ...result,
          message:
            `Wasserquelle abgeglichen: ${result.total} gefunden, ${result.inserted} neu übernommen, ` +
            `${result.updated} aktualisiert, ${result.failed} Produktseiten fehlgeschlagen. ` +
            "Neue Artikel bleiben verborgen, bis Verkaufspreis und Freigabe gesetzt sind."
        });
      } catch (error) {
        sendJson(response, error.statusCode || 502, {
          error: cleanText(error.message, 300) || "Der Wasser-Katalog konnte nicht aktualisiert werden."
        });
      } finally {
        syncingWaterCatalog = false;
      }
      return;
    }

    const supplierCheckMatch = pathname.match(/^\/api\/menu\/(\d+)\/check-source$/);
    if (method === "POST" && supplierCheckMatch) {
      if (!requireUser(request, response, true)) return;
      let result;
      try {
        result = await checkSupplierPrice(Number(supplierCheckMatch[1]));
      } catch (error) {
        sendJson(response, error.statusCode || 502, {
          error: cleanText(error.message, 300) || "Die Produktquelle konnte nicht geprüft werden."
        });
        return;
      }
      sendJson(response, 200, {
        ...result,
        message: result.changed
          ? "Anbieterpreis geändert. Die Änderung muss intern geprüft werden."
          : "Quellenprüfung abgeschlossen. Der Verkaufspreis für Gäste bleibt unverändert."
      });
      return;
    }

    const supplierAcknowledgeMatch = pathname.match(/^\/api\/menu\/(\d+)\/acknowledge-source$/);
    if (method === "POST" && supplierAcknowledgeMatch) {
      if (!requireUser(request, response, true)) return;
      const result = database.prepare(`
        UPDATE menu_items
        SET supplier_status = 'Geprüft', supplier_error = ''
        WHERE id = ? AND supplier_status = 'Änderung prüfen'
      `).run(Number(supplierAcknowledgeMatch[1]));
      if (result.changes === 0) {
        sendJson(response, 409, { error: "Für diesen Artikel liegt keine offene Preisänderung vor." });
        return;
      }
      sendJson(response, 200, {
        message: "Änderung zur Kenntnis genommen. Der Verkaufspreis wurde nicht verändert."
      });
      return;
    }

    if (method === "GET" && pathname === "/api/bookings") {
      if (!requireUser(request, response)) return;
      const rows = database.prepare(`
        SELECT bookings.*, facilities.name AS facility_name,
          facility_handovers.keys_given_at, facility_handovers.keys_given_by,
          facility_handovers.key_recipient_name, facility_handovers.recipient_id_checked,
          facility_handovers.keys_returned_at, facility_handovers.keys_returned_by,
          facility_handovers.notes AS handover_notes,
          booking_condition_reports.condition_level AS condition_level,
          booking_condition_reports.notes AS condition_notes,
          booking_condition_reports.updated_by_email AS condition_updated_by,
          booking_condition_reports.updated_at AS condition_updated_at,
          guest_feedback.place_rating AS guest_place_rating,
          guest_feedback.food_rating AS guest_food_rating,
          guest_feedback.service_rating AS guest_service_rating,
          guest_feedback.overall_rating AS guest_overall_rating,
          guest_feedback.comment AS guest_feedback_comment,
          guest_feedback.submitted_at AS guest_feedback_submitted_at
        FROM bookings LEFT JOIN facilities ON facilities.id = bookings.facility_id
        LEFT JOIN facility_handovers ON facility_handovers.booking_id = bookings.id
        LEFT JOIN booking_condition_reports
          ON booking_condition_reports.booking_id = bookings.id
        LEFT JOIN guest_feedback ON guest_feedback.booking_id = bookings.id
        ORDER BY
          CASE bookings.status WHEN 'pending' THEN 0 WHEN 'confirmed' THEN 1 ELSE 2 END,
          bookings.requested_date ASC,
          bookings.created_at DESC
      `).all();
      const cateringRequests = database.prepare(`
        SELECT * FROM guest_catering_requests ORDER BY created_at DESC
      `).all().map(serializeCateringRequest);
      sendJson(response, 200, {
        bookings: rows.map((row) => ({
          ...serializeBooking(row),
          catering_requests: cateringRequests.filter((request) => request.bookingId === row.id),
          key_recipient_name: row.key_recipient_name || "",
          recipient_id_checked: Boolean(row.recipient_id_checked),
          condition_report: row.condition_level
            ? {
              conditionLevel: row.condition_level,
              notes: row.condition_notes,
              updatedBy: row.condition_updated_by,
              updatedAt: row.condition_updated_at
            }
            : null,
          guest_feedback: row.guest_feedback_submitted_at
            ? {
              placeRating: row.guest_place_rating,
              foodRating: row.guest_food_rating,
              serviceRating: row.guest_service_rating,
              overallRating: row.guest_overall_rating,
              comment: row.guest_feedback_comment,
              submittedAt: row.guest_feedback_submitted_at
            }
            : null
        }))
      });
      return;
    }

    const cateringDecisionMatch = pathname.match(
      /^\/api\/bookings\/([0-9a-f-]{36})\/catering-requests\/([0-9a-f-]{36})$/i
    );
    if (method === "PATCH" && cateringDecisionMatch) {
      const session = requireUser(request, response);
      if (!session) return;
      const body = await readJson(request);
      if (!["confirmed", "rejected"].includes(body.status)) {
        sendJson(response, 400, { error: "Bitte bestätige oder lehne die Verpflegungsanfrage ab." });
        return;
      }
      const requestRow = database.prepare(`
        SELECT cr.*, b.status AS booking_status, b.requested_date, b.menu_items AS booking_menu_items
        FROM guest_catering_requests cr JOIN bookings b ON b.id = cr.booking_id
        WHERE cr.id = ? AND cr.booking_id = ?
      `).get(cateringDecisionMatch[2], cateringDecisionMatch[1]);
      if (!requestRow) {
        sendJson(response, 404, { error: "Die Verpflegungsanfrage wurde nicht gefunden." });
        return;
      }
      if (requestRow.status !== "pending") {
        sendJson(response, 409, { error: "Diese Verpflegungsanfrage wurde bereits bearbeitet." });
        return;
      }
      if (body.status === "confirmed" &&
          (requestRow.booking_status === "rejected" || requestRow.requested_date < currentBerlinDate())) {
        sendJson(response, 409, { error: "Für diese Buchung kann die Verpflegung nicht mehr bestätigt werden." });
        return;
      }
      const now = new Date().toISOString();
      database.exec("BEGIN");
      try {
        if (body.status === "confirmed") {
          const menuItems = JSON.parse(requestRow.booking_menu_items).concat(JSON.parse(requestRow.menu_items));
          database.prepare(`
            UPDATE bookings SET food_mode = 'request', menu_items = ?, updated_at = ? WHERE id = ?
          `).run(JSON.stringify(menuItems), now, requestRow.booking_id);
        }
        database.prepare(`
          UPDATE guest_catering_requests SET status = ?, updated_at = ?, updated_by_email = ?
          WHERE id = ? AND status = 'pending'
        `).run(body.status, now, session.email, requestRow.id);
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
      sendJson(response, 200, {
        message: body.status === "confirmed" ? "Verpflegung bestätigt und zur Buchung hinzugefügt." : "Verpflegungsanfrage abgelehnt."
      });
      return;
    }

    const bookingMatch = pathname.match(/^\/api\/bookings\/([0-9a-f-]{36})$/i);
    if (method === "PATCH" && bookingMatch) {
      if (!requireUser(request, response)) return;
      const body = await readJson(request);
      const status = body.status;
      const staffNote = cleanText(body.staffNote || "", 1000);
      if (!["pending", "confirmed", "rejected"].includes(status) || staffNote === null) {
        sendJson(response, 400, { error: "Bitte prüfe Status und interne Notiz." });
        return;
      }
      const result = database.prepare(`
        UPDATE bookings
        SET status = ?, staff_note = ?, updated_at = ?
        WHERE id = ?
      `).run(status, staffNote, new Date().toISOString(), bookingMatch[1]);
      if (result.changes === 0) {
        sendJson(response, 404, { error: "Diese Buchungsanfrage wurde nicht gefunden." });
        return;
      }
      sendJson(response, 200, { message: "Anfrage aktualisiert." });
      return;
    }

    const conditionReportMatch = pathname.match(
      /^\/api\/bookings\/([0-9a-f-]{36})\/condition$/i
    );
    if (method === "PATCH" && conditionReportMatch) {
      const session = requireUser(request, response);
      if (!session) return;
      const body = await readJson(request);
      const conditionLevel = body.conditionLevel;
      const notes = cleanText(body.notes || "", 500);
      if (!["clean", "light_litter", "heavy_litter"].includes(conditionLevel) ||
          notes === null) {
        sendJson(response, 400, { error: "Bitte wähle den Zustand und prüfe die Notiz." });
        return;
      }
      const booking = database.prepare(`
        SELECT id, facility_id, status, requested_date FROM bookings WHERE id = ?
      `).get(conditionReportMatch[1]);
      if (!booking) {
        sendJson(response, 404, { error: "Diese Buchung wurde nicht gefunden." });
        return;
      }
      if (!booking.facility_id || booking.status !== "confirmed" ||
          booking.requested_date > currentBerlinDate()) {
        sendJson(response, 409, { error: "Der Rückgabebericht ist erst nach einem bestätigten Platzbesuch möglich." });
        return;
      }

      const updatedAt = new Date().toISOString();
      database.prepare(`
        INSERT INTO booking_condition_reports (
          booking_id, condition_level, notes, updated_by, updated_by_email, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(booking_id) DO UPDATE SET
          condition_level = excluded.condition_level,
          notes = excluded.notes,
          updated_by = excluded.updated_by,
          updated_by_email = excluded.updated_by_email,
          updated_at = excluded.updated_at
      `).run(
        booking.id,
        conditionLevel,
        notes,
        session.userId,
        session.email,
        updatedAt
      );
      sendJson(response, 200, { message: "Rückgabebericht gespeichert." });
      return;
    }

    const handoverMatch = pathname.match(/^\/api\/bookings\/([0-9a-f-]{36})\/handover$/i);
    if (method === "PATCH" && handoverMatch) {
      const session = requireUser(request, response);
      if (!session) return;
      const body = await readJson(request);
      const notes = cleanText(body.notes || "", 1000);
      const keyRecipientName = cleanText(body.keyRecipientName || "", 120);
      if (typeof body.keysGiven !== "boolean" ||
          typeof body.keysReturned !== "boolean" ||
          typeof body.recipientIdChecked !== "boolean" ||
          notes === null || keyRecipientName === null ||
          (body.keysGiven && !keyRecipientName)) {
        sendJson(response, 400, { error: "Bitte prüfe Schlüsselstatus, Empfängername, Ausweisangabe und Notiz." });
        return;
      }
      const booking = database.prepare(`
        SELECT id, facility_id, status FROM bookings WHERE id = ?
      `).get(handoverMatch[1]);
      if (!booking) {
        sendJson(response, 404, { error: "Diese Buchung wurde nicht gefunden." });
        return;
      }
      if (!booking.facility_id || booking.status !== "confirmed") {
        sendJson(response, 409, { error: "Die Schlüsselübergabe ist nur für bestätigte Hüttenbuchungen verfügbar." });
        return;
      }
      const existing = database.prepare(`
        SELECT keys_given_at, keys_given_by, keys_returned_at, keys_returned_by
        FROM facility_handovers WHERE booking_id = ?
      `).get(booking.id);
      if (body.keysReturned && (!body.keysGiven || !existing?.keys_given_at)) {
        sendJson(response, 400, { error: "Die Schlüsselrückgabe kann erst nach der Schlüsselübergabe dokumentiert werden." });
        return;
      }
      const now = new Date().toISOString();
      database.prepare(`
        INSERT INTO facility_handovers (
          booking_id, keys_given_at, keys_given_by, key_recipient_name,
          recipient_id_checked, keys_returned_at, keys_returned_by, notes,
          updated_by, updated_by_email, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (booking_id) DO UPDATE SET
          keys_given_at = excluded.keys_given_at,
          keys_given_by = excluded.keys_given_by,
          key_recipient_name = excluded.key_recipient_name,
          recipient_id_checked = excluded.recipient_id_checked,
          keys_returned_at = excluded.keys_returned_at,
          keys_returned_by = excluded.keys_returned_by,
          notes = excluded.notes,
          updated_by = excluded.updated_by,
          updated_by_email = excluded.updated_by_email,
          updated_at = excluded.updated_at
      `).run(
        booking.id,
        body.keysGiven ? (existing?.keys_given_at || now) : "",
        body.keysGiven ? (existing?.keys_given_by || session.email) : "",
        body.keysGiven ? keyRecipientName : "",
        body.keysGiven ? Number(body.recipientIdChecked) : 0,
        body.keysReturned ? (existing?.keys_returned_at || now) : "",
        body.keysReturned ? (existing?.keys_returned_by || session.email) : "",
        notes, session.userId, session.email, now
      );
      sendJson(response, 200, { message: "Schlüsselübergabe aktualisiert." });
      return;
    }

    if (method === "GET" && pathname === "/api/tasks") {
      const session = requireUser(request, response);
      if (!session) return;
      const tasks = session.role === "admin"
        ? database.prepare(`
          SELECT * FROM management_tasks ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END,
            CASE WHEN due_at = '' THEN 1 ELSE 0 END, due_at, id DESC
        `).all()
        : database.prepare(`
          SELECT * FROM management_tasks WHERE assigned_user_id = ?
          ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END,
            CASE WHEN due_at = '' THEN 1 ELSE 0 END, due_at, id DESC
        `).all(session.userId);
      sendJson(response, 200, { tasks });
      return;
    }

    if (method === "POST" && pathname === "/api/tasks") {
      const session = requireUser(request, response);
      if (!session) return;
      const body = await readJson(request);
      const title = cleanText(body.title, 160);
      const dueAt = cleanText(body.dueAt || "", 10);
      if (!title || (dueAt && !/^\d{4}-\d{2}-\d{2}$/.test(dueAt))) {
        sendJson(response, 400, { error: "Bitte gib einen Titel und ein gültiges Fälligkeitsdatum ein." });
        return;
      }
      let assignee = { id: session.userId, email: session.email };
      if (session.role === "admin" && body.assignedEmail) {
        assignee = database.prepare("SELECT id, email FROM users WHERE email = ? AND active = 1")
          .get(cleanText(body.assignedEmail, 254).toLowerCase());
        if (!assignee) {
          sendJson(response, 400, { error: "Das zugewiesene Teamkonto ist nicht aktiv." });
          return;
        }
      }
      const result = database.prepare(`
        INSERT INTO management_tasks
          (title, due_at, assigned_user_id, assigned_email, created_by, created_by_email, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(title, dueAt, assignee.id, assignee.email, session.userId, session.email, new Date().toISOString());
      sendJson(response, 201, { id: Number(result.lastInsertRowid), message: "Aufgabe erstellt." });
      return;
    }

    const taskMatch = pathname.match(/^\/api\/tasks\/(\d+)$/);
    if (method === "PATCH" && taskMatch) {
      const session = requireUser(request, response);
      if (!session) return;
      const task = database.prepare("SELECT * FROM management_tasks WHERE id = ?").get(Number(taskMatch[1]));
      if (!task) {
        sendJson(response, 404, { error: "Aufgabe nicht gefunden." });
        return;
      }
      if (session.role !== "admin" && task.assigned_user_id !== session.userId) {
        sendJson(response, 403, { error: "Diese Aufgabe ist einem anderen Teamkonto zugewiesen." });
        return;
      }
      const body = await readJson(request);
      if (!["open", "done"].includes(body.status)) {
        sendJson(response, 400, { error: "Ungültiger Aufgabenstatus." });
        return;
      }
      database.prepare("UPDATE management_tasks SET status = ?, completed_at = ? WHERE id = ?")
        .run(body.status, body.status === "done" ? new Date().toISOString() : null, task.id);
      sendJson(response, 200, { message: "Aufgabe aktualisiert." });
      return;
    }

    if (method === "GET" && pathname === "/api/facility-maintenance") {
      const session = requireUser(request, response);
      if (!session) return;
      const where = session.role === "admin" ? "" : "WHERE r.reporter_user_id = ?";
      const params = session.role === "admin" ? [] : [session.userId];
      const reports = database.prepare(`
        SELECT r.id, r.facility_id, f.name AS facility_name, r.reporter_email,
          r.description, r.severity, r.status, r.admin_note, r.task_id,
          r.reviewed_by_email, r.created_at, r.updated_at, r.reviewed_at,
          COUNT(p.id) AS photo_count
        FROM facility_maintenance_reports r
        JOIN facilities f ON f.id = r.facility_id
        LEFT JOIN facility_maintenance_photos p ON p.report_id = r.id
        ${where}
        GROUP BY r.id
        ORDER BY CASE r.status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END,
          r.created_at DESC
      `).all(...params).map((report) => ({
        ...report,
        admin_note: session.role === "admin" ? report.admin_note : undefined,
        photos: database.prepare(`
          SELECT id, file_name, photo_type FROM facility_maintenance_photos
          WHERE report_id = ? ORDER BY id
        `).all(report.id)
      }));
      const facilities = database.prepare(`
        SELECT id, name, active FROM facilities ORDER BY name
      `).all();
      sendJson(response, 200, { reports, facilities });
      return;
    }

    if (method === "POST" && pathname === "/api/facility-maintenance") {
      const session = requireUser(request, response);
      if (!session) return;
      const body = await readJson(request, MAX_FACILITY_REPORT_BODY_BYTES);
      const facilityId = Number(body.facilityId);
      const description = cleanText(body.description, 2000);
      const severity = body.severity;
      const photos = body.photos === undefined ? [] : body.photos;
      const facility = Number.isInteger(facilityId) && facilityId > 0
        ? database.prepare("SELECT id FROM facilities WHERE id = ?").get(facilityId)
        : null;
      if (!facility || !description || !["low", "normal", "high"].includes(severity) ||
          !Array.isArray(photos) || photos.length > MAX_FACILITY_PHOTO_COUNT) {
        sendJson(response, 400, { error: "Bitte prüfe Grillplatz, Beschreibung, Dringlichkeit und maximal fünf Fotos." });
        return;
      }
      const parsedPhotos = [];
      for (const payload of photos) {
        const fileName = cleanText(payload?.fileName || "Mängelfoto", 150);
        const dataUrl = cleanText(payload?.dataUrl, MAX_INVENTORY_PHOTO_BYTES * 1.4);
        const match = dataUrl && dataUrl.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
        if (!fileName || !match) {
          sendJson(response, 400, { error: "Bitte lade nur gültige JPEG-, PNG- oder WebP-Fotos hoch." });
          return;
        }
        const photo = Buffer.from(match[2], "base64");
        const photoType = inventoryPhotoType(photo);
        if (!photo.length || photo.length > MAX_INVENTORY_PHOTO_BYTES ||
            photo.toString("base64") !== match[2] || photoType !== `image/${match[1]}`) {
          sendJson(response, 400, { error: "Ein Foto ist ungültig oder größer als 1,5 MB." });
          return;
        }
        parsedPhotos.push({ fileName, photo, photoType });
      }
      const now = new Date().toISOString();
      const createReport = database.prepare(`
        INSERT INTO facility_maintenance_reports (
          facility_id, reporter_user_id, reporter_email, description, severity,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      const addPhoto = database.prepare(`
        INSERT INTO facility_maintenance_photos (
          report_id, file_name, photo_data, photo_type, uploaded_by, uploaded_by_email, uploaded_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      database.exec("BEGIN");
      try {
        const result = createReport.run(
          facilityId, session.userId, session.email, description, severity, now, now
        );
        const reportId = Number(result.lastInsertRowid);
        for (const photo of parsedPhotos) {
          addPhoto.run(reportId, photo.fileName, photo.photo, photo.photoType,
            session.userId, session.email, now);
        }
        database.exec("COMMIT");
        sendJson(response, 201, { id: reportId, message: "Mängelmeldung eingereicht." });
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
      return;
    }

    const facilityMaintenancePhotoMatch =
      pathname.match(/^\/api\/facility-maintenance\/(\d+)\/photos\/(\d+)$/);
    if (method === "GET" && facilityMaintenancePhotoMatch) {
      const session = requireUser(request, response);
      if (!session) return;
      const [reportId, photoId] = facilityMaintenancePhotoMatch.slice(1).map(Number);
      const photo = database.prepare(`
        SELECT p.photo_data, p.photo_type
        FROM facility_maintenance_photos p
        JOIN facility_maintenance_reports r ON r.id = p.report_id
        WHERE p.id = ? AND r.id = ?
          AND (? = 'admin' OR r.reporter_user_id = ?)
      `).get(photoId, reportId, session.role, session.userId);
      if (!photo) {
        sendJson(response, 404, { error: "Dieses Mängelfoto wurde nicht gefunden." });
        return;
      }
      response.writeHead(200, {
        "Content-Type": photo.photo_type,
        "Content-Length": photo.photo_data.length,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff"
      });
      response.end(photo.photo_data);
      return;
    }

    const facilityMaintenanceMatch = pathname.match(/^\/api\/admin\/facility-maintenance\/(\d+)$/);
    if (method === "PATCH" && facilityMaintenanceMatch) {
      const session = requireUser(request, response, true);
      if (!session) return;
      const report = database.prepare(`
        SELECT id, task_id FROM facility_maintenance_reports WHERE id = ?
      `).get(Number(facilityMaintenanceMatch[1]));
      if (!report) {
        sendJson(response, 404, { error: "Mängelmeldung nicht gefunden." });
        return;
      }
      const body = await readJson(request);
      const adminNote = cleanText(body.adminNote || "", 1000);
      const status = body.status;
      if (!["open", "in_progress", "resolved"].includes(status) ||
          adminNote === null ||
          (body.taskId !== undefined &&
            body.taskId !== null &&
            (!Number.isInteger(body.taskId) ||
              !database.prepare("SELECT id FROM management_tasks WHERE id = ?").get(body.taskId)))) {
        sendJson(response, 400, { error: "Bitte prüfe Status, interne Notiz und Aufgabenverknüpfung." });
        return;
      }
      const now = new Date().toISOString();
      let taskId = body.taskId === undefined ? report.task_id : body.taskId;
      database.exec("BEGIN");
      try {
        if (body.createTask === true && !taskId) {
          const task = database.prepare(`
            INSERT INTO management_tasks (
              title, assigned_user_id, assigned_email, created_by, created_by_email,
              created_at
            )
            SELECT ?, ?, ?, ?, ?, ?
            FROM facility_maintenance_reports WHERE id = ?
          `).run(
            `Hüttenmangel #${report.id}`,
            session.userId, session.email, session.userId, session.email, now, report.id
          );
          taskId = Number(task.lastInsertRowid);
        }
        database.prepare(`
          UPDATE facility_maintenance_reports
          SET status = ?, admin_note = ?, task_id = ?, reviewed_by = ?,
            reviewed_by_email = ?, reviewed_at = ?, updated_at = ?
          WHERE id = ?
        `).run(status, adminNote, taskId, session.userId, session.email, now, now, report.id);
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
      sendJson(response, 200, { message: "Mängelmeldung aktualisiert.", taskId });
      return;
    }

    if (method === "GET" && pathname === "/api/admin/facility-calendar") {
      if (!requireUser(request, response, true)) return;
      const month = url.searchParams.get("month");
      const facilityIdValue = url.searchParams.get("facilityId");
      const facilityId = facilityIdValue ? Number(facilityIdValue) : null;
      if (!month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !isIsoDate(`${month}-01`) ||
          (facilityId !== null && (!Number.isInteger(facilityId) || facilityId < 1))) {
        sendJson(response, 400, { error: "Bitte wähle einen gültigen Monat und Grillplatz." });
        return;
      }
      if (facilityId !== null &&
          !database.prepare("SELECT id FROM facilities WHERE id = ?").get(facilityId)) {
        sendJson(response, 404, { error: "Grillplatz nicht gefunden." });
        return;
      }
      const [year, monthNumber] = month.split("-").map(Number);
      const lastDay = new Date(year, monthNumber, 0).getDate();
      const fromDate = `${month}-01`;
      const throughDate = `${month}-${String(lastDay).padStart(2, "0")}`;
      const facilityFilter = facilityId === null ? "" : "AND f.id = ?";
      const query = (sql, params) => database.prepare(sql).all(...params);
      const bookings = query(`
        SELECT b.id, b.requested_date, b.offer, b.guests, b.status,
          f.id AS facility_id, f.name AS facility_name
        FROM bookings b JOIN facilities f ON f.id = b.facility_id
        WHERE b.requested_date BETWEEN ? AND ? AND b.status IN ('pending', 'confirmed')
          ${facilityFilter}
        ORDER BY b.requested_date, f.name
      `, facilityId === null ? [fromDate, throughDate] : [fromDate, throughDate, facilityId]);
      const blocks = query(`
        SELECT b.id, b.blocked_date, b.reason, f.id AS facility_id, f.name AS facility_name
        FROM facility_blocks b JOIN facilities f ON f.id = b.facility_id
        WHERE b.blocked_date BETWEEN ? AND ? ${facilityFilter}
        ORDER BY b.blocked_date, f.name
      `, facilityId === null ? [fromDate, throughDate] : [fromDate, throughDate, facilityId]);
      const checks = query(`
        SELECT c.id, c.checked_date, c.phase, c.cleaned, c.equipment_present,
          c.damage_found, c.notes, c.created_by_email,
          f.id AS facility_id, f.name AS facility_name
        FROM facility_checks c JOIN facilities f ON f.id = c.facility_id
        WHERE c.checked_date BETWEEN ? AND ? ${facilityFilter}
        ORDER BY c.checked_date, f.name, c.phase
      `, facilityId === null ? [fromDate, throughDate] : [fromDate, throughDate, facilityId]);
      sendJson(response, 200, { month, daysInMonth: lastDay, bookings, blocks, checks });
      return;
    }

    if (method === "POST" && pathname === "/api/admin/facility-checks") {
      const session = requireUser(request, response, true);
      if (!session) return;
      const body = await readJson(request);
      const facilityId = Number(body.facilityId);
      const checkedDate = cleanText(body.checkedDate, 10);
      const phase = body.phase;
      const notes = cleanText(body.notes || "", 1000);
      if (!Number.isInteger(facilityId) || facilityId < 1 || !isIsoDate(checkedDate) ||
          !["before", "after"].includes(phase) ||
          typeof body.cleaned !== "boolean" ||
          typeof body.equipmentPresent !== "boolean" ||
          typeof body.damageFound !== "boolean" ||
          notes === null) {
        sendJson(response, 400, { error: "Bitte prüfe Einheit, Datum, Prüfphase und Checklistenangaben." });
        return;
      }
      if (!database.prepare("SELECT id FROM facilities WHERE id = ?").get(facilityId)) {
        sendJson(response, 404, { error: "Grillplatz nicht gefunden." });
        return;
      }
      const now = new Date().toISOString();
      database.prepare(`
        INSERT INTO facility_checks (
          facility_id, checked_date, phase, cleaned, equipment_present, damage_found,
          notes, created_by, created_by_email, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (facility_id, checked_date, phase) DO UPDATE SET
          cleaned = excluded.cleaned,
          equipment_present = excluded.equipment_present,
          damage_found = excluded.damage_found,
          notes = excluded.notes,
          created_by = excluded.created_by,
          created_by_email = excluded.created_by_email,
          updated_at = excluded.updated_at
      `).run(
        facilityId, checkedDate, phase, Number(body.cleaned), Number(body.equipmentPresent),
        Number(body.damageFound), notes, session.userId, session.email, now, now
      );
      sendJson(response, 200, { message: "Zustandsprüfung gespeichert." });
      return;
    }

    if (method === "GET" && pathname === "/api/admin/facilities") {
      if (!requireUser(request, response, true)) return;
      const facilities = database.prepare("SELECT * FROM facilities ORDER BY name").all();
      const blocks = database.prepare(`
        SELECT b.*, f.name AS facility_name
        FROM facility_blocks b JOIN facilities f ON f.id = b.facility_id
        WHERE b.blocked_date >= ?
        ORDER BY b.blocked_date, f.name LIMIT 500
      `).all(currentBerlinDate());
      sendJson(response, 200, { facilities, blocks });
      return;
    }

    if (method === "POST" && pathname === "/api/admin/facilities") {
      if (!requireUser(request, response, true)) return;
      const session = getSession(request);
      const body = await readJson(request);
      const name = cleanText(body.name, 100);
      const groupName = cleanText(body.groupName || name, 100);
      const notes = cleanText(body.notes || "", 500);
      const publicDetails = cleanText(body.publicDetails || "", 1000);
      const amenities = cleanFacilityAmenities(body.amenities || "");
      const publicRules = cleanText(body.publicRules || "", 2000);
      const pricePeriod = cleanText(body.pricePeriod || "", 50);
      const priceCents = body.priceCents === "" || body.priceCents === null || body.priceCents === undefined
        ? null
        : Number(body.priceCents);
      const capacity = body.capacity === "" || body.capacity === null || body.capacity === undefined
        ? null
        : Number(body.capacity);
      if (!name || name.length < 2 || !groupName || groupName.length < 2 ||
          notes === null || publicDetails === null || amenities === null ||
          publicRules === null || pricePeriod === null ||
          (capacity !== null && (!Number.isInteger(capacity) || capacity < 1 || capacity > 100)) ||
          (priceCents !== null && (!Number.isInteger(priceCents) || priceCents < 0 || priceCents > 100000000)) ||
          typeof body.active !== "boolean") {
        sendJson(response, 400, { error: "Bitte prüfe Name, Kapazität, Beschreibung und Aktiv-Status." });
        return;
      }
      const now = new Date().toISOString();
      try {
        const result = database.prepare(`
          INSERT INTO facilities (
            name, group_name, capacity, notes, price_cents, price_period, public_details,
            amenities, public_rules, active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          name, groupName, capacity, notes, priceCents, pricePeriod, publicDetails,
          amenities, publicRules, Number(body.active), now, now
        );
        sendJson(response, 201, { id: Number(result.lastInsertRowid), message: "Grillplatz gespeichert." });
      } catch (error) {
        if (String(error.message).includes("UNIQUE")) {
          sendJson(response, 409, { error: "Ein Grillplatz mit diesem Namen existiert bereits." });
          return;
        }
        throw error;
      }
      return;
    }

    const facilityMatch = pathname.match(/^\/api\/admin\/facilities\/(\d+)$/);
    if (method === "PATCH" && facilityMatch) {
      if (!requireUser(request, response, true)) return;
      const body = await readJson(request);
      const name = cleanText(body.name, 100);
      const notes = cleanText(body.notes || "", 500);
      const existingFacility = database.prepare("SELECT * FROM facilities WHERE id = ?")
        .get(Number(facilityMatch[1]));
      if (!existingFacility) {
        sendJson(response, 404, { error: "Grillplatz nicht gefunden." });
        return;
      }
      const groupName = body.groupName === undefined
        ? existingFacility.group_name || existingFacility.name
        : cleanText(body.groupName || "", 100);
      const publicDetails = body.publicDetails === undefined
        ? existingFacility.public_details
        : cleanText(body.publicDetails || "", 1000);
      const amenities = body.amenities === undefined
        ? existingFacility.amenities
        : cleanFacilityAmenities(body.amenities || "");
      const publicRules = body.publicRules === undefined
        ? existingFacility.public_rules
        : cleanText(body.publicRules || "", 2000);
      const pricePeriod = body.pricePeriod === undefined
        ? existingFacility.price_period
        : cleanText(body.pricePeriod || "", 50);
      const priceCents = body.priceCents === undefined
        ? existingFacility.price_cents
        : body.priceCents === "" || body.priceCents === null
          ? null
          : Number(body.priceCents);
      const capacity = body.capacity === "" || body.capacity === null || body.capacity === undefined
        ? null
        : Number(body.capacity);
      if (!name || name.length < 2 || !groupName || groupName.length < 2 ||
          notes === null || publicDetails === null || amenities === null ||
          publicRules === null || pricePeriod === null ||
          (capacity !== null && (!Number.isInteger(capacity) || capacity < 1 || capacity > 100)) ||
          (priceCents !== null && (!Number.isInteger(priceCents) || priceCents < 0 || priceCents > 100000000)) ||
          typeof body.active !== "boolean") {
        sendJson(response, 400, { error: "Bitte prüfe Name, Kapazität, Beschreibung und Aktiv-Status." });
        return;
      }
      try {
        const result = database.prepare(`
          UPDATE facilities SET name = ?, group_name = ?, capacity = ?, notes = ?,
            price_cents = ?, price_period = ?, public_details = ?, amenities = ?,
            public_rules = ?, active = ?, updated_at = ?
          WHERE id = ?
        `).run(
          name, groupName, capacity, notes, priceCents, pricePeriod, publicDetails,
          amenities, publicRules, Number(body.active), new Date().toISOString(), Number(facilityMatch[1])
        );
        if (!result.changes) {
          sendJson(response, 404, { error: "Grillplatz nicht gefunden." });
          return;
        }
        sendJson(response, 200, { message: "Grillplatz aktualisiert." });
      } catch (error) {
        if (String(error.message).includes("UNIQUE")) {
          sendJson(response, 409, { error: "Ein Grillplatz mit diesem Namen existiert bereits." });
          return;
        }
        throw error;
      }
      return;
    }

    if (method === "POST" && pathname === "/api/admin/facility-blocks") {
      const session = requireUser(request, response, true);
      if (!session) return;
      const body = await readJson(request);
      const facilityId = Number(body.facilityId);
      const blockedDate = cleanText(body.date, 10);
      const reason = cleanText(body.reason || "", 200);
      if (!Number.isInteger(facilityId) || facilityId < 1 ||
          !isIsoDate(blockedDate) || blockedDate < currentBerlinDate() || reason === null) {
        sendJson(response, 400, { error: "Bitte wähle einen Grillplatz, ein heutiges oder zukünftiges Datum und eine kurze Notiz." });
        return;
      }
      const facility = database.prepare("SELECT id FROM facilities WHERE id = ? AND active = 1").get(facilityId);
      if (!facility) {
        sendJson(response, 404, { error: "Aktiver Grillplatz nicht gefunden." });
        return;
      }
      const occupied = database.prepare(`
        SELECT EXISTS (
          SELECT 1 FROM bookings WHERE facility_id = ? AND requested_date = ?
            AND status IN ('pending', 'confirmed')
        ) AS occupied
      `).get(facilityId, blockedDate).occupied;
      if (occupied) {
        sendJson(response, 409, { error: "Für diesen Grillplatz und Tag liegt bereits eine offene oder bestätigte Anfrage vor." });
        return;
      }
      try {
        database.prepare(`
          INSERT INTO facility_blocks (facility_id, blocked_date, reason, created_by, created_by_email, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(facilityId, blockedDate, reason, session.userId, session.email, new Date().toISOString());
      } catch (error) {
        if (String(error.message).includes("UNIQUE")) {
          sendJson(response, 409, { error: "Für diesen Grillplatz ist der Tag bereits gesperrt." });
          return;
        }
        throw error;
      }
      sendJson(response, 201, { message: "Tag für diesen Grillplatz gesperrt." });
      return;
    }

    const facilityBlockMatch = pathname.match(/^\/api\/admin\/facility-blocks\/(\d+)$/);
    if (method === "DELETE" && facilityBlockMatch) {
      if (!requireUser(request, response, true)) return;
      const result = database.prepare("DELETE FROM facility_blocks WHERE id = ?")
        .run(Number(facilityBlockMatch[1]));
      if (!result.changes) {
        sendJson(response, 404, { error: "Sperrung nicht gefunden." });
        return;
      }
      sendJson(response, 200, { message: "Sperrung entfernt." });
      return;
    }

    if (method === "GET" && pathname === "/api/admin/overview") {
      if (!requireUser(request, response, true)) return;
      const today = new Date().toISOString().slice(0, 10);
      sendJson(response, 200, {
        pendingBookings: database.prepare("SELECT COUNT(*) AS count FROM bookings WHERE status = 'pending'").get().count,
        pendingPurchases: database.prepare("SELECT COUNT(*) AS count FROM purchase_requests WHERE status = 'pending'").get().count,
        pendingInventoryChanges: database.prepare("SELECT COUNT(*) AS count FROM inventory_changes WHERE status = 'pending'").get().count,
        pendingDefects: database.prepare("SELECT COUNT(*) AS count FROM machine_defect_reports WHERE status = 'pending'").get().count,
        activeLoans: database.prepare("SELECT COUNT(*) AS count FROM machine_loans WHERE returned_at IS NULL").get().count,
        overdueLoans: database.prepare("SELECT COUNT(*) AS count FROM machine_loans WHERE returned_at IS NULL AND due_at < ?").get(today).count,
        inspectionsDue: database.prepare("SELECT COUNT(*) AS count FROM inventory_items WHERE inspection_date <> '' AND inspection_date <= ?").get(today).count,
        maintenanceDue: database.prepare("SELECT COUNT(*) AS count FROM inventory_items WHERE maintenance_date <> '' AND maintenance_date <= ?").get(today).count,
        unavailableEquipment: database.prepare("SELECT COUNT(*) AS count FROM inventory_items WHERE machine_status NOT IN ('einsatzbereit', '')").get().count
      });
      return;
    }

    if (method === "GET" && pathname === "/api/admin/audit") {
      if (!requireUser(request, response, true)) return;
      const rows = database.prepare(`
        SELECT id, actor_email, action, entity, entity_id, changed_fields, response_status, created_at
        FROM audit_log ORDER BY id DESC LIMIT 200
      `).all().map((row) => ({ ...row, changed_fields: JSON.parse(row.changed_fields || "[]") }));
      sendJson(response, 200, { entries: rows });
      return;
    }

    if (method === "GET" && pathname === "/api/admin/backups") {
      if (!requireUser(request, response, true)) return;
      fs.mkdirSync(backupDirectory, { recursive: true });
      const backups = fs.readdirSync(backupDirectory, { withFileTypes: true })
        .filter((entry) => entry.isFile() && /^bookings-.*\.sqlite$/.test(entry.name))
        .map((entry) => {
          const stats = fs.statSync(path.join(backupDirectory, entry.name));
          return { fileName: entry.name, createdAt: stats.mtime.toISOString(), sizeBytes: stats.size };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      sendJson(response, 200, {
        backups,
        retentionDays: 14,
        storage: "local",
        restorePending: fs.existsSync(restoreRequestPath)
          ? JSON.parse(fs.readFileSync(restoreRequestPath, "utf8")).fileName
          : null
      });
      return;
    }

    if (method === "POST" && pathname === "/api/admin/backups") {
      if (!requireUser(request, response, true)) return;
      const backup = createBackup();
      sendJson(response, 201, { message: "Sicherung erstellt.", backup });
      return;
    }

    if (method === "POST" && pathname === "/api/admin/backups/restore") {
      if (!requireUser(request, response, true)) return;
      const body = await readJson(request);
      const fileName = cleanText(body.fileName, 100);
      if (body.confirmation !== "RESTORE" ||
          !/^bookings-[\dTZ-]+\.sqlite$/.test(fileName) ||
          path.basename(fileName) !== fileName ||
          !fs.existsSync(path.join(backupDirectory, fileName))) {
        sendJson(response, 400, { error: "Bestätigung oder Sicherungsdatei ist ungültig." });
        return;
      }
      const markerPath = `${databasePath}.restore-request.json`;
      if (fs.existsSync(markerPath)) {
        sendJson(response, 409, { error: "Es ist bereits eine Wiederherstellung vorgemerkt." });
        return;
      }
      const backupProbe = new DatabaseSync(path.join(backupDirectory, fileName));
      try {
        if (backupProbe.prepare("PRAGMA integrity_check").get().integrity_check !== "ok") {
          sendJson(response, 400, { error: "Die Sicherung ist beschädigt und kann nicht vorgemerkt werden." });
          return;
        }
      } finally {
        backupProbe.close();
      }
      const temporaryMarker = `${markerPath}.tmp`;
      fs.writeFileSync(temporaryMarker, JSON.stringify({ fileName }), { flag: "wx" });
      fs.renameSync(temporaryMarker, markerPath);
      sendJson(response, 202, {
        message: "Wiederherstellung vorgemerkt. Beende und starte den Server neu, um sie anzuwenden."
      });
      return;
    }

    const exportMatch = pathname.match(/^\/api\/admin\/export\/(bookings|inventory|vehicles)$/);
    if (method === "GET" && exportMatch) {
      if (!requireUser(request, response, true)) return;
      const exports = {
        bookings: {
          sql: "SELECT b.id, b.offer, b.offer_detail, b.requested_date, f.name AS facility, b.guests, b.name, b.email, b.phone, b.status, b.created_at, b.updated_at FROM bookings b LEFT JOIN facilities f ON f.id = b.facility_id ORDER BY b.created_at DESC",
          fileName: "buchungen.csv"
        },
        inventory: {
          sql: "SELECT id, name, category, quantity, unit, location, machine_status, inspection_date, maintenance_date, updated_at FROM inventory_items ORDER BY category, name",
          fileName: "lager-geraete.csv"
        },
        vehicles: {
          sql: "SELECT id, name, vehicle_number, license_plate, manufacturer, model, mileage_km, operating_hours, status, next_inspection_date, next_service_date, updated_at FROM vehicles ORDER BY name",
          fileName: "fahrzeuge.csv"
        }
      };
      const data = exports[exportMatch[1]];
      const rows = database.prepare(data.sql).all();
      const columns = rows.length ? Object.keys(rows[0]) : [];
      const csvCell = (value) => {
        const text = String(value ?? "");
        const safeText = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
        return `"${safeText.replace(/"/g, '""')}"`;
      };
      const csv = [columns, ...rows.map((row) => columns.map((column) => row[column]))]
        .map((row) => row.map(csvCell).join(";")).join("\r\n");
      response.writeHead(200, {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${data.fileName}"`,
        "Cache-Control": "no-store"
      });
      response.end(`\uFEFF${csv}`);
      return;
    }

    if (method === "GET" && pathname === "/api/admin/export/facilities") {
      if (!requireUser(request, response, true)) return;
      const from = url.searchParams.get("from");
      const through = url.searchParams.get("through");
      const rangeDays = isIsoDate(from) && isIsoDate(through)
        ? (Date.parse(`${through}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000
        : null;
      if (rangeDays === null || rangeDays < 0 || rangeDays > 365) {
        sendJson(response, 400, { error: "Bitte wähle einen gültigen Zeitraum von höchstens 366 Tagen." });
        return;
      }
      const rows = [];
      for (const booking of database.prepare(`
        SELECT b.id, b.requested_date, b.status, b.guests, f.name AS facility_name,
          h.keys_given_at, h.key_recipient_name, h.recipient_id_checked,
          h.keys_returned_at, h.notes
        FROM bookings b JOIN facilities f ON f.id = b.facility_id
        LEFT JOIN facility_handovers h ON h.booking_id = b.id
        WHERE b.requested_date BETWEEN ? AND ? ORDER BY b.requested_date, f.name
      `).all(from, through)) {
        rows.push([
          booking.requested_date, "Buchung", booking.facility_name, booking.id,
          booking.status, booking.guests,
          booking.keys_given_at ? "Ja" : "Nein",
          booking.key_recipient_name || "",
          booking.keys_given_at ? (booking.recipient_id_checked ? "Ja" : "Nein") : "",
          booking.keys_returned_at ? "Ja" : "Nein",
          "", "", "", "", "", "", "", booking.notes
        ]);
      }
      for (const check of database.prepare(`
        SELECT c.checked_date, c.phase, c.cleaned, c.equipment_present, c.damage_found,
          c.notes, f.name AS facility_name
        FROM facility_checks c JOIN facilities f ON f.id = c.facility_id
        WHERE c.checked_date BETWEEN ? AND ? ORDER BY c.checked_date, f.name
      `).all(from, through)) {
        rows.push([
          check.checked_date, "Zustandsprüfung", check.facility_name,
          "", "", "", "", "", "", "",
          check.phase, check.cleaned ? "Ja" : "Nein", check.equipment_present ? "Ja" : "Nein",
          check.damage_found ? "Ja" : "Nein", "", "", "", check.notes
        ]);
      }
      for (const report of database.prepare(`
        SELECT r.created_at, r.description, r.severity, r.status, r.task_id,
          r.admin_note, f.name AS facility_name
        FROM facility_maintenance_reports r JOIN facilities f ON f.id = r.facility_id
        WHERE substr(r.created_at, 1, 10) BETWEEN ? AND ?
        ORDER BY r.created_at, f.name
      `).all(from, through)) {
        rows.push([
          report.created_at.slice(0, 10), "Mängelmeldung", report.facility_name, "",
          report.status, "", "", "", "", "", "", "", "", "", report.severity,
          report.status, report.task_id || "",
          [report.description, report.admin_note].filter(Boolean).join(" · ")
        ]);
      }
      rows.sort((left, right) => left[0].localeCompare(right[0]) ||
        left[1].localeCompare(right[1]) || left[2].localeCompare(right[2]));
      const columns = [
        "Datum", "Typ", "Einheit", "Buchungs-ID", "Status", "Personen",
        "Schlüssel übergeben", "Empfänger/in", "Ausweis vorgezeigt",
        "Schlüssel zurück", "Prüfphase", "Sauber",
        "Ausstattung vollständig", "Schaden", "Dringlichkeit", "Wartungsstatus",
        "Aufgaben-ID", "Notiz"
      ];
      const csvCell = (value) => {
        const text = String(value ?? "");
        const safeText = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
        return `"${safeText.replace(/"/g, '""')}"`;
      };
      const csv = [columns, ...rows]
        .map((row) => row.map(csvCell).join(";")).join("\r\n");
      response.writeHead(200, {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="huetten-verlauf-${from}-${through}.csv"`,
        "Cache-Control": "no-store"
      });
      response.end(`\uFEFF${csv}`);
      return;
    }

    if (method === "POST" && pathname === "/api/machine-defects") {
      const session = requireUser(request, response);
      if (!session) return;
      const body = await readJson(request);
      const itemId = Number(body.itemId);
      const description = cleanText(body.description, 2000);
      if (!Number.isInteger(itemId) || itemId < 1 || !description) {
        sendJson(response, 400, { error: "Bitte wähle ein Gerät und beschreibe den Defekt." });
        return;
      }
      const item = database.prepare("SELECT id FROM inventory_items WHERE id = ?").get(itemId);
      if (!item) {
        sendJson(response, 404, { error: "Das Gerät wurde nicht gefunden." });
        return;
      }
      const result = database.prepare(`
        INSERT INTO machine_defect_reports
          (item_id, reporter_user_id, reporter_email, description, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(itemId, session.userId, session.email, description, new Date().toISOString());
      sendJson(response, 201, { id: Number(result.lastInsertRowid), message: "Defektmeldung zur Prüfung eingereicht." });
      return;
    }

    if (method === "GET" && pathname === "/api/admin/machine-defects") {
      if (!requireUser(request, response, true)) return;
      const reports = database.prepare(`
        SELECT d.*, i.name AS item_name
        FROM machine_defect_reports d JOIN inventory_items i ON i.id = d.item_id
        ORDER BY CASE d.status WHEN 'pending' THEN 0 ELSE 1 END, d.created_at DESC
      `).all();
      sendJson(response, 200, { reports });
      return;
    }

    const defectMatch = pathname.match(/^\/api\/admin\/machine-defects\/(\d+)$/);
    if (method === "PATCH" && defectMatch) {
      const session = requireUser(request, response, true);
      if (!session) return;
      const body = await readJson(request);
      const status = cleanText(body.status, 20);
      const reviewerNote = cleanText(body.reviewerNote || "", 1000);
      if (!["accepted", "rejected", "resolved"].includes(status)) {
        sendJson(response, 400, { error: "Ungültiger Freigabestatus." });
        return;
      }
      const result = database.prepare(`
        UPDATE machine_defect_reports
        SET status = ?, reviewer_user_id = ?, reviewer_email = ?, reviewer_note = ?, reviewed_at = ?
        WHERE id = ?
      `).run(status, session.userId, session.email, reviewerNote, new Date().toISOString(), Number(defectMatch[1]));
      if (!result.changes) {
        sendJson(response, 404, { error: "Defektmeldung nicht gefunden." });
        return;
      }
      sendJson(response, 200, { message: "Defektmeldung aktualisiert." });
      return;
    }

    if (method === "GET" && pathname === "/api/users") {
      if (!requireUser(request, response, true)) return;
      const users = database.prepare(`
        SELECT id, email, role, permissions, active, must_change_password, created_at
        FROM users ORDER BY created_at ASC
      `).all();
      sendJson(response, 200, {
        users: users.map((user) => ({
          ...user,
          active: Boolean(user.active),
          mustChangePassword: Boolean(user.must_change_password),
          permissions: user.role === "admin" ? [...STAFF_PERMISSIONS] : JSON.parse(user.permissions || "[]")
        })),
        availablePermissions: STAFF_PERMISSIONS
      });
      return;
    }

    if (method === "GET" && pathname === "/api/admin/guest-accounts") {
      if (!requireUser(request, response, true)) return;
      const accounts = database.prepare(`
        SELECT id, email, display_name AS displayName, active,
          must_change_password AS mustChangePassword, created_at AS createdAt
        FROM guest_accounts
        ORDER BY created_at ASC
      `).all().map((account) => ({
        ...account,
        active: Boolean(account.active),
        mustChangePassword: Boolean(account.mustChangePassword)
      }));
      sendJson(response, 200, { accounts });
      return;
    }

    const guestPasswordResetMatch = pathname.match(
      /^\/api\/admin\/guest-accounts\/(\d+)\/reset-password$/
    );
    if (method === "POST" && guestPasswordResetMatch) {
      if (!requireUser(request, response, true)) return;
      const accountId = Number(guestPasswordResetMatch[1]);
      const account = database.prepare(`
        SELECT id FROM guest_accounts WHERE id = ? AND active = 1
      `).get(accountId);
      if (!account) {
        sendJson(response, 404, { error: "Aktives Familienkonto nicht gefunden." });
        return;
      }
      const temporaryPassword = randomBytes(18).toString("base64url");
      const credentials = hashPassword(temporaryPassword);
      database.prepare(`
        UPDATE guest_accounts
        SET password_hash = ?, salt = ?, must_change_password = 1
        WHERE id = ?
      `).run(credentials.hash, credentials.salt, accountId);
      for (const [token, activeSession] of guestSessions.entries()) {
        if (activeSession.accountId === accountId) guestSessions.delete(token);
      }
      sendJson(response, 200, { temporaryPassword });
      return;
    }

    if (method === "POST" && pathname === "/api/users") {
      if (!requireUser(request, response, true)) return;
      const body = await readJson(request);
      const email = cleanText(body.email, 254);
      const password = typeof body.password === "string" ? body.password : "";
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
          password.length < 12 || password.length > 200) {
        sendJson(response, 400, { error: "Bitte gib eine gültige E-Mail und ein Passwort mit mindestens 12 Zeichen ein." });
        return;
      }
      const credentials = hashPassword(password);
      try {
        database.prepare(`
          INSERT INTO users (email, password_hash, salt, role, created_at)
          VALUES (?, ?, ?, 'staff', ?)
        `).run(email.toLowerCase(), credentials.hash, credentials.salt, new Date().toISOString());
      } catch (error) {
        if (String(error.message).includes("UNIQUE")) {
          sendJson(response, 409, { error: "Für diese E-Mail-Adresse gibt es bereits ein Konto." });
          return;
        }
        throw error;
      }
      sendJson(response, 201, { message: "Mitarbeiterkonto erstellt." });
      return;
    }

    const userPasswordResetMatch = pathname.match(/^\/api\/users\/(\d+)\/reset-password$/);
    if (method === "POST" && userPasswordResetMatch) {
      const session = requireUser(request, response, true);
      if (!session) return;
      const userId = Number(userPasswordResetMatch[1]);
      const account = database.prepare(`
        SELECT id FROM users WHERE id = ? AND active = 1
      `).get(userId);
      if (!account) {
        sendJson(response, 404, { error: "Aktives Teamkonto nicht gefunden." });
        return;
      }
      const temporaryPassword = randomBytes(18).toString("base64url");
      const credentials = hashPassword(temporaryPassword);
      database.prepare(`
        UPDATE users
        SET password_hash = ?, salt = ?, must_change_password = 1
        WHERE id = ?
      `).run(credentials.hash, credentials.salt, userId);
      for (const [token, activeSession] of sessions.entries()) {
        if (activeSession.userId === userId) {
          if (token === session.token) activeSession.mustChangePassword = true;
          else sessions.delete(token);
        }
      }
      sendJson(response, 200, { temporaryPassword });
      return;
    }

    const userMatch = pathname.match(/^\/api\/users\/(\d+)$/);
    const permissionsMatch = pathname.match(/^\/api\/users\/(\d+)\/permissions$/);
    if (method === "PATCH" && permissionsMatch) {
      if (!requireUser(request, response, true)) return;
      const body = await readJson(request);
      if (!Array.isArray(body.permissions) ||
          body.permissions.some((permission) => !STAFF_PERMISSIONS.includes(permission)) ||
          new Set(body.permissions).size !== body.permissions.length) {
        sendJson(response, 400, { error: "Bitte wähle gültige, eindeutige Bereichsrechte." });
        return;
      }
      const result = database.prepare(`
        UPDATE users SET permissions = ? WHERE id = ? AND role = 'staff' AND active = 1
      `).run(JSON.stringify(body.permissions), Number(permissionsMatch[1]));
      if (!result.changes) {
        sendJson(response, 404, { error: "Aktives Mitarbeiterkonto nicht gefunden." });
        return;
      }
      for (const [token, activeSession] of sessions.entries()) {
        if (activeSession.userId === Number(permissionsMatch[1])) sessions.delete(token);
      }
      sendJson(response, 200, { message: "Berechtigungen gespeichert. Das Teamkonto muss sich neu anmelden." });
      return;
    }

    if (method === "DELETE" && userMatch) {
      const session = requireUser(request, response, true);
      if (!session) return;
      const userId = Number(userMatch[1]);
      if (userId === session.userId) {
        sendJson(response, 400, { error: "Das gerade verwendete Admin-Konto kann nicht deaktiviert werden." });
        return;
      }
      const result = database.prepare(`
        UPDATE users SET active = 0 WHERE id = ? AND role = 'staff' AND active = 1
      `).run(userId);
      if (result.changes === 0) {
        sendJson(response, 404, { error: "Aktives Mitarbeiterkonto nicht gefunden." });
        return;
      }
      for (const [token, activeSession] of sessions.entries()) {
        if (activeSession.userId === userId) sessions.delete(token);
      }
      sendJson(response, 200, { message: "Mitarbeiterkonto deaktiviert." });
      return;
    }

    sendJson(response, 404, { error: "Seite oder Funktion nicht gefunden." });
  }

  const server = http.createServer((request, response) => {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "same-origin");
    response.setHeader("X-Frame-Options", "DENY");
    response.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' https://www.erlebniswald-trappenkamp.de https://www.hofladen-weissenbach.de data:; " +
      "style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; " +
      "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
    );
    response.once("finish", () => {
      try {
        const pathname = new URL(request.url, `http://${request.headers.host || "127.0.0.1"}`).pathname;
        recordAudit(request, response, pathname);
      } catch (error) {
        console.error("Änderung konnte nicht protokolliert werden:", error);
      }
    });
    Promise.resolve(handle(request, response)).catch((error) => {
      if (response.headersSent) {
        response.destroy(error);
        return;
      }
      console.error("Anfrage fehlgeschlagen:", error);
      sendJson(response, error.statusCode || 500, {
        error: error.statusCode ? error.message : "Ein interner Fehler ist aufgetreten."
      });
    });
  });

  return {
    server,
    database,
    setupToken,
    checkDueSupplierPrices,
    createBackup,
    createBackupIfDue,
    setSupplierCheckTimer(timer) {
      supplierCheckTimer = timer;
    },
    setBackupCheckTimer(timer) {
      backupCheckTimer = timer;
    },
    close() {
      return new Promise((resolve, reject) => {
        if (supplierCheckTimer) clearInterval(supplierCheckTimer);
        if (backupCheckTimer) clearInterval(backupCheckTimer);
        if (!server.listening) {
          database.close();
          resolve();
          return;
        }
        server.close((error) => {
          database.close();
          if (error) reject(error);
          else resolve();
        });
      });
    }
  };
}

if (require.main === module) {
  const app = createApplication();
  const port = Number(process.env.PORT || DEFAULT_PORT);
  app.server.listen(port, "127.0.0.1", () => {
    console.log(`Lokaler Testserver: http://127.0.0.1:${port}`);
    console.log("Der Server ist nur auf diesem Computer erreichbar.");
    if (app.database.prepare("SELECT COUNT(*) AS count FROM users").get().count === 0) {
      console.log(`Admin-Einrichtungscode: ${app.setupToken}`);
      console.log(`Einrichtung öffnen: http://127.0.0.1:${port}/setup`);
    }
    console.log("Beenden mit Strg+C.");
    app.checkDueSupplierPrices().catch((error) => {
      console.error("Tägliche Quellenprüfung konnte nicht gestartet werden:", error);
    });
    try {
      const backup = app.createBackupIfDue();
      if (backup) console.log(`Tägliche lokale Sicherung erstellt: ${backup.fileName}`);
    } catch (error) {
      console.error("Tägliche Datensicherung konnte nicht erstellt werden:", error);
    }
  });

  app.setSupplierCheckTimer(setInterval(() => {
    app.checkDueSupplierPrices().catch((error) => {
      console.error("Tägliche Quellenprüfung fehlgeschlagen:", error);
    });
  }, 60 * 60 * 1000));

  app.setBackupCheckTimer(setInterval(() => {
    try {
      app.createBackupIfDue();
    } catch (error) {
      console.error("Tägliche Datensicherung fehlgeschlagen:", error);
    }
  }, 24 * 60 * 60 * 1000));

  let stopping = false;
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => {
      if (stopping) return;
      stopping = true;
      console.log("\nDer lokale Testserver wird beendet.");
      app.close().catch((error) => {
        console.error("Der Server konnte nicht sauber beendet werden:", error);
        process.exitCode = 1;
      });
    });
  }
}

module.exports = { createApplication };
