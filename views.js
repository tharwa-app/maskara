'use strict';
const { setting } = require('./db');
const { html, raw, money, formatDate } = require('./util');
const catalog = require('./catalog');

const ICONS = {
  bag: '<path d="M6 8h12l1 12H5L6 8Z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/>', search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>', truck: '<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>',
  leaf: '<path d="M5 19c0-9 5-14 15-14 0 10-5 15-13 14M5 19l8-8"/>', cash: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
  back: '<path d="M4 9h11a5 5 0 0 1 0 10H9M4 9l4-4M4 9l4 4"/>',
};
const icon = (n) => raw(`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[n]}</svg>`);
const csrfless = ''; // نماذج المتجر محمية بفحص Origin وSameSite

function layout(ctx, { title, description, body, path: canonical = ctx.path, noindex = false, jsonld = [], image = '/static/img/hero.svg' }) {
  const name = setting('store_name');
  const full = title ? `${title} | ${name}` : `${name} – ${setting('tagline')}`;
  const desc = description || 'عسل ومنتجات سمسم وزيوت وتمور وأغذية طبيعية بأسعار وأوزان واضحة، مع توصيل لمحافظات مصر.';
  const url = ctx.baseUrl + encodeURI(canonical);
  const cats = catalog.categories();
  const nav = [['/', 'الرئيسية'], ['/products', 'كل المنتجات'], ['/offers', 'العروض'], ['/about', 'من نحن'], ['/contact', 'اتصل بنا']];
  const social = [['facebook', 'فيسبوك'], ['instagram', 'إنستغرام'], ['tiktok', 'تيك توك']].filter(([k]) => setting(k));
  const free = Number(setting('free_shipping_over'));
  return '<!doctype html>' + html`<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${full}</title><meta name="description" content="${desc}">
${noindex ? raw('<meta name="robots" content="noindex">') : html`<link rel="canonical" href="${url}">`}
<meta property="og:type" content="website"><meta property="og:locale" content="ar_EG"><meta property="og:title" content="${full}">
<meta property="og:description" content="${desc}"><meta property="og:url" content="${url}"><meta property="og:image" content="${ctx.baseUrl + image}">
<meta name="theme-color" content="#173d2f">
<link rel="icon" href="/static/img/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/static/fonts/tajawal-arabic-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/static/fonts/el-messiri-arabic-700-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/static/css/store.css">
<script src="/static/js/store.js" defer></script>
${jsonld.map((j) => raw(`<script type="application/ld+json">${JSON.stringify(j).replace(/</g, '\\u003c')}</script>`))}
</head>
<body>
<a class="skip" href="#main">تخطَّ إلى المحتوى</a>
${free > 0 ? html`<p class="topbar">شحن مجاني للطلبات من ${money(free)}</p>` : ''}
<header class="header">
  <div class="wrap header-row">
    <button class="iconbtn menu-toggle" type="button" aria-expanded="false" aria-controls="nav" aria-label="القائمة">${icon('menu')}</button>
    <a class="logo" href="/"><img src="/static/img/favicon.svg" width="40" height="40" alt=""><span>${name}</span></a>
    <nav id="nav" class="nav" aria-label="القائمة الرئيسية">${nav.map(([h, t]) => html`<a href="${h}" ${ctx.path === h ? raw('aria-current="page"') : ''}>${t}</a>`)}</nav>
    <form class="header-search" action="/products" method="get" role="search">
      <label class="sr" for="hq">ابحث عن منتج</label><input id="hq" name="q" type="search" placeholder="ابحث عن عسل، طحينة…" maxlength="60">
      <button class="iconbtn" aria-label="بحث">${icon('search')}</button>
    </form>
    <a class="cartlink" href="/cart" aria-label="سلة المشتريات، ${ctx.cartCount} قطعة">${icon('bag')}<span class="badge" data-cart-count ${ctx.cartCount ? '' : raw('hidden')}>${ctx.cartCount}</span></a>
  </div>
</header>
<main id="main">
${ctx.flash ? html`<div class="wrap"><p class="alert ${ctx.flash.type}" role="${ctx.flash.type === 'error' ? 'alert' : 'status'}">${ctx.flash.text}</p></div>` : ''}
${body}
</main>
<footer class="footer">
  <div class="wrap footer-grid">
    <div><p class="logo light"><img src="/static/img/favicon.svg" width="40" height="40" alt=""><span>${name}</span></p><p>${setting('tagline')}. أغذية طبيعية بمكونات وأوزان واضحة.</p></div>
    <div><h2>الأقسام</h2><ul>${cats.map((c) => html`<li><a href="/category/${c.slug}">${c.name}</a></li>`)}</ul></div>
    <div><h2>المساعدة</h2><ul><li><a href="/shipping-policy">سياسة الشحن</a></li><li><a href="/returns-policy">الاستبدال والاسترجاع</a></li><li><a href="/privacy">الخصوصية</a></li><li><a href="/contact">اتصل بنا</a></li></ul></div>
    <div><h2>تواصل معنا</h2><ul>
      ${setting('phone') ? html`<li><a href="tel:${setting('phone')}" dir="ltr">${setting('phone')}</a></li>` : ''}
      ${setting('email') ? html`<li><a href="mailto:${setting('email')}">${setting('email')}</a></li>` : ''}
      ${social.map(([k, t]) => html`<li><a href="${setting(k)}" rel="noopener noreferrer" target="_blank">${t}</a></li>`)}
      <li><a href="/contact">أرسل لنا رسالة</a></li></ul></div>
  </div>
  <p class="wrap copyright">© ${new Date().getFullYear()} ${name}. جميع الحقوق محفوظة.</p>
</footer>
<div class="toast" role="status" aria-live="polite"></div>
</body></html>`.s;
}

const stars = (n, label) => html`<span class="stars" role="img" aria-label="${label || `التقييم ${n} من 5`}">${'★'.repeat(Math.round(n))}<span>${'★'.repeat(5 - Math.round(n))}</span></span>`;

const priceTag = (v) => html`<span class="price"><strong>${money(v.final)}</strong>${v.was ? html` <s><span class="sr">السعر السابق </span>${money(v.was)}</s>` : ''}</span>`;

function productCard(p, { heading = 'h3' } = {}) {
  const v = p.main;
  return html`<article class="card reveal ${p.available ? '' : 'soldout'}">
  <a class="card-media" href="/product/${p.slug}" tabindex="-1" aria-hidden="true">
    <img src="${p.image.path}" alt="" width="800" height="800" loading="lazy" decoding="async">
    ${!p.available ? html`<span class="tag out">نفدت الكمية</span>` : v.was ? html`<span class="tag">خصم ${v.percent}%</span>` : ''}
  </a>
  <div class="card-body">
    ${raw(`<${heading} class="card-title">`)}<a href="/product/${p.slug}">${p.name}</a>${raw(`</${heading}>`)}
    <p class="muted">${p.summary}</p>
    ${p.rating.n ? html`<p>${stars(p.rating.avg)} <span class="muted">(${p.rating.n})</span></p>` : ''}
    <p class="card-price">${priceTag(v)} <span class="muted">${v.label}</span></p>
    ${p.available ? html`<form action="/cart/add" method="post" data-add>
      <input type="hidden" name="variant" value="${v.id}"><input type="hidden" name="qty" value="1">
      <button class="btn block">أضف إلى السلة<span class="sr"> – ${p.name} ${v.label}</span></button></form>`
    : html`<a class="btn ghost block" href="/product/${p.slug}">التفاصيل</a>`}
  </div>
</article>`;
}
const grid = (items, opts) => html`<div class="grid">${items.map((p) => productCard(p, opts))}</div>`;

const field = ({ name, label, type = 'text', value = '', error, required = true, attrs = '', hint }) => html`<div class="field">
  <label for="f-${name}">${label}${required ? '' : html` <span class="muted">(اختياري)</span>`}</label>
  ${type === 'textarea'
    ? html`<textarea id="f-${name}" name="${name}" rows="4" ${required ? raw('required') : ''} ${raw(attrs)} ${error ? raw(`aria-invalid="true" aria-describedby="e-${name}"`) : ''}>${value}</textarea>`
    : html`<input id="f-${name}" name="${name}" type="${type}" value="${value}" ${required ? raw('required') : ''} ${raw(attrs)} ${error ? raw(`aria-invalid="true" aria-describedby="e-${name}"`) : ''}>`}
  ${hint ? html`<small class="muted">${hint}</small>` : ''}
  <small class="error-text" id="e-${name}" ${error ? '' : raw('hidden')}>${error || ''}</small>
</div>`;

const crumbs = (items) => html`<nav class="crumbs wrap" aria-label="مسار التنقل"><ol>${items.map(([t, h]) => html`<li>${h ? html`<a href="${h}">${t}</a>` : html`<span aria-current="page">${t}</span>`}</li>`)}</ol></nav>`;

/** نص بسيط: الفقرات مفصولة بسطر فارغ، والعناوين تبدأ بـ ## */
const prose = (text) => String(text).split(/\n\s*\n/).map((block) => {
  const lines = block.trim().split('\n');
  const head = lines[0].startsWith('## ') ? html`<h2>${lines.shift().slice(3)}</h2>` : '';
  return html`${head}${lines.length ? html`<p>${lines.join(' ')}</p>` : ''}`;
});

const review = (r) => html`<li class="review">${stars(r.rating)}<p>${r.comment}</p><p class="muted"><strong>${r.name}</strong> · مشترٍ مؤكد · ${formatDate(r.created_at)}${r.product_name ? html` · <a href="/product/${r.product_slug}">${r.product_name}</a>` : ''}</p></li>`;

module.exports = { layout, productCard, grid, priceTag, stars, field, crumbs, prose, review, icon };
