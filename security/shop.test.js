const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCatalog, priceOrder, boxesFor } = require('../shop/pricing');
const catalog = loadCatalog();

test('prices come from the catalog and are multiples of 10 fils', () => {
  for (const p of catalog.products) assert.equal(p.boxFils % 10, 0);
  const r = priceOrder(catalog, [{ id: 'floor-60-grey', boxes: 3 }], { deliveryFils: 5000 });
  assert.equal(r.totalFils, 3 * catalog.products[0].boxFils + 5000);
  assert.equal(r.totalFils % 10, 0);
});
test('bad orders are refused', () => {
  for (const items of [[], null, [{ id: 'nope', boxes: 1 }], [{ id: 'floor-60-grey', boxes: 0 }], [{ id: 'floor-60-grey', boxes: 1.5 }],
    [{ id: 'floor-60-grey', boxes: -2 }], [{ id: 'floor-60-grey', boxes: '3' }], [{ id: 'floor-60-grey', boxes: 1 }, { id: 'floor-60-grey', boxes: 1 }],
    [{ id: 'out-60-antislip', boxes: 1 }], [{ id: 'floor-60-grey', boxes: 99999 }]]) {
    assert.ok(priceOrder(catalog, items).error, JSON.stringify(items));
  }
});
test('boxes needed include waste and round up', () => {
  assert.equal(boxesFor(10, 1.44, 10), 8); // 11 m² / 1.44 = 7.64
  assert.equal(boxesFor(1.44, 1.44, 0), 1);
});
test('services are priced from the catalog and validated', () => {
  const items = [{ id: 'floor-60-grey', boxes: 1 }];
  const r = priceOrder(catalog, items, { services: [{ id: 'svc-install-floor', m2: 10 }] });
  assert.equal(r.totalFils, catalog.products[0].boxFils + 10 * 2500);
  for (const services of [[{ id: 'x', m2: 1 }], [{ id: 'svc-install-floor', m2: 0 }], [{ id: 'svc-install-floor', m2: 1.5 }],
    [{ id: 'svc-install-floor', m2: 1 }, { id: 'svc-install-floor', m2: 1 }], 'bad']) {
    assert.ok(priceOrder(catalog, items, { services }).error, JSON.stringify(services));
  }
});
