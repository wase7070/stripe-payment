// Ceramic shop pricing. The browser only says which products and how many boxes;
// every price is read from catalog.json here, so a customer cannot change what a box costs.
const fs = require('fs');
const path = require('path');

const toFils = (kwd) => Math.round(Number(kwd) * 1000);
// Stripe charges KWD only in steps of 10 fils, so a box price is rounded to that step once, here.
const roundFils = (fils) => Math.round(fils / 10) * 10;

function loadCatalog(file = path.join(__dirname, 'catalog.json')) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const products = raw.products.map((p) => ({
    id: String(p.id),
    name: p.name,
    category: p.category,
    finish: p.finish,
    size: p.size,
    boxM2: Number(p.boxM2),
    piecesPerBox: Number(p.piecesPerBox),
    pricePerM2Fils: toFils(p.pricePerM2),
    boxFils: roundFils(toFils(p.pricePerM2) * Number(p.boxM2)),
    inStock: p.inStock !== false,
  }));
  for (const p of products) {
    if (!(p.boxFils > 0) || !(p.boxM2 > 0)) throw new Error(`catalog: bad price or box size for ${p.id}`);
  }
  const services = (raw.services || []).map((x) => ({ id: String(x.id), name: x.name, note: x.note || '', perM2Fils: roundFils(toFils(x.pricePerM2)) }));
  for (const x of services) if (!(x.perM2Fils > 0)) throw new Error(`catalog: bad price for ${x.id}`);
  return { wastePercent: Number(raw.wastePercent) || 0, products, services };
}

const MAX_BOXES_PER_LINE = 2000;
const MAX_LINES = 30;
const MAX_SERVICE_M2 = 5000;

// items: [{ id, boxes }]. Returns { lines, subtotalFils, deliveryFils, totalFils } or { error }.
function priceOrder(catalog, items, { deliveryFils = 0, services = [] } = {}) {
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_LINES) return { error: 'السلة فارغة أو كبيرة جداً' };
  if (!Array.isArray(services) || services.length > MAX_LINES) return { error: 'خدمات غير صالحة' };
  const byId = new Map(catalog.products.map((p) => [p.id, p]));
  const seen = new Set();
  const lines = [];
  for (const item of items) {
    if (!item || typeof item.id !== 'string' || !byId.has(item.id) || seen.has(item.id)) return { error: 'صنف غير معروف أو مكرر' };
    seen.add(item.id);
    const product = byId.get(item.id);
    if (!product.inStock) return { error: `الصنف غير متوفر: ${product.name}` };
    const boxes = item.boxes;
    if (!Number.isInteger(boxes) || boxes < 1 || boxes > MAX_BOXES_PER_LINE) return { error: 'عدد العلب غير صالح' };
    lines.push({ id: product.id, name: product.name, boxes, boxM2: product.boxM2, boxFils: product.boxFils, lineFils: boxes * product.boxFils });
  }
  // Services (workmanship) are priced per whole square metre, from the catalog only.
  const svcById = new Map((catalog.services || []).map((x) => [x.id, x]));
  const serviceLines = [];
  for (const item of services) {
    if (!item || typeof item.id !== 'string' || !svcById.has(item.id) || seen.has(item.id)) return { error: 'خدمة غير معروفة أو مكررة' };
    seen.add(item.id);
    const svc = svcById.get(item.id);
    const m2 = item.m2;
    if (!Number.isInteger(m2) || m2 < 1 || m2 > MAX_SERVICE_M2) return { error: 'مساحة الخدمة غير صالحة' };
    serviceLines.push({ id: svc.id, name: svc.name, m2, perM2Fils: svc.perM2Fils, lineFils: m2 * svc.perM2Fils });
  }
  const subtotalFils = lines.reduce((sum, l) => sum + l.lineFils, 0) + serviceLines.reduce((sum, l) => sum + l.lineFils, 0);
  return { lines, serviceLines, subtotalFils, deliveryFils, totalFils: subtotalFils + deliveryFils };
}

// Boxes needed to cover an area, with the waste allowance added (cuts and breakage).
function boxesFor(areaM2, boxM2, wastePercent) {
  return Math.ceil((areaM2 * (1 + wastePercent / 100)) / boxM2 - 1e-9);
}

module.exports = { loadCatalog, priceOrder, boxesFor, roundFils };
