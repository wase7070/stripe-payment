// Storefront. The totals shown here are only a preview: the server prices the order again at checkout.
const $ = (id) => document.getElementById(id);
const kwd = (fils) => (fils / 1000).toFixed(3);
const COLORS = ['#16345f', '#7a5c2e', '#3d6b5a', '#5b4b8a', '#8a4b4b', '#4b6a8a', '#6b6b6b'];
let shop = { products: [], wastePercent: 0, deliveryFils: 0 };
let category = 'الكل';
const cart = new Map(); // id -> boxes
const work = new Map(); // service id -> whole square metres

const boxesFor = (area, p) => Math.ceil((area * (1 + shop.wastePercent / 100)) / p.boxM2 - 1e-9);

function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  for (const k of kids) n.append(k);
  return n;
}

function renderFilters() {
  const cats = ['الكل', ...new Set(shop.products.map((p) => p.category))];
  $('filters').replaceChildren(...cats.map((c) => {
    const b = el('button', { className: 'chip' + (c === category ? ' on' : ''), type: 'button' }, c);
    b.onclick = () => { category = c; renderFilters(); renderGrid(); };
    return b;
  }));
}

function renderGrid() {
  const list = shop.products.filter((p) => category === 'الكل' || p.category === category);
  $('grid').replaceChildren(...list.map((p, i) => {
    const calc = el('div', { className: 'calc' }, 'أدخل المساحة لحساب عدد العلب');
    const area = el('input', { type: 'number', min: '0.1', step: '0.1', inputMode: 'decimal', placeholder: 'المساحة بالمتر المربع' });
    const add = el('button', { className: 'add', type: 'button', disabled: true }, 'أضف إلى السلة');
    let boxes = 0;
    area.oninput = () => {
      const a = parseFloat(area.value);
      boxes = a > 0 && a < 100000 ? boxesFor(a, p) : 0;
      calc.textContent = boxes
        ? `تحتاج ${boxes} علبة (${(boxes * p.boxM2).toFixed(2)} م²، شامل هالك ${shop.wastePercent}%) = ${kwd(boxes * p.boxFils)} د.ك`
        : 'أدخل المساحة لحساب عدد العلب';
      add.disabled = !p.inStock || !boxes;
    };
    add.onclick = () => { cart.set(p.id, Math.min(2000, (cart.get(p.id) || 0) + boxes)); area.value = ''; area.oninput(); renderCart(); };
    return el('div', { className: 'item' },
      el('div', { className: 'tile', style: `background:${COLORS[i % COLORS.length]}` }, p.size),
      el('div', { className: 'body' },
        el('div', { className: 'name' }, p.name),
        el('div', { className: 'meta' }, `${p.finish} · العلبة ${p.piecesPerBox} قطع = ${p.boxM2} م²`),
        el('div', { className: 'price' }, kwd(p.pricePerM2Fils), el('small', {}, ' د.ك / م²')),
        p.inStock ? el('div', {}, el('label', {}, 'المساحة المطلوبة'), area) : el('div', { className: 'out' }, 'غير متوفر حالياً'),
        p.inStock ? calc : '',
        p.inStock ? add : ''));
  }));
}

function renderCart() {
  const rows = [...cart].map(([id, boxes]) => ({ p: shop.products.find((x) => x.id === id), boxes }));
  $('checkout').disabled = rows.length === 0;
  renderServices();
  if (!rows.length) { $('cart').replaceChildren(el('div', { className: 'empty' }, 'السلة فارغة')); return; }
  const svcFils = [...work].reduce((s, [id, m2]) => s + m2 * shop.services.find((x) => x.id === id).perM2Fils, 0);
  const sub = rows.reduce((s, r) => s + r.boxes * r.p.boxFils, 0) + svcFils;
  const nodes = rows.map(({ p, boxes }) => {
    const q = el('input', { type: 'number', className: 'qty', min: '1', max: '2000', step: '1', value: String(boxes) });
    q.onchange = () => { const n = parseInt(q.value, 10); if (n >= 1 && n <= 2000) cart.set(p.id, n); renderCart(); };
    const rm = el('button', { className: 'rm', type: 'button', title: 'حذف', ariaLabel: 'حذف' }, '×');
    rm.onclick = () => { cart.delete(p.id); renderCart(); };
    return el('div', { className: 'line' }, el('div', { className: 't' }, p.name, el('div', { className: 'meta' }, 'علب: '), ), q, el('b', {}, kwd(boxes * p.boxFils)), rm);
  });
  if (svcFils) nodes.push(el('div', { className: 'sum' }, el('span', {}, 'المصنعية والخدمات'), el('span', {}, kwd(svcFils) + ' د.ك')));
  nodes.push(el('div', { className: 'sum' }, el('span', {}, 'المجموع'), el('span', {}, kwd(sub) + ' د.ك')));
  if (shop.deliveryFils) nodes.push(el('div', { className: 'sum' }, el('span', {}, 'التوصيل'), el('span', {}, kwd(shop.deliveryFils) + ' د.ك')));
  nodes.push(el('div', { className: 'sum total' }, el('span', {}, 'الإجمالي'), el('span', {}, kwd(sub + shop.deliveryFils) + ' د.ك')));
  $('cart').replaceChildren(...nodes);
}

// Optional workmanship: each service is charged per whole square metre.
function renderServices() {
  const box = $('services');
  if (!shop.services || !shop.services.length) { box.replaceChildren(); return; }
  box.replaceChildren(el('h2', {}, 'خدمات التنفيذ (مصنعية)'), ...shop.services.map((x) => {
    const m2 = el('input', { type: 'number', className: 'qty', min: '0', max: '5000', step: '1', value: String(work.get(x.id) || 0) });
    m2.onchange = () => { const n = parseInt(m2.value, 10); if (n >= 1 && n <= 5000) work.set(x.id, n); else work.delete(x.id); renderCart(); };
    return el('div', { className: 'line' }, el('div', { className: 't' }, x.name, el('div', { className: 'meta' }, `${kwd(x.perM2Fils)} د.ك / م² · ${x.note}`)), m2, el('span', { className: 'meta' }, 'م²'));
  }));
}

async function checkout() {
  $('msg').textContent = '';
  $('checkout').disabled = true;
  try {
    const res = await fetch('/shop/checkout', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [...cart].map(([id, boxes]) => ({ id, boxes })), services: [...work].map(([id, m2]) => ({ id, m2 })) }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'تعذر إنشاء الطلب');
    const url = new URL('pay.html', location.href);
    url.searchParams.set('amount', kwd(data.amountFils));
    url.searchParams.set('inv', data.invoiceNumber);
    url.searchParams.set('sig', data.sig);
    location.href = url.toString();
  } catch (err) {
    $('msg').textContent = err.message;
    $('checkout').disabled = false;
  }
}

$('checkout').onclick = checkout;
fetch('/shop/catalog').then((r) => r.json()).then((data) => {
  shop = data; renderFilters(); renderGrid(); renderCart();
}).catch(() => { $('grid').replaceChildren(el('div', { className: 'empty' }, 'تعذر تحميل الأصناف، حدّث الصفحة')); });
