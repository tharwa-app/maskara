'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { get, all, run, tx, setting, setSetting, DATA_DIR } = require('./db');
const { html, raw, money, parseMoney, parseIntStrict, clean, slugify, normalizeArabic, formatDate, cairoDate, token } = require('./util');
const { setStatus, STATUSES, NEXT, OrderError } = require('./orders');
const { hashPassword, verifyPassword } = require('./auth');
const catalog = require('./catalog');

const NAV = [['/admin', 'الإحصائيات'], ['/admin/orders', 'الطلبات'], ['/admin/products', 'المنتجات'], ['/admin/categories', 'الأقسام'], ['/admin/customers', 'العملاء'], ['/admin/discounts', 'الخصومات'], ['/admin/reviews', 'التقييمات'], ['/admin/messages', 'الرسائل'], ['/admin/subscribers', 'المشتركون'], ['/admin/shipping', 'الشحن'], ['/admin/settings', 'الإعدادات']];

function page(ctx, title, body) {
  return '<!doctype html>' + html`<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | لوحة التحكم</title><meta name="robots" content="noindex,nofollow"><link rel="icon" href="/static/img/favicon.svg">
<link rel="stylesheet" href="/static/css/store.css"><link rel="stylesheet" href="/static/css/admin.css"><script src="/static/js/admin.js" defer></script></head>
<body class="admin">${ctx.session ? html`<header class="admin-head"><strong>لوحة التحكم</strong><a href="/" target="_blank">عرض المتجر</a>
<form method="post" action="/admin/logout">${csrf(ctx)}<button class="linkbtn">خروج</button></form></header>
<nav class="admin-nav" aria-label="أقسام اللوحة">${NAV.map(([h, t]) => html`<a href="${h}" ${(h === '/admin' ? ctx.path === h : ctx.path.startsWith(h)) ? raw('aria-current="page"') : ''}>${t}</a>`)}</nav>` : ''}
<main class="admin-main"><h1>${title}</h1>
${ctx.flash ? html`<p class="alert ${ctx.flash.type}" role="status">${ctx.flash.text}</p>` : ''}${body}</main></body></html>`.s;
}
const csrf = (ctx) => html`<input type="hidden" name="_csrf" value="${ctx.session.csrf}">`;
const input = (label, name, value = '', attrs = '', type = 'text') => html`<div class="field"><label for="a-${name}">${label}</label><input id="a-${name}" type="${type}" name="${name}" value="${value ?? ''}" ${raw(attrs)}></div>`;
const area = (label, name, value = '', attrs = '') => html`<div class="field wide"><label for="a-${name}">${label}</label><textarea id="a-${name}" name="${name}" rows="4" ${raw(attrs)}>${value}</textarea></div>`;
const table = (heads, rows, empty = 'لا توجد بيانات بعد.') => rows.length
  ? html`<div class="table-wrap" tabindex="0"><table><thead><tr>${heads.map((h) => html`<th scope="col">${h}</th>`)}</tr></thead><tbody>${rows}</tbody></table></div>` : html`<p class="note">${empty}</p>`;
const postButton = (ctx, action, label, { cls = 'linkbtn', confirm, fields = {} } = {}) => html`<form method="post" action="${action}" class="inline" ${confirm ? raw(`data-confirm="${confirm}"`) : ''}>${csrf(ctx)}${Object.entries(fields).map(([k, val]) => html`<input type="hidden" name="${k}" value="${val}">`)}<button class="${cls}">${label}</button></form>`;
const rial = (p) => (p == null ? '' : (p / 100).toString());
const badge = (s) => html`<span class="status s-${s}">${STATUSES[s]}</span>`;
const orderRows = (orders) => orders.map((o) => html`<tr><td><a href="/admin/orders/${o.id}" dir="ltr">${o.number}</a></td><td>${formatDate(o.created_at)}</td><td>${o.name}</td><td>${o.governorate}</td><td>${money(o.total)}</td><td>${badge(o.status)}</td></tr>`);
const ORDER_HEADS = ['رقم', 'التاريخ', 'العميل', 'المحافظة', 'الإجمالي', 'الحالة'];

function dashboard(ctx) {
  const delivered = get("SELECT COALESCE(SUM(total-shipping),0) s, COUNT(*) n FROM orders WHERE status='delivered'");
  const open = get("SELECT COALESCE(SUM(total-shipping),0) s, COUNT(*) n FROM orders WHERE status IN ('new','confirmed','shipped')");
  const all_ = get("SELECT COUNT(*) n, COALESCE(AVG(total),0) a FROM orders WHERE status!='cancelled'");
  const days = Array.from({ length: 14 }, (_, i) => cairoDate(new Date(Date.now() - (13 - i) * 864e5)));
  const recent = all("SELECT created_at, total FROM orders WHERE status!='cancelled' AND created_at>=?", new Date(Date.now() - 15 * 864e5).toISOString());
  const series = days.map((d) => ({ d, total: recent.filter((o) => cairoDate(new Date(o.created_at)) === d).reduce((s, o) => s + o.total, 0) }));
  const peak = Math.max(...series.map((x) => x.total), 1);
  const low = all('SELECT p.id, p.name, v.label, v.stock FROM variants v JOIN products p ON p.id=v.product_id WHERE v.active=1 AND p.active=1 AND v.stock<=5 ORDER BY v.stock LIMIT 15');
  const top = all("SELECT i.name, SUM(i.qty) q, SUM(i.qty*i.unit_price) s FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.status!='cancelled' GROUP BY i.name ORDER BY q DESC LIMIT 5");
  const todo = [['phone', 'رقم الهاتف'], ['email', 'البريد الإلكتروني'], ['address', 'العنوان'], ['facebook', 'روابط التواصل الاجتماعي']].filter(([k]) => !setting(k)).map(([, t]) => t);
  return page(ctx, 'الإحصائيات', html`
  ${todo.length ? html`<p class="alert info">قبل الإطلاق أضف من <a href="/admin/settings">الإعدادات</a>: ${todo.join('، ')}. لن تظهر للزوار حتى تُدخلها.</p>` : ''}
  <div class="stats"><div><span>مبيعات مسلّمة (دون الشحن)</span><strong>${money(delivered.s)}</strong><small>${delivered.n} طلب</small></div>
    <div><span>طلبات قيد التنفيذ</span><strong>${money(open.s)}</strong><small>${open.n} طلب</small></div>
    <div><span>متوسط قيمة الطلب</span><strong>${money(Math.round(all_.a))}</strong><small>${all_.n} طلب غير ملغي</small></div>
    <div><span>العملاء</span><strong>${get('SELECT COUNT(*) n FROM customers').n}</strong></div></div>
  <section class="panel"><h2>قيمة الطلبات خلال 14 يوماً</h2>
    <ol class="chart">${series.map((x) => html`<li title="${x.d}: ${money(x.total)}"><svg viewBox="0 0 10 100" preserveAspectRatio="none" aria-hidden="true"><rect x="1" width="8" y="${100 - Math.round((x.total / peak) * 100)}" height="${Math.round((x.total / peak) * 100)}" rx="1"/></svg><span aria-hidden="true">${Number(x.d.slice(8))}</span><span class="sr">${x.d}: ${money(x.total)}</span></li>`)}</ol></section>
  <section class="panel"><h2>أحدث الطلبات</h2>${table(ORDER_HEADS, orderRows(all('SELECT * FROM orders ORDER BY id DESC LIMIT 6')), 'لم تصل طلبات بعد.')}</section>
  <div class="two"><section class="panel"><h2>الأكثر مبيعاً</h2>${table(['المنتج', 'القطع', 'القيمة'], top.map((t) => html`<tr><td>${t.name}</td><td>${t.q}</td><td>${money(t.s)}</td></tr>`))}</section>
  <section class="panel"><h2>مخزون منخفض</h2>${table(['المنتج', 'الوزن', 'المتاح'], low.map((l) => html`<tr><td><a href="/admin/products/${l.id}">${l.name}</a></td><td>${l.label}</td><td>${l.stock}</td></tr>`), 'كل الأصناف متوفرة بكميات كافية.')}</section></div>`);
}

function productForm(ctx, p, errors = []) {
  const cats = all('SELECT * FROM categories ORDER BY position');
  const variants = p.variants?.length ? p.variants : [{}];
  const vrow = (x, i) => html`<tr><td><input type="hidden" name="v_id_${i}" value="${x.id ?? ''}"><input type="hidden" name="v_orig_${i}" value="${x.orig ?? x.stock ?? ''}"><input name="v_label_${i}" aria-label="الوزن" value="${x.label ?? ''}" maxlength="30"></td>
    <td><input name="v_price_${i}" aria-label="السعر" inputmode="decimal" value="${x.priceText ?? rial(x.price)}"></td><td><input name="v_sale_${i}" aria-label="سعر العرض" inputmode="decimal" value="${x.saleText ?? rial(x.sale_price)}"></td>
    <td><input name="v_ends_${i}" aria-label="نهاية العرض" type="date" value="${x.sale_ends ?? ''}"></td><td><input name="v_stock_${i}" aria-label="المخزون" inputmode="numeric" value="${x.stockText ?? x.stock ?? ''}"></td>
    <td><input type="checkbox" name="v_del_${i}" value="1" aria-label="حذف هذا الوزن"></td></tr>`;
  return page(ctx, p.id ? `تعديل: ${p.name}` : 'منتج جديد', html`
  ${errors.length ? html`<div class="alert error" role="alert"><ul>${errors.map((e) => html`<li>${e}</li>`)}</ul></div>` : ''}
  <form method="post" action="/admin/products/${p.id || 'new'}" class="panel">${csrf(ctx)}
    <div class="form-grid">
      ${input('اسم المنتج', 'name', p.name, 'required maxlength="100"')}
      <div class="field"><label for="a-category">القسم</label><select id="a-category" name="category_id" required>${cats.map((c) => html`<option value="${c.id}" ${Number(p.category_id) === c.id ? raw('selected') : ''}>${c.name}</option>`)}</select></div>
      ${input('الرابط (اتركه فارغاً ليُولَّد من الاسم)', 'slug', p.slug, 'maxlength="80"')}
      ${input('ملخص قصير', 'summary', p.summary, 'required maxlength="160"')}
      ${area('الوصف', 'description', p.description, 'required maxlength="3000"')}
      ${area('المكونات', 'ingredients', p.ingredients, 'maxlength="600"')}
      ${area('الحفظ والتنبيهات', 'storage', p.storage, 'maxlength="600"')}
      ${area('المعلومات الغذائية (سطر لكل عنصر — مثال: البروتين: 17 جم)', 'nutrition', p.nutritionText ?? JSON.parse(p.nutrition || '[]').map(([k, v]) => `${k}: ${v}`).join('\n'), 'maxlength="1000"')}
    </div>
    <label class="check"><input type="checkbox" name="active" value="1" ${p.active ?? 1 ? raw('checked') : ''}> ظاهر في المتجر</label>
    <label class="check"><input type="checkbox" name="featured" value="1" ${p.featured ? raw('checked') : ''}> منتج مميز</label>
    <h2>الأوزان والأسعار والمخزون</h2>
    <p class="muted">الأسعار بالجنيه. السعر المشطوب يظهر فقط إذا كان سعر العرض أقل من أدنى سعر أساسي خلال آخر 30 يوماً.</p>
    <div class="table-wrap" tabindex="0"><table class="variants-table"><thead><tr><th>الوزن / العبوة</th><th>السعر</th><th>سعر العرض</th><th>ينتهي العرض</th><th>المخزون</th><th>حذف</th></tr></thead><tbody id="vrows">${variants.map(vrow)}</tbody></table></div>
    <template id="vtpl"><table><tbody>${vrow({}, '__i__')}</tbody></table></template>
    <p><button type="button" class="btn ghost" id="addrow">+ وزن آخر</button></p>
    <button class="btn">حفظ المنتج</button>
  </form>
  ${p.id ? html`<section class="panel"><h2>الصور</h2><p class="muted">JPG أو PNG أو WebP. تُصغَّر الصورة وتُحوَّل إلى WebP قبل الرفع. أول صورة هي الرئيسية.</p>
    <div class="images">${all('SELECT * FROM product_images WHERE product_id=? ORDER BY position, id', p.id).map((img) => html`<figure><img src="${img.path}" alt="${img.alt}" width="120" height="120">
      ${postButton(ctx, `/admin/images/${img.id}/first`, 'اجعلها رئيسية')}${postButton(ctx, `/admin/images/${img.id}/delete`, 'حذف', { cls: 'linkbtn danger', confirm: 'حذف هذه الصورة؟' })}</figure>`)}</div>
    <label class="btn ghost">رفع صورة<input type="file" id="upload" accept="image/jpeg,image/png,image/webp" data-product="${p.id}" data-csrf="${ctx.session.csrf}" class="sr"></label><p id="upload-status" role="status"></p></section>
    ${postButton(ctx, `/admin/products/${p.id}/delete`, 'حذف المنتج نهائياً', { cls: 'btn danger-btn', confirm: 'سيُحذف المنتج وصوره وتقييماته. الطلبات السابقة تبقى. متابعة؟' })}` : html`<p class="note">احفظ المنتج أولاً ثم أضف صوره.</p>`}`);
}

function saveProduct(ctx, id) {
  const b = ctx.body; const errors = [];
  const p = { id: id || null, name: clean(b.name, 100), category_id: Number(b.category_id), summary: clean(b.summary, 160), description: clean(b.description, 3000), ingredients: clean(b.ingredients, 600), storage: clean(b.storage, 600), nutritionText: clean(b.nutrition, 1000), active: b.active ? 1 : 0, featured: b.featured ? 1 : 0, slug: slugify(b.slug || b.name) };
  if (p.name.length < 2) errors.push('اسم المنتج مطلوب.');
  if (!p.summary) errors.push('الملخص مطلوب.');
  if (!p.description) errors.push('الوصف مطلوب.');
  const cat = get('SELECT * FROM categories WHERE id=?', p.category_id);
  if (!cat) errors.push('اختر القسم.');
  if (!p.slug || get('SELECT 1 x FROM products WHERE slug=? AND id!=?', p.slug, id || 0)) errors.push('الرابط مستخدم أو فارغ؛ اختر رابطاً آخر.');
  const facts = p.nutritionText.split('\n').filter((l) => l.trim()).map((l) => { const i = l.indexOf(':'); return i > 0 ? [l.slice(0, i).trim(), l.slice(i + 1).trim()] : null; });
  if (facts.includes(null)) errors.push('اكتب كل سطر غذائي بصيغة «العنصر: القيمة».');

  const variants = [];
  const indexes = Object.keys(b).map((k) => /^v_label_(\d+)$/.exec(k)?.[1]).filter(Boolean).map(Number).sort((a, c) => a - c);
  for (const i of indexes) {
    const g = (f) => clean(b[`v_${f}_${i}`], 30);
    if (b[`v_del_${i}`]) continue;
    if (!g('id') && !g('label') && !g('price') && !g('stock')) continue;
    const row = { id: Number(g('id')) || null, orig: parseIntStrict(g('orig')), label: g('label'), price: parseMoney(g('price')), priceText: g('price'), saleText: g('sale'), sale_price: g('sale') ? parseMoney(g('sale')) : null, sale_ends: /^\d{4}-\d{2}-\d{2}$/.test(g('ends')) ? g('ends') : null, stock: parseIntStrict(g('stock')), stockText: g('stock') };
    const name = row.label || `السطر ${i + 1}`;
    if (!row.label) errors.push(`${name}: اكتب الوزن أو العبوة.`);
    if (!row.price) errors.push(`${name}: السعر يجب أن يكون رقماً أكبر من صفر.`);
    if (g('sale') && (!row.sale_price || row.sale_price >= row.price)) errors.push(`${name}: سعر العرض يجب أن يكون أكبر من صفر وأقل من السعر.`);
    if (row.stock == null) errors.push(`${name}: المخزون يجب أن يكون عدداً صحيحاً، صفراً أو أكثر.`);
    variants.push(row);
  }
  if (!variants.length) errors.push('أضف وزناً واحداً على الأقل بسعر ومخزون.');
  if (errors.length) return ctx.send(422, productForm(ctx, { ...p, variants }, errors));

  const newId = tx(() => {
    const search = normalizeArabic(`${p.name} ${p.summary} ${cat.name} ${p.ingredients}`);
    const cols = [p.category_id, p.name, p.slug, p.summary, p.description, p.ingredients, p.storage, JSON.stringify(facts), p.featured, p.active, search];
    let pid = id;
    if (id) run('UPDATE products SET category_id=?,name=?,slug=?,summary=?,description=?,ingredients=?,storage=?,nutrition=?,featured=?,active=?,search_text=? WHERE id=?', ...cols, id);
    else pid = run('INSERT INTO products(category_id,name,slug,summary,description,ingredients,storage,nutrition,featured,active,search_text,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', ...cols, new Date().toISOString()).lastInsertRowid;
    const keep = [];
    variants.forEach((x, pos) => {
      const old = x.id && get('SELECT * FROM variants WHERE id=? AND product_id=?', x.id, pid);
      if (old) {
        // نطبّق فرق المخزون فقط حتى لا نلغي ما خصمته طلبات وصلت أثناء التعديل
        const stock = Math.max(0, x.orig == null ? x.stock : old.stock + (x.stock - x.orig));
        run('UPDATE variants SET label=?,price=?,sale_price=?,sale_ends=?,stock=?,position=?,active=1 WHERE id=?', x.label, x.price, x.sale_price, x.sale_ends, stock, pos, old.id);
        if (old.price !== x.price) run('INSERT INTO price_history(variant_id,price,changed_at) VALUES(?,?,?)', old.id, x.price, new Date().toISOString());
        keep.push(old.id);
      } else {
        const vid = run('INSERT INTO variants(product_id,label,price,sale_price,sale_ends,stock,position) VALUES(?,?,?,?,?,?,?)', pid, x.label, x.price, x.sale_price, x.sale_ends, x.stock, pos).lastInsertRowid;
        run('INSERT INTO price_history(variant_id,price,changed_at) VALUES(?,?,?)', vid, x.price, new Date().toISOString());
        keep.push(Number(vid));
      }
    });
    for (const old of all('SELECT id FROM variants WHERE product_id=?', pid)) if (!keep.includes(old.id)) run('DELETE FROM variants WHERE id=?', old.id);
    return pid;
  });
  return ctx.redirect(`/admin/products/${newId}`, { type: 'success', text: 'تم حفظ المنتج.' });
}

function removeFile(p) { if (p.startsWith('/uploads/')) fs.rmSync(path.join(DATA_DIR, 'uploads', path.basename(p)), { force: true }); }

function upload(ctx, productId) {
  const b = ctx.raw;
  const p = get('SELECT * FROM products WHERE id=?', productId);
  const ext = b.length > 12 && b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? 'jpg'
    : b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'png'
      : b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' ? 'webp' : null;
  if (!p || !ext) return ctx.json(400, { error: 'الملف ليس صورة JPG أو PNG أو WebP صالحة.' });
  const file = `${token(12)}.${ext}`;
  fs.writeFileSync(path.join(DATA_DIR, 'uploads', file), b);
  // عند رفع أول صورة حقيقية نزيل الرسومات التوضيحية
  run("DELETE FROM product_images WHERE product_id=? AND path LIKE '/static/%'", productId);
  const pos = get('SELECT COALESCE(MAX(position),-1)+1 n FROM product_images WHERE product_id=?', productId).n;
  run('INSERT INTO product_images(product_id,path,alt,position) VALUES(?,?,?,?)', productId, `/uploads/${file}`, p.name, pos);
  return ctx.json(200, { ok: true });
}

function handle(ctx) {
  const { path: url, method } = ctx;
  const post = method === 'POST';
  const b = ctx.body || {};
  const done = (to, text) => ctx.redirect(to, { type: 'success', text });
  const fail = (to, text) => ctx.redirect(to, { type: 'error', text });
  let m;

  if (url === '/admin' && !post) return ctx.send(200, dashboard(ctx));

  if (url === '/admin/orders' && !post) {
    const s = ctx.query.get('status'); const term = clean(ctx.query.get('q'), 40);
    const rows = all(`SELECT * FROM orders WHERE (?='' OR status=?) AND (?='' OR number LIKE ? OR phone LIKE ? OR name LIKE ?) ORDER BY id DESC LIMIT 200`, STATUSES[s] ? s : '', s || '', term, `%${term}%`, `%${term}%`, `%${term}%`);
    return ctx.send(200, page(ctx, 'الطلبات', html`<form method="get" class="panel inline-form"><label class="sr" for="oq">بحث</label><input id="oq" name="q" value="${term}" placeholder="رقم الطلب أو الاسم أو الموبايل">
      <label class="sr" for="os">الحالة</label><select id="os" name="status"><option value="">كل الحالات</option>${Object.entries(STATUSES).map(([k, t]) => html`<option value="${k}" ${k === s ? raw('selected') : ''}>${t}</option>`)}</select><button class="btn">عرض</button></form>
      ${table(ORDER_HEADS, orderRows(rows), 'لا توجد طلبات مطابقة.')}`));
  }
  if ((m = /^\/admin\/orders\/(\d+)$/.exec(url))) {
    const o = get('SELECT * FROM orders WHERE id=?', Number(m[1]));
    if (!o) return fail('/admin/orders', 'الطلب غير موجود.');
    if (post) {
      if (b.action === 'paid') { run('UPDATE orders SET paid=? WHERE id=?', o.paid ? 0 : 1, o.id); return done(url, 'تم تحديث حالة الدفع.'); }
      try { setStatus(o.id, b.status); } catch (e) { if (e instanceof OrderError) return fail(url, e.message); throw e; }
      return done(url, 'تم تحديث حالة الطلب.');
    }
    const items = all('SELECT * FROM order_items WHERE order_id=?', o.id);
    return ctx.send(200, page(ctx, `الطلب ${o.number}`, html`<p>${badge(o.status)} · ${formatDate(o.created_at)} · ${o.paid ? 'مدفوع' : 'غير مدفوع'}</p>
    <div class="two"><section class="panel"><h2>العميل</h2><p><a href="/admin/customers/${o.customer_id}">${o.name}</a><br><a href="tel:${o.phone}" dir="ltr">${o.phone}</a>${o.email ? html`<br>${o.email}` : ''}</p><p>${o.governorate}، ${o.city}<br>${o.address}</p>${o.notes ? html`<p class="note">${o.notes}</p>` : ''}<p>الدفع: ${{ cod: 'عند الاستلام', instapay: 'إنستاباي', wallet: 'محفظة' }[o.payment_method]}</p></section>
    <section class="panel"><h2>الأصناف</h2><ul class="mini">${items.map((i) => html`<li><span>${i.name} – ${i.label} × ${i.qty}</span><span>${money(i.unit_price * i.qty)}</span></li>`)}</ul>
    <dl class="totals"><div><dt>المجموع</dt><dd>${money(o.subtotal)}</dd></div><div><dt>الخصم ${o.coupon_code || ''}</dt><dd>${money(o.discount)}</dd></div><div><dt>الشحن</dt><dd>${money(o.shipping)}</dd></div><div class="total"><dt>الإجمالي</dt><dd>${money(o.total)}</dd></div></dl></section></div>
    <div class="actions">${NEXT[o.status].map((s) => postButton(ctx, url, s === 'cancelled' ? 'إلغاء الطلب' : `تحديد: ${STATUSES[s]}`, { cls: s === 'cancelled' ? 'btn danger-btn' : 'btn', fields: { status: s }, confirm: s === 'cancelled' ? 'إلغاء الطلب وإعادة الكميات للمخزون؟' : undefined }))}
    ${postButton(ctx, url, o.paid ? 'تعليم كغير مدفوع' : 'تعليم كمدفوع', { cls: 'btn ghost', fields: { action: 'paid' } })}</div>`));
  }

  if (url === '/admin/products' && !post) {
    const rows = all('SELECT p.*, c.name cat FROM products p JOIN categories c ON c.id=p.category_id ORDER BY p.id DESC').map((p) => {
      const vs = all('SELECT * FROM variants WHERE product_id=? AND active=1 ORDER BY position', p.id).map(catalog.decorateVariant);
      return html`<tr><td><a href="/admin/products/${p.id}">${p.name}</a></td><td>${p.cat}</td><td>${vs.map((x) => html`<div>${x.label}: ${money(x.final)}</div>`)}</td><td>${vs.map((x) => html`<div>${x.stock}</div>`)}</td><td>${p.active ? 'ظاهر' : 'مخفي'}</td></tr>`;
    });
    return ctx.send(200, page(ctx, 'المنتجات', html`<p><a class="btn" href="/admin/products/new">+ منتج جديد</a></p>${table(['المنتج', 'القسم', 'الأسعار', 'المخزون', 'الحالة'], rows)}`));
  }
  if (url === '/admin/products/new') return post ? saveProduct(ctx, 0) : ctx.send(200, productForm(ctx, { active: 1 }));
  if ((m = /^\/admin\/products\/(\d+)$/.exec(url))) {
    const p = get('SELECT * FROM products WHERE id=?', Number(m[1]));
    if (!p) return fail('/admin/products', 'المنتج غير موجود.');
    return post ? saveProduct(ctx, p.id) : ctx.send(200, productForm(ctx, { ...p, variants: all('SELECT * FROM variants WHERE product_id=? ORDER BY position, id', p.id) }));
  }
  if (post && (m = /^\/admin\/products\/(\d+)\/delete$/.exec(url))) {
    const imgs = all('SELECT path FROM product_images WHERE product_id=?', Number(m[1]));
    run('DELETE FROM products WHERE id=?', Number(m[1])); imgs.forEach((i) => removeFile(i.path));
    return done('/admin/products', 'تم حذف المنتج.');
  }
  if (post && (m = /^\/admin\/images\/(\d+)\/(first|delete)$/.exec(url))) {
    const img = get('SELECT * FROM product_images WHERE id=?', Number(m[1]));
    if (!img) return fail('/admin/products', 'الصورة غير موجودة.');
    if (m[2] === 'delete') { run('DELETE FROM product_images WHERE id=?', img.id); removeFile(img.path); }
    else run('UPDATE product_images SET position=(SELECT MIN(position)-1 FROM product_images WHERE product_id=?) WHERE id=?', img.product_id, img.id);
    return done(`/admin/products/${img.product_id}`, 'تم تحديث الصور.');
  }

  if (url === '/admin/categories') {
    if (post) {
      const id = Number(b.id) || 0;
      if (b.action === 'delete') {
        if (get('SELECT 1 x FROM products WHERE category_id=?', id)) return fail(url, 'انقل منتجات القسم أو احذفها أولاً.');
        run('DELETE FROM categories WHERE id=?', id); return done(url, 'تم حذف القسم.');
      }
      const name = clean(b.name, 60); const slug = slugify(name);
      if (!slug || get('SELECT 1 x FROM categories WHERE (name=? OR slug=?) AND id!=?', name, slug, id)) return fail(url, 'اسم القسم فارغ أو مستخدم.');
      if (id) run('UPDATE categories SET name=?, description=? WHERE id=?', name, clean(b.description, 200), id); // يبقى الرابط ثابتاً
      else run('INSERT INTO categories(name,slug,description,image,position) VALUES(?,?,?,?,?)', name, slug, clean(b.description, 200), '/static/img/no-image.svg', 99);
      return done(url, 'تم حفظ القسم.');
    }
    const form = (c = {}) => html`<div class="panel"><form method="post" class="inline-form">${csrf(ctx)}<input type="hidden" name="id" value="${c.id ?? ''}"><label class="sr" for="cn${c.id}">اسم القسم</label><input id="cn${c.id}" name="name" value="${c.name ?? ''}" placeholder="اسم القسم" required maxlength="60"><label class="sr" for="cd${c.id}">الوصف</label><input id="cd${c.id}" name="description" value="${c.description ?? ''}" placeholder="وصف قصير" maxlength="200"><button class="btn">${c.id ? 'حفظ' : 'إضافة قسم'}</button></form>
      ${c.id ? postButton(ctx, url, 'حذف', { cls: 'linkbtn danger', fields: { id: c.id, action: 'delete' }, confirm: 'حذف القسم؟' }) : ''}</div>`;
    return ctx.send(200, page(ctx, 'الأقسام', html`${catalog.categories().map(form)}<h2>قسم جديد</h2>${form()}`));
  }

  if (url === '/admin/customers' && !post) {
    const term = clean(ctx.query.get('q'), 40); const like = `%${term}%`;
    const rows = all("SELECT c.*, COUNT(o.id) n, COALESCE(SUM(CASE WHEN o.status!='cancelled' THEN o.total END),0) s FROM customers c LEFT JOIN orders o ON o.customer_id=c.id WHERE c.name LIKE ? OR c.phone LIKE ? GROUP BY c.id ORDER BY c.id DESC LIMIT 200", like, like);
    return ctx.send(200, page(ctx, 'العملاء', html`<form method="get" class="panel inline-form"><label class="sr" for="cq">بحث</label><input id="cq" name="q" value="${term}" placeholder="الاسم أو الموبايل"><button class="btn">بحث</button></form>
      ${table(['العميل', 'الموبايل', 'الطلبات', 'إجمالي الطلبات'], rows.map((c) => html`<tr><td><a href="/admin/customers/${c.id}">${c.name}</a></td><td dir="ltr">${c.phone}</td><td>${c.n}</td><td>${money(c.s)}</td></tr>`), 'يظهر العملاء هنا بعد أول طلب.')}`));
  }
  if ((m = /^\/admin\/customers\/(\d+)$/.exec(url))) {
    const c = get('SELECT * FROM customers WHERE id=?', Number(m[1]));
    if (!c) return fail('/admin/customers', 'العميل غير موجود.');
    const orders = all('SELECT * FROM orders WHERE customer_id=? ORDER BY id DESC', c.id);
    if (post) {
      if (b.action === 'delete') {
        if (orders.length) return fail(url, 'لا يمكن حذف عميل له طلبات؛ سجلات الطلبات يجب أن تبقى.');
        run('DELETE FROM customers WHERE id=?', c.id); return done('/admin/customers', 'تم حذف العميل.');
      }
      if (clean(b.name, 80).length < 2) return fail(url, 'الاسم مطلوب.');
      run('UPDATE customers SET name=?, email=?, notes=? WHERE id=?', clean(b.name, 80), clean(b.email, 120), clean(b.notes, 500), c.id);
      return done(url, 'تم حفظ بيانات العميل.');
    }
    return ctx.send(200, page(ctx, c.name, html`<form method="post" class="panel form-grid">${csrf(ctx)}<p>الموبايل: <span dir="ltr">${c.phone}</span></p>${input('الاسم', 'name', c.name, 'required')}${input('البريد', 'email', c.email, '', 'email')}${area('ملاحظات داخلية', 'notes', c.notes)}<button class="btn">حفظ</button></form>
      ${table(ORDER_HEADS, orderRows(orders))}${!orders.length ? postButton(ctx, url, 'حذف العميل', { cls: 'btn danger-btn', fields: { action: 'delete' }, confirm: 'حذف العميل؟' }) : ''}`));
  }

  if (url === '/admin/discounts') {
    if (post) {
      if (b.action === 'toggle') { run('UPDATE coupons SET active=1-active WHERE id=?', Number(b.id)); return done(url, 'تم التحديث.'); }
      if (b.action === 'delete') { run('DELETE FROM coupons WHERE id=?', Number(b.id)); return done(url, 'تم حذف الكود.'); }
      const code = clean(b.code, 30).toUpperCase(); const type = b.type === 'fixed' ? 'fixed' : 'percent';
      const value = type === 'percent' ? parseIntStrict(b.value) : parseMoney(b.value);
      const min = b.min ? parseMoney(b.min) : 0; const uses = b.uses ? parseIntStrict(b.uses) : null;
      if (!/^[A-Z0-9_-]{3,30}$/.test(code)) return fail(url, 'الكود من 3 إلى 30 حرفاً إنجليزياً أو رقماً دون مسافات.');
      if (!value || (type === 'percent' && value > 90)) return fail(url, 'قيمة الخصم غير صحيحة (النسبة من 1 إلى 90).');
      if (min == null || (b.uses && !uses)) return fail(url, 'تحقق من الحد الأدنى وعدد المرات.');
      if (get('SELECT 1 x FROM coupons WHERE code=?', code)) return fail(url, 'هذا الكود موجود مسبقاً.');
      run('INSERT INTO coupons(code,type,value,min_subtotal,max_uses,ends) VALUES(?,?,?,?,?,?)', code, type, value, min, uses, /^\d{4}-\d{2}-\d{2}$/.test(b.ends) ? b.ends : null);
      return done(url, 'تم إنشاء الكود.');
    }
    const rows = all('SELECT * FROM coupons ORDER BY id DESC').map((c) => html`<tr><td dir="ltr">${c.code}</td><td>${c.type === 'percent' ? `${c.value}%` : money(c.value)}</td><td>${money(c.min_subtotal)}</td><td>${c.used}${c.max_uses ? ` / ${c.max_uses}` : ''}</td><td>${c.ends || 'بلا'}</td><td>${c.active ? 'فعال' : 'موقوف'}</td><td>${postButton(ctx, url, c.active ? 'إيقاف' : 'تفعيل', { fields: { action: 'toggle', id: c.id } })} ${postButton(ctx, url, 'حذف', { cls: 'linkbtn danger', fields: { action: 'delete', id: c.id }, confirm: 'حذف الكود؟' })}</td></tr>`);
    return ctx.send(200, page(ctx, 'الخصومات', html`<form method="post" class="panel form-grid">${csrf(ctx)}${input('الكود', 'code', '', 'required dir="ltr" maxlength="30"')}
      <div class="field"><label for="a-type">النوع</label><select id="a-type" name="type"><option value="percent">نسبة %</option><option value="fixed">مبلغ ثابت (ج.م)</option></select></div>
      ${input('القيمة', 'value', '', 'required inputmode="decimal"')}${input('حد أدنى للمشتريات (ج.م)', 'min', '', 'inputmode="decimal"')}${input('أقصى عدد استخدامات', 'uses', '', 'inputmode="numeric"')}${input('ينتهي في', 'ends', '', '', 'date')}<button class="btn">إنشاء الكود</button></form>
      ${table(['الكود', 'الخصم', 'الحد الأدنى', 'الاستخدام', 'ينتهي', 'الحالة', 'إجراءات'], rows, 'لا توجد أكواد خصم.')}
      <p class="note">لعمل عرض على منتج بعينه استخدم «سعر العرض» في صفحة المنتج.</p>`));
  }

  if (url === '/admin/reviews') {
    if (post) {
      if (b.action === 'approve') run("UPDATE reviews SET status='approved' WHERE id=?", Number(b.id));
      else run("UPDATE reviews SET status='rejected' WHERE id=?", Number(b.id));
      return done(url, 'تم تحديث التقييم.');
    }
    const rows = all('SELECT r.*, p.name pname, o.number FROM reviews r JOIN products p ON p.id=r.product_id JOIN orders o ON o.id=r.order_id ORDER BY r.id DESC').map((r) => html`<tr><td>${r.pname}</td><td>${r.name}<br><small dir="ltr">${r.number}</small></td><td>${r.rating}/5</td><td>${r.comment}</td><td>${{ pending: 'بانتظار المراجعة', approved: 'منشور', rejected: 'مرفوض' }[r.status]}</td><td>${postButton(ctx, url, 'نشر', { fields: { id: r.id, action: 'approve' } })} ${postButton(ctx, url, 'رفض', { cls: 'linkbtn danger', fields: { id: r.id, action: 'reject' } })}</td></tr>`);
    return ctx.send(200, page(ctx, 'التقييمات', html`<p class="muted">التقييمات ترد فقط من طلبات مسلّمة. ارفض المسيء أو غير المتعلق بالمنتج، لا مجرد السلبي.</p>${table(['المنتج', 'العميل', 'التقييم', 'التعليق', 'الحالة', 'إجراء'], rows)}`));
  }

  if (url === '/admin/messages') {
    if (post) { run('UPDATE messages SET handled=1-handled WHERE id=?', Number(b.id)); return done(url, 'تم التحديث.'); }
    return ctx.send(200, page(ctx, 'الرسائل', html`${table(['التاريخ', 'المرسل', 'الموضوع والرسالة', 'الحالة'], all('SELECT * FROM messages ORDER BY id DESC LIMIT 200').map((x) => html`<tr><td>${formatDate(x.created_at)}</td><td>${x.name}<br><span dir="ltr">${x.contact}</span></td><td><strong>${x.subject}</strong><br>${x.body}</td><td>${postButton(ctx, url, x.handled ? 'تم الرد ✓' : 'تعليم كتم الرد', { fields: { id: x.id } })}</td></tr>`))}`));
  }
  if (url === '/admin/subscribers') {
    if (post) { run('DELETE FROM subscribers WHERE id=?', Number(b.id)); return done(url, 'تم إلغاء الاشتراك.'); }
    return ctx.send(200, page(ctx, 'المشتركون', table(['البريد', 'التاريخ', 'إجراء'], all('SELECT * FROM subscribers ORDER BY id DESC').map((s) => html`<tr><td dir="ltr">${s.email}</td><td>${formatDate(s.created_at)}</td><td>${postButton(ctx, url, 'حذف', { cls: 'linkbtn danger', fields: { id: s.id } })}</td></tr>`))));
  }

  if (url === '/admin/shipping') {
    if (post) {
      const free = b.free ? parseMoney(b.free) : 0;
      const zones = all('SELECT * FROM shipping_zones');
      const updates = zones.map((z) => ({ id: z.id, fee: parseMoney(b[`fee_${z.id}`]), eta: clean(b[`eta_${z.id}`], 40), active: b[`on_${z.id}`] ? 1 : 0 }));
      if (free == null || updates.some((u) => u.fee == null || !u.eta)) return fail(url, 'تحقق من الرسوم والمدد؛ لم يُحفظ شيء.');
      tx(() => { setSetting('free_shipping_over', String(free)); updates.forEach((u) => run('UPDATE shipping_zones SET fee=?, eta=?, active=? WHERE id=?', u.fee, u.eta, u.active, u.id)); });
      return done(url, 'تم حفظ إعدادات الشحن.');
    }
    return ctx.send(200, page(ctx, 'الشحن', html`<form method="post" class="panel">${csrf(ctx)}${input('شحن مجاني للطلبات من (ج.م) — صفر للإلغاء', 'free', rial(Number(setting('free_shipping_over'))), 'inputmode="decimal"')}
      ${table(['المحافظة', 'الرسوم (ج.م)', 'المدة', 'متاح'], all('SELECT * FROM shipping_zones ORDER BY id').map((z) => html`<tr><td>${z.name}</td><td><input aria-label="رسوم ${z.name}" name="fee_${z.id}" value="${rial(z.fee)}" inputmode="decimal"></td><td><input aria-label="مدة ${z.name}" name="eta_${z.id}" value="${z.eta}"></td><td><input type="checkbox" aria-label="تفعيل ${z.name}" name="on_${z.id}" ${z.active ? raw('checked') : ''}></td></tr>`))}<button class="btn">حفظ</button></form>`));
  }

  if (url === '/admin/settings') {
    const fields = [['store_name', 'اسم المتجر'], ['tagline', 'العبارة التعريفية'], ['phone', 'الهاتف'], ['whatsapp', 'واتساب (بالكود الدولي 20…)'], ['email', 'البريد الإلكتروني'], ['address', 'العنوان'], ['facebook', 'رابط فيسبوك'], ['instagram', 'رابط إنستغرام'], ['tiktok', 'رابط تيك توك'], ['instapay_address', 'عنوان إنستاباي (يُظهر خيار الدفع)'], ['wallet_number', 'رقم المحفظة (يُظهر خيار الدفع)']];
    const texts = [['about', 'من نحن'], ['shipping_policy', 'سياسة الشحن'], ['returns_policy', 'سياسة الاسترجاع'], ['privacy_policy', 'سياسة الخصوصية']];
    if (post) {
      if (b.action === 'password') {
        const a = get('SELECT * FROM admins WHERE id=?', ctx.session.admin_id);
        if (!verifyPassword(String(b.current || ''), a.password_hash)) return fail(url, 'كلمة المرور الحالية غير صحيحة.');
        if (String(b.next || '').length < 10) return fail(url, 'كلمة المرور الجديدة 10 أحرف على الأقل.');
        run('UPDATE admins SET password_hash=? WHERE id=?', hashPassword(String(b.next)), a.id);
        run('DELETE FROM sessions WHERE admin_id=? AND token_hash!=?', a.id, ctx.session.token_hash);
        return done(url, 'تم تغيير كلمة المرور.');
      }
      for (const k of ['facebook', 'instagram', 'tiktok']) if (b[k] && !/^https:\/\/\S+$/.test(clean(b[k], 200))) return fail(url, 'روابط التواصل يجب أن تبدأ بـ https://');
      if (!clean(b.store_name) || !clean(b.tagline)) return fail(url, 'اسم المتجر والعبارة مطلوبان.');
      if (texts.some(([k]) => !clean(b[k], 6000))) return fail(url, 'نصوص الصفحات لا يمكن أن تكون فارغة.');
      fields.forEach(([k]) => setSetting(k, clean(b[k], 200)));
      texts.forEach(([k]) => setSetting(k, clean(String(b[k]).replace(/\r/g, ''), 6000)));
      return done(url, 'تم حفظ الإعدادات.');
    }
    return ctx.send(200, page(ctx, 'الإعدادات', html`<form method="post" class="panel form-grid">${csrf(ctx)}${fields.map(([k, t]) => input(t, k, setting(k), 'maxlength="200"'))}${texts.map(([k, t]) => area(`${t} (ابدأ العنوان الفرعي بـ ##)`, k, setting(k), 'required maxlength="6000"'))}<button class="btn">حفظ الإعدادات</button></form>
      <form method="post" class="panel form-grid">${csrf(ctx)}<input type="hidden" name="action" value="password"><h2 class="wide">تغيير كلمة المرور</h2>${input('الحالية', 'current', '', 'required autocomplete="current-password"', 'password')}${input('الجديدة', 'next', '', 'required minlength="10" autocomplete="new-password"', 'password')}<button class="btn">تغيير</button></form>`));
  }
  return ctx.send(404, page(ctx, 'غير موجود', html`<p><a href="/admin">العودة للوحة</a></p>`));
}

const loginPage = (ctx, error) => page(ctx, 'دخول المدير', html`${error ? html`<p class="alert error" role="alert">${error}</p>` : ''}<form method="post" action="/admin/login" class="panel login">${input('اسم المستخدم', 'username', '', 'required autocomplete="username" dir="ltr"')}${input('كلمة المرور', 'password', '', 'required autocomplete="current-password"', 'password')}<button class="btn block">دخول</button></form>`);

module.exports = { handle, upload, loginPage };
