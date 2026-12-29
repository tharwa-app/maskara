'use strict';
const { get, all, setting } = require('./db');
const { html, raw, money, parseMoney, parseIntStrict, formatDate } = require('./util');
const catalog = require('./catalog');
const v = require('./views');
const { paymentMethods, STATUSES } = require('./orders');

const emptyState = (title, text, href = '/products', cta = 'تصفّح المنتجات') =>
  html`<div class="empty"><img src="/static/img/no-image.svg" alt="" width="140" height="140"><h2>${title}</h2><p class="muted">${text}</p><a class="btn" href="${href}">${cta}</a></div>`;

const newsletter = () => html`<section class="newsletter" id="newsletter" aria-labelledby="nl"><div class="wrap">
  <div><h2 id="nl">اشترك في نشرتنا</h2><p>أخبار المنتجات الجديدة والعروض. يمكنك طلب إلغاء الاشتراك في أي وقت.</p></div>
  <form action="/newsletter" method="post" class="inline-form" data-validate>
    <label class="sr" for="nl-email">بريدك الإلكتروني</label><input id="nl-email" type="email" name="email" required placeholder="بريدك الإلكتروني" autocomplete="email">
    <button class="btn gold">اشتراك</button></form></div></section>`;

function home(ctx) {
  const featured = catalog.search({ perPage: 100 }).items.filter((p) => p.featured && p.available).slice(0, 4);
  const best = catalog.bestSellers(4);
  const offers = catalog.search({ offers: true, perPage: 4 }).items;
  const reviews = all(`SELECT r.*, p.name product_name, p.slug product_slug FROM reviews r JOIN products p ON p.id=r.product_id WHERE r.status='approved' AND p.active=1 ORDER BY r.id DESC LIMIT 3`);
  const section = (id, title, items, link) => items.length ? html`<section class="section wrap" aria-labelledby="${id}">
    <div class="section-head"><h2 id="${id}">${title}</h2><a href="${link}">عرض الكل</a></div>${v.grid(items)}</section>` : '';
  const free = Number(setting('free_shipping_over'));
  return v.layout(ctx, {
    jsonld: [{ '@context': 'https://schema.org', '@type': 'Store', name: setting('store_name'), url: ctx.baseUrl }],
    body: html`
<section class="hero"><div class="wrap hero-grid">
  <div class="hero-text"><h1>${setting('tagline')}</h1>
    <p>عسل، طحينة، زيوت وتمور. مكونات مكتوبة بوضوح، وأوزان وأسعار تعرفها قبل أن تطلب.</p>
    <p class="actions"><a class="btn gold" href="/products">تسوّق الآن</a><a class="btn outline-light" href="/category/${catalog.categories()[0]?.slug ?? ''}">اكتشف العسل</a></p></div>
  <img class="hero-art" src="/static/img/hero.svg" alt="رسم لعبوات عسل وطحينة وزيت" width="800" height="800" fetchpriority="high">
</div></section>
<ul class="perks wrap">
  <li>${v.icon('leaf')}<span><strong>مكونات معلنة</strong>لكل منتج</span></li>
  <li>${v.icon('truck')}<span><strong>توصيل للمحافظات</strong>${free > 0 ? `مجاني من ${money(free)}` : 'برسوم معلنة'}</span></li>
  <li>${v.icon('cash')}<span><strong>الدفع عند الاستلام</strong>متاح</span></li>
  <li>${v.icon('back')}<span><strong>استرجاع خلال 14 يوماً</strong><a href="/returns-policy">حسب الشروط</a></span></li>
</ul>
<section class="section wrap" aria-labelledby="cats"><div class="section-head"><h2 id="cats">تسوّق حسب القسم</h2></div>
  <div class="cats">${catalog.categories().map((c) => html`<a class="cat reveal" href="/category/${c.slug}"><img src="${c.image || '/static/img/no-image.svg'}" alt="" width="800" height="800" loading="lazy"><strong>${c.name}</strong><span class="muted">${c.count} منتجات</span></a>`)}</div></section>
${section('feat', 'منتجات مميزة', featured, '/products')}
${section('best', 'الأكثر مبيعاً', best, '/products?sort=bestselling')}
${offers.length ? html`<div class="band">${section('off', 'عروض خاصة', offers, '/offers')}</div>` : ''}
<section class="section wrap" aria-labelledby="rev"><div class="section-head"><h2 id="rev">آراء العملاء</h2></div>
  ${reviews.length ? html`<ul class="reviews cols">${reviews.map(v.review)}</ul>` : html`<p class="note">لا نعرض إلا تقييمات من استلموا طلباتهم فعلاً. اطلب، ثم شاركنا رأيك من صفحة المنتج.</p>`}
</section>
${newsletter()}` });
}

function listing(ctx, category) {
  const q = ctx.query;
  const offers = ctx.path === '/offers';
  const min = parseMoney(q.get('min')); const max = parseMoney(q.get('max'));
  const sort = Object.hasOwn(catalog.SORTS, q.get('sort')) ? q.get('sort') : 'featured';
  const cats = catalog.categories();
  const selected = category?.slug || q.get('category') || '';
  const term = (q.get('q') || '').slice(0, 60);
  const invalidRange = min != null && max != null && min > max;
  const result = catalog.search({ q: term, category: selected, min, max: invalidRange ? null : max, sort, offers, available: q.get('available') === '1', page: parseIntStrict(q.get('page')) || 1 });
  const title = category ? category.name : offers ? 'العروض' : term ? `نتائج البحث: ${term}` : 'كل المنتجات';
  const base = category ? ctx.path : offers ? '/offers' : '/products';
  const pageLink = (n) => { const p = new URLSearchParams(q); p.set('page', n); return `${base}?${p}`; };
  const filtered = [...q.keys()].some((k) => k !== 'page');
  return v.layout(ctx, {
    title, path: result.page > 1 ? `${base}?page=${result.page}` : base, noindex: filtered && !q.has('page'),
    description: category ? `${category.description}. اطلب ${category.name} أونلاين مع توصيل لمحافظات مصر.` : undefined,
    body: html`${v.crumbs([['الرئيسية', '/'], [title]])}
<div class="wrap"><h1>${title}</h1>${category ? html`<p class="muted">${category.description}</p>` : ''}
<div class="shop">
  <details class="filters" open data-filters><summary>البحث والتصفية</summary>
  <form action="${offers ? '/offers' : '/products'}" method="get">
    <div class="field"><label for="q">بحث</label><input id="q" type="search" name="q" value="${term}" maxlength="60"></div>
    <div class="field"><label for="category">القسم</label><select id="category" name="category"><option value="">كل الأقسام</option>${cats.map((c) => html`<option value="${c.slug}" ${c.slug === selected ? raw('selected') : ''}>${c.name}</option>`)}</select></div>
    <fieldset class="field"><legend>السعر (ج.م)</legend><div class="pair">
      <label class="sr" for="min">من</label><input id="min" name="min" inputmode="decimal" placeholder="من" value="${q.get('min') || ''}">
      <label class="sr" for="max">إلى</label><input id="max" name="max" inputmode="decimal" placeholder="إلى" value="${q.get('max') || ''}"></div>
      ${invalidRange ? html`<small class="error-text" role="alert">الحد الأدنى أكبر من الحد الأقصى.</small>` : ''}</fieldset>
    <div class="field"><label for="sort">الترتيب</label><select id="sort" name="sort">${[['featured', 'المميزة'], ['bestselling', 'الأكثر مبيعاً'], ['newest', 'الأحدث'], ['price-asc', 'السعر: من الأقل'], ['price-desc', 'السعر: من الأعلى']].map(([k, t]) => html`<option value="${k}" ${k === sort ? raw('selected') : ''}>${t}</option>`)}</select></div>
    <label class="check"><input type="checkbox" name="available" value="1" ${q.get('available') === '1' ? raw('checked') : ''}> المتوفر فقط</label>
    <button class="btn block">تطبيق</button>
    <a class="btn ghost block" href="${offers ? '/offers' : '/products'}">مسح التصفية</a>
  </form></details>
  <section aria-label="المنتجات"><p class="muted" role="status">عدد المنتجات: ${result.total}</p>
    ${result.items.length ? v.grid(result.items, { heading: 'h2' }) : emptyState(offers && !filtered ? 'لا توجد عروض حالياً' : 'لا توجد منتجات مطابقة', offers && !filtered ? 'تابعنا، فالعروض تتجدد.' : 'جرّب كلمة أخرى أو وسّع نطاق السعر.')}
    ${result.pages > 1 ? html`<nav class="pages" aria-label="صفحات النتائج">${Array.from({ length: result.pages }, (_, i) => html`<a href="${pageLink(i + 1)}" ${i + 1 === result.page ? raw('aria-current="page"') : ''}>${i + 1}</a>`)}</nav>` : ''}
  </section>
</div></div>` });
}

function product(ctx, p, reviewState = {}) {
  const reviews = all("SELECT * FROM reviews WHERE product_id=? AND status='approved' ORDER BY id DESC LIMIT 30", p.id);
  const related = catalog.search({ category: p.category_slug, perPage: 20 }).items.filter((x) => x.id !== p.id).slice(0, 4);
  const wanted = Number(ctx.query.get('variant'));
  const selected = p.variants.find((x) => x.id === wanted) || p.main;
  const facts = JSON.parse(p.nutrition || '[]');
  const { values = {}, errors = {} } = reviewState;
  const url = `${ctx.baseUrl}${encodeURI(`/product/${p.slug}`)}`;
  return v.layout(ctx, {
    title: p.name, description: p.summary, path: `/product/${p.slug}`, image: p.image.path,
    jsonld: [{ '@context': 'https://schema.org', '@type': 'Product', name: p.name, description: p.description, image: p.images.map((i) => ctx.baseUrl + i.path),
      offers: p.variants.map((x) => ({ '@type': 'Offer', name: x.label, price: (x.final / 100).toFixed(2), priceCurrency: 'EGP', url, availability: `https://schema.org/${x.stock > 0 ? 'InStock' : 'OutOfStock'}` })),
      ...(p.rating.n ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: p.rating.avg.toFixed(1), reviewCount: p.rating.n } } : {}) },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [['الرئيسية', '/'], [p.category_name, `/category/${p.category_slug}`], [p.name, `/product/${p.slug}`]].map(([n, h], i) => ({ '@type': 'ListItem', position: i + 1, name: n, item: ctx.baseUrl + encodeURI(h) })) }],
    body: html`${v.crumbs([['الرئيسية', '/'], [p.category_name, `/category/${p.category_slug}`], [p.name]])}
<div class="wrap product">
  <div class="gallery">
    <div class="gallery-main"><img id="main-image" src="${p.images[0]?.path || p.image.path}" alt="${p.images[0]?.alt || p.name}" width="800" height="800" fetchpriority="high"></div>
    ${p.images.length > 1 ? html`<div class="thumbs" role="group" aria-label="صور المنتج">${p.images.map((i, n) => html`<button type="button" data-src="${i.path}" data-alt="${i.alt}" aria-pressed="${n === 0 ? 'true' : 'false'}" aria-label="الصورة ${n + 1}"><img src="${i.path}" alt="" width="90" height="90"></button>`)}</div>` : ''}
  </div>
  <div class="buy">
    <h1>${p.name}</h1>
    ${p.rating.n ? html`<p>${v.stars(p.rating.avg)} <a href="#reviews">${p.rating.n} تقييم</a></p>` : ''}
    <p>${p.summary}</p>
    <form action="/cart/add" method="post" data-add id="buyform">
      <fieldset class="variants"><legend>اختر الوزن / العبوة</legend>${p.variants.map((x) => html`<label class="variant ${x.stock ? '' : 'off'}">
        <input type="radio" name="variant" value="${x.id}" ${x.id === selected.id ? raw('checked') : ''} data-price="${money(x.final)}" data-was="${x.was ? money(x.was) : ''}" data-stock="${x.stock}">
        <span><strong>${x.label}</strong><small>${x.stock ? money(x.final) : 'نفد'}</small></span></label>`)}</fieldset>
      <p class="price big" aria-live="polite"><strong id="price">${money(selected.final)}</strong> <s id="was" ${selected.was ? '' : raw('hidden')}>${selected.was ? money(selected.was) : ''}</s></p>
      <p id="stock" class="stock ${selected.stock ? (selected.stock <= 5 ? 'low' : 'ok') : 'none'}" aria-live="polite">${selected.stock ? (selected.stock <= 5 ? `متبقٍ ${selected.stock} فقط` : 'متوفر') : 'نفدت الكمية'}</p>
      <div class="buy-row">
        <div class="stepper"><button type="button" data-step="-1" aria-label="إنقاص الكمية">−</button>
          <label class="sr" for="qty">الكمية</label><input id="qty" name="qty" type="number" value="1" min="1" max="${Math.max(1, Math.min(50, selected.stock))}" required>
          <button type="button" data-step="1" aria-label="زيادة الكمية">+</button></div>
        <button class="btn grow" id="addbtn" ${selected.stock ? '' : raw('disabled')}>${selected.stock ? 'أضف إلى السلة' : 'غير متوفر'}</button>
      </div>
    </form>
  </div>
</div>
<div class="wrap details">
  <section><h2>الوصف</h2><p>${p.description}</p>
    ${p.ingredients ? html`<h3>المكونات</h3><p>${p.ingredients}</p>` : ''}${p.storage ? html`<h3>الحفظ والتنبيهات</h3><p>${p.storage}</p>` : ''}</section>
  ${facts.length ? html`<section><h2>المعلومات الغذائية</h2><table class="facts"><caption>لكل 100 ${p.variants[0].label.includes('مل') || p.variants[0].label.includes('لتر') ? 'جم من الزيت' : 'جم'} (قيم تقريبية)</caption><tbody>${facts.map(([k, val]) => html`<tr><th scope="row">${k}</th><td>${val}</td></tr>`)}</tbody></table></section>` : ''}
</div>
<section class="section wrap" id="reviews"><h2>تقييمات العملاء</h2>
  ${reviews.length ? html`<ul class="reviews">${reviews.map(v.review)}</ul>` : html`<p class="note">لا توجد تقييمات لهذا المنتج بعد.</p>`}
  <details class="review-form" ${Object.keys(errors).length ? raw('open') : ''}><summary>أضف تقييمك (لمن استلم طلبه)</summary>
    <form action="/product/${p.slug}/review" method="post" data-validate class="form-grid">
      ${v.field({ name: 'name', label: 'الاسم الظاهر', value: values.name, error: errors.name, attrs: 'minlength="2" maxlength="40"' })}
      ${v.field({ name: 'order', label: 'رقم الطلب', value: values.order, error: errors.order, attrs: 'maxlength="20" dir="ltr"', hint: 'مثل SH-1001' })}
      ${v.field({ name: 'phone', label: 'رقم الموبايل المستخدم في الطلب', type: 'tel', value: values.phone, error: errors.phone, attrs: 'maxlength="20" dir="ltr"' })}
      <div class="field"><label for="rating">التقييم</label><select id="rating" name="rating" required><option value="">اختر</option>${[5, 4, 3, 2, 1].map((n) => html`<option value="${n}" ${Number(values.rating) === n ? raw('selected') : ''}>${n} من 5</option>`)}</select><small class="error-text" ${errors.rating ? '' : raw('hidden')}>${errors.rating || ''}</small></div>
      ${v.field({ name: 'comment', label: 'رأيك', type: 'textarea', value: values.comment, error: errors.comment, attrs: 'minlength="5" maxlength="500"' })}
      <button class="btn">إرسال التقييم</button></form></details>
</section>
${related.length ? html`<section class="section wrap"><h2>منتجات ذات صلة</h2>${v.grid(related)}</section>` : ''}` });
}

const summaryRows = (q) => html`<dl class="totals">
  <div><dt>المجموع الفرعي</dt><dd>${money(q.subtotal)}</dd></div>
  ${q.discount ? html`<div class="good"><dt>خصم (${q.coupon.code})</dt><dd>− ${money(q.discount)}</dd></div>` : ''}
  <div><dt>الشحن${q.zone ? ` (${q.zone.name})` : ''}</dt><dd>${q.shipping == null ? 'يحدد باختيار المحافظة' : q.shipping === 0 ? 'مجاني' : money(q.shipping)}</dd></div>
  <div class="total"><dt>${q.shipping == null ? 'الإجمالي قبل الشحن' : 'الإجمالي'}</dt><dd>${money(q.total)}</dd></div></dl>`;

const zoneSelect = (q, error) => html`<div class="field"><label for="f-zone">المحافظة</label><select id="f-zone" name="zone" required ${error ? raw('aria-invalid="true"') : ''}><option value="">اختر المحافظة</option>${q.zones.map((z) => html`<option value="${z.id}" ${q.zone?.id === z.id ? raw('selected') : ''}>${z.name}</option>`)}</select>
  <small class="error-text" ${error ? '' : raw('hidden')}>${error || ''}</small></div>`;

function cart(ctx, q) {
  return v.layout(ctx, { title: 'سلة المشتريات', noindex: true, body: html`<div class="wrap page"><h1>سلة المشتريات</h1>
  ${q.notices.map((n) => html`<p class="alert error" role="alert">${n}</p>`)}
  ${!q.lines.length ? emptyState('سلتك فارغة', 'أضف ما يعجبك ثم عد لإتمام الطلب.') : html`<div class="checkout">
  <ul class="lines">${q.lines.map((l) => html`<li class="line">
    <img src="${l.image.path}" alt="" width="96" height="96">
    <div class="line-info"><h2><a href="/product/${l.slug}">${l.name}</a></h2><p class="muted">${l.label} · ${money(l.unit)} للقطعة</p>
      <form action="/cart/update" method="post" class="qty-form" data-auto><input type="hidden" name="variant" value="${l.variantId}">
        <div class="stepper"><button type="button" data-step="-1" aria-label="إنقاص كمية ${l.name}">−</button><label class="sr" for="q${l.variantId}">كمية ${l.name}</label>
        <input id="q${l.variantId}" type="number" name="qty" min="1" max="${l.max}" value="${l.qty}" required><button type="button" data-step="1" aria-label="زيادة كمية ${l.name}">+</button></div>
        <button class="linkbtn nojs">تحديث</button></form></div>
    <div class="line-end"><strong>${money(l.total)}</strong>
      <form action="/cart/remove" method="post"><input type="hidden" name="variant" value="${l.variantId}"><button class="linkbtn danger">حذف<span class="sr"> ${l.name} ${l.label}</span></button></form></div>
  </li>`)}</ul>
  <aside class="summary" aria-label="ملخص الطلب"><h2>ملخص الطلب</h2>
    <form action="/cart/coupon" method="post" class="coupon"><label for="code">كود الخصم</label><div class="pair"><input id="code" name="code" value="${q.coupon?.code || ''}" maxlength="30" dir="ltr" autocomplete="off"><button class="btn ghost">تطبيق</button></div></form>
    ${q.couponProblem ? html`<p class="alert error" role="alert">${q.couponProblem}</p>` : ''}
    ${q.coupon ? html`<form action="/cart/coupon" method="post"><input type="hidden" name="code" value=""><button class="linkbtn">إزالة الكود</button></form>` : ''}
    <form action="/cart/zone" method="post" data-auto>${zoneSelect(q)}<button class="linkbtn nojs">حساب الشحن</button></form>
    ${q.freeOver && !q.free ? html`<p class="note">أضف ${money(q.freeOver - (q.subtotal - q.discount))} لتحصل على شحن مجاني.</p>` : ''}
    ${summaryRows(q)}
    <a class="btn gold block" href="/checkout">إتمام الطلب</a><a class="btn ghost block" href="/products">متابعة التسوق</a>
  </aside></div>`}</div>` });
}

function checkout(ctx, q, { values = {}, errors = {}, problem, key }) {
  const methods = paymentMethods();
  return v.layout(ctx, { title: 'إتمام الطلب', noindex: true, body: html`<div class="wrap page"><h1>إتمام الطلب</h1>
  ${problem ? html`<p class="alert error" role="alert">${problem}</p>` : ''}
  ${Object.keys(errors).length ? html`<p class="alert error" role="alert">راجع الحقول المظللة ثم أعد المحاولة.</p>` : ''}
  <form action="/checkout" method="post" class="checkout" data-validate data-once>
  <input type="hidden" name="key" value="${key}"><input type="hidden" name="total" value="${q.total}" id="expected">
  <div>
    <section class="panel"><h2>بياناتك</h2><div class="form-grid">
      ${v.field({ name: 'name', label: 'الاسم الكامل', value: values.name, error: errors.name, attrs: 'minlength="3" maxlength="80" autocomplete="name"' })}
      ${v.field({ name: 'phone', label: 'رقم الموبايل', type: 'tel', value: values.phone, error: errors.phone, attrs: 'maxlength="20" dir="ltr" autocomplete="tel" data-phone', hint: 'مثال: 01012345678' })}
      ${v.field({ name: 'email', label: 'البريد الإلكتروني', type: 'email', value: values.email, error: errors.email, required: false, attrs: 'maxlength="120" autocomplete="email"' })}
    </div></section>
    <section class="panel"><h2>عنوان الشحن</h2><div class="form-grid">
      ${zoneSelect(q, errors.zone)}
      ${v.field({ name: 'city', label: 'المدينة / الحي', value: values.city, error: errors.city, attrs: 'minlength="2" maxlength="60" autocomplete="address-level2"' })}
      ${v.field({ name: 'address', label: 'العنوان بالتفصيل', type: 'textarea', value: values.address, error: errors.address, attrs: 'minlength="10" maxlength="250" autocomplete="street-address"' })}
      ${v.field({ name: 'notes', label: 'ملاحظات للمندوب', type: 'textarea', value: values.notes, required: false, attrs: 'maxlength="300"' })}
    </div></section>
    <fieldset class="panel"><legend>طريقة الدفع</legend>
      ${methods.map((m, i) => html`<label class="pay"><input type="radio" name="payment" value="${m.id}" required ${(values.payment ? values.payment === m.id : i === 0) ? raw('checked') : ''}><span><strong>${m.name}</strong><small class="muted">${m.note}</small></span></label>`)}
      ${errors.payment ? html`<small class="error-text">${errors.payment}</small>` : ''}</fieldset>
  </div>
  <aside class="summary"><h2>ملخص الطلب</h2>
    <ul class="mini">${q.lines.map((l) => html`<li><span>${l.name} – ${l.label} × ${l.qty}</span><span>${money(l.total)}</span></li>`)}</ul>
    <div id="totals" aria-live="polite">${summaryRows(q)}</div>
    <label class="check"><input type="checkbox" name="agree" value="yes" required ${values.agree === 'yes' ? raw('checked') : ''}> <span>أوافق على <a href="/shipping-policy" target="_blank">سياسة الشحن</a> و<a href="/returns-policy" target="_blank">الاسترجاع</a></span></label>
    ${errors.agree ? html`<small class="error-text">${errors.agree}</small>` : ''}
    <button class="btn gold block">تأكيد الطلب</button><a class="btn ghost block" href="/cart">تعديل السلة</a>
  </aside></form></div>` });
}

function confirmation(ctx, o) {
  const items = all('SELECT * FROM order_items WHERE order_id=?', o.id);
  const method = paymentMethods().find((m) => m.id === o.payment_method);
  return v.layout(ctx, { title: `تأكيد الطلب ${o.number}`, noindex: true, body: html`<div class="wrap page narrow">
  <div class="success"><span aria-hidden="true">✓</span><h1>تم استلام طلبك</h1><p>رقم الطلب <strong dir="ltr">${o.number}</strong> · ${formatDate(o.created_at)}</p><p class="muted">احتفظ برقم الطلب. سنتواصل معك على <span dir="ltr">${o.phone}</span> لتأكيده.</p></div>
  <section class="panel"><h2>تفاصيل الطلب</h2><p>الحالة: <strong>${STATUSES[o.status]}</strong></p>
    <ul class="mini">${items.map((i) => html`<li><span>${i.name} – ${i.label} × ${i.qty}</span><span>${money(i.unit_price * i.qty)}</span></li>`)}</ul>
    <dl class="totals"><div><dt>المجموع الفرعي</dt><dd>${money(o.subtotal)}</dd></div>${o.discount ? html`<div class="good"><dt>الخصم</dt><dd>− ${money(o.discount)}</dd></div>` : ''}<div><dt>الشحن</dt><dd>${o.shipping ? money(o.shipping) : 'مجاني'}</dd></div><div class="total"><dt>الإجمالي</dt><dd>${money(o.total)}</dd></div></dl>
    <h3>الدفع</h3><p>${method ? `${method.name}: ${method.note}` : o.payment_method}</p>
    <h3>التوصيل إلى</h3><p>${o.name}، ${o.address}، ${o.city}، ${o.governorate}</p></section>
  <p class="actions"><a class="btn" href="/products">متابعة التسوق</a><button class="btn ghost" type="button" data-print>طباعة</button></p></div>` });
}

function contact(ctx, { values = {}, errors = {} } = {}) {
  const wa = setting('whatsapp').replace(/\D/g, '');
  const rows = [
    setting('phone') && html`<li><strong>الهاتف</strong><a href="tel:${setting('phone')}" dir="ltr">${setting('phone')}</a></li>`,
    wa && html`<li><strong>واتساب</strong><a href="https://wa.me/${wa}" rel="noopener" target="_blank">ابدأ محادثة</a></li>`,
    setting('email') && html`<li><strong>البريد</strong><a href="mailto:${setting('email')}">${setting('email')}</a></li>`,
    setting('address') && html`<li><strong>العنوان</strong>${setting('address')}</li>`,
    ...['facebook:فيسبوك', 'instagram:إنستغرام', 'tiktok:تيك توك'].map((s) => { const [k, t] = s.split(':'); return setting(k) && html`<li><strong>${t}</strong><a href="${setting(k)}" rel="noopener noreferrer" target="_blank">تابعنا</a></li>`; }),
  ].filter(Boolean);
  return v.layout(ctx, { title: 'اتصل بنا', description: 'تواصل معنا بخصوص طلبك أو منتجاتنا.', body: html`${v.crumbs([['الرئيسية', '/'], ['اتصل بنا']])}
  <div class="wrap page ${rows.length ? 'contact' : 'narrow'}"><div><h1>اتصل بنا</h1><p class="muted">اكتب رسالتك، وإن كانت عن طلب فاذكر رقمه.</p>
  <form action="/contact" method="post" class="panel form-grid" data-validate data-once>
    ${v.field({ name: 'name', label: 'الاسم', value: values.name, error: errors.name, attrs: 'minlength="2" maxlength="80" autocomplete="name"' })}
    ${v.field({ name: 'contact', label: 'موبايل أو بريد إلكتروني', value: values.contact, error: errors.contact, attrs: 'maxlength="120"' })}
    ${v.field({ name: 'subject', label: 'الموضوع', value: values.subject, error: errors.subject, attrs: 'minlength="3" maxlength="120"' })}
    ${v.field({ name: 'body', label: 'الرسالة', type: 'textarea', value: values.body, error: errors.body, attrs: 'minlength="10" maxlength="1500"' })}
    <div class="hp" aria-hidden="true"><label>اتركه فارغاً<input name="website" tabindex="-1" autocomplete="off"></label></div>
    <button class="btn">إرسال</button></form></div>
  ${rows.length ? html`<aside class="summary"><h2>وسائل التواصل</h2><ul class="contact-list">${rows}</ul></aside>` : ''}</div>` });
}

const TEXT_PAGES = {
  '/about': ['من نحن', 'about'], '/shipping-policy': ['سياسة الشحن', 'shipping_policy'],
  '/returns-policy': ['سياسة الاستبدال والاسترجاع', 'returns_policy'], '/privacy': ['سياسة الخصوصية', 'privacy_policy'],
};
function textPage(ctx) {
  const [title, key] = TEXT_PAGES[ctx.path];
  const zones = ctx.path === '/shipping-policy' ? all('SELECT * FROM shipping_zones WHERE active=1 ORDER BY id') : [];
  return v.layout(ctx, { title, description: setting(key).replace(/##\s*/g, '').replace(/\s+/g, ' ').slice(0, 150), body: html`${v.crumbs([['الرئيسية', '/'], [title]])}
  <article class="wrap page narrow prose"><h1>${title}</h1>${v.prose(setting(key))}
  ${zones.length ? html`<h2>جدول رسوم الشحن</h2><table class="facts"><thead><tr><th>المحافظة</th><th>الرسوم</th><th>المدة المتوقعة</th></tr></thead><tbody>${zones.map((z) => html`<tr><th scope="row">${z.name}</th><td>${money(z.fee)}</td><td>${z.eta}</td></tr>`)}</tbody></table>` : ''}</article>` });
}

const errorPage = (ctx, code, title, text) => v.layout(ctx, { title, noindex: true, body: html`<div class="wrap page"><h1 class="sr">${title} (${code})</h1>${emptyState(title, text, '/', 'العودة للرئيسية')}</div>` });

module.exports = { home, listing, product, cart, checkout, confirmation, contact, textPage, TEXT_PAGES, errorPage, summaryRows };
