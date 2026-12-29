'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { get, run, DATA_DIR } = require('./src/db');
const { seed } = require('./src/seed');
const auth = require('./src/auth');
const catalog = require('./src/catalog');
const carts = require('./src/cart');
const orders = require('./src/orders');
const pages = require('./src/pages');
const admin = require('./src/admin');
const { clean, isEmail, normalizePhone, parseIntStrict, token } = require('./src/util');

const PORT = Number(process.env.PORT) || 3000;
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const SECURE = BASE_URL.startsWith('https://');
const TYPES = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8' };
const SECURITY = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
  ...(SECURE ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
};

/* تحديد معدل الطلبات في الذاكرة (خادم واحد) */
const hits = new Map();
function limited(key, max, ms) {
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < ms);
  list.push(now); hits.set(key, list);
  if (hits.size > 5000) hits.clear();
  return list.length > max;
}

const cookie = (name, value, { maxAge, strict } = {}) =>
  `${name}=${value}; Path=/; HttpOnly; SameSite=${strict ? 'Strict' : 'Lax'}${SECURE ? '; Secure' : ''}${maxAge != null ? `; Max-Age=${maxAge}` : ''}`;
const parseCookies = (h = '') => Object.fromEntries(h.split(';').map((c) => c.trim().split('=')).filter((c) => c.length === 2));

function send(req, res, status, type, body, headers = {}) {
  let out = Buffer.from(body);
  const h = { ...SECURITY, 'Content-Type': type, ...headers };
  if (out.length > 1024 && /text|javascript|json|svg|xml/.test(type) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    out = zlib.gzipSync(out); h['Content-Encoding'] = 'gzip'; h.Vary = 'Accept-Encoding';
  }
  h['Content-Length'] = out.length;
  res.writeHead(status, h);
  res.end(req.method === 'HEAD' ? undefined : out);
}

function serveFile(req, res, root, rel) {
  const file = path.resolve(root, rel);
  const type = TYPES[path.extname(file)];
  if (!file.startsWith(root + path.sep) || !type) return false;
  let stat;
  try { stat = fs.statSync(file); } catch { return false; }
  if (!stat.isFile()) return false;
  const etag = `"${stat.size.toString(36)}-${Math.round(stat.mtimeMs).toString(36)}"`;
  const cache = /\.(woff2|jpg|png|webp)$/.test(file) ? 'public, max-age=2592000' : 'public, max-age=3600';
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, { ETag: etag, 'Cache-Control': cache }); res.end(); return true; }
  send(req, res, 200, type, fs.readFileSync(file), { ETag: etag, 'Cache-Control': cache });
  return true;
}

const readBody = (req, max) => new Promise((resolve, reject) => {
  const chunks = []; let size = 0;
  req.on('data', (c) => { size += c.length; if (size > max) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
  req.on('end', () => resolve(Buffer.concat(chunks)));
  req.on('error', reject);
});

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { pathname = '/__bad'; }
  const method = req.method === 'HEAD' ? 'GET' : req.method;

  if (method === 'GET' && pathname.startsWith('/static/') && serveFile(req, res, path.join(__dirname, 'public'), pathname.slice(8))) return;
  if (method === 'GET' && pathname.startsWith('/uploads/') && serveFile(req, res, path.join(DATA_DIR, 'uploads'), pathname.slice(9))) return;
  if (method === 'GET' && pathname === '/robots.txt') return send(req, res, 200, 'text/plain; charset=utf-8', `User-agent: *\nDisallow: /admin\nDisallow: /cart\nDisallow: /checkout\nDisallow: /order/\nSitemap: ${BASE_URL}/sitemap.xml\n`);
  if (method === 'GET' && pathname === '/sitemap.xml') {
    const urls = ['/', '/products', '/offers', '/contact', ...Object.keys(pages.TEXT_PAGES), ...catalog.categories().map((c) => `/category/${c.slug}`),
      ...catalog.search({ perPage: 10000 }).items.map((p) => `/product/${p.slug}`)];
    return send(req, res, 200, 'application/xml; charset=utf-8', `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${BASE_URL}${encodeURI(u)}</loc></url>`).join('')}</urlset>`);
  }

  const cookies = parseCookies(req.headers.cookie);
  const cart = carts.parseCart(cookies.cart);
  const current = carts.quote(cart);
  const set = [];
  let flash = null;
  if (cookies.flash) { try { flash = JSON.parse(Buffer.from(cookies.flash, 'base64url')); } catch { /* كوكي تالف */ } }
  const ip = (process.env.TRUST_PROXY ? req.headers['x-forwarded-for']?.split(',').pop().trim() : null) || req.socket.remoteAddress;

  const ctx = {
    path: pathname, method, query: url.searchParams, baseUrl: BASE_URL, cartCount: current.count, flash, body: {},
    send(status, body) {
      if (ctx.flash && cookies.flash) set.push(cookie('flash', '', { maxAge: 0 }));
      send(req, res, status, 'text/html; charset=utf-8', body, { 'Cache-Control': 'no-store', 'Set-Cookie': set });
    },
    json(status, data) { send(req, res, status, 'application/json; charset=utf-8', JSON.stringify(data), { 'Cache-Control': 'no-store', 'Set-Cookie': set }); },
    redirect(to, message) {
      if (message) set.push(cookie('flash', Buffer.from(JSON.stringify(message)).toString('base64url'), { maxAge: 60 }));
      res.writeHead(303, { ...SECURITY, Location: encodeURI(to), 'Set-Cookie': set }); res.end();
    },
  };
  const notFound = () => ctx.send(404, pages.errorPage(ctx, 404, 'الصفحة غير موجودة', 'ربما تغيّر الرابط أو أُزيل المنتج.'));
  const isAdmin = pathname === '/admin' || pathname.startsWith('/admin/');
  if (isAdmin) ctx.session = auth.getSession(cookies.sid);

  if (method === 'POST') {
    // حماية CSRF: نرفض أي طلب من مصدر آخر
    const origin = req.headers.origin;
    const originHost = origin && URL.canParse(origin) ? new URL(origin).host : null;
    if (req.headers['sec-fetch-site'] === 'cross-site' || (origin && originHost !== req.headers.host && origin !== new URL(BASE_URL).origin)) {
      return ctx.send(403, pages.errorPage(ctx, 403, 'طلب مرفوض', 'أعد فتح الصفحة وحاول مرة أخرى.'));
    }
    const isUpload = /^\/admin\/products\/\d+\/image$/.test(pathname);
    if (isUpload && !ctx.session) return ctx.json(401, { error: 'انتهت الجلسة، سجّل الدخول من جديد.' });
    const buf = await readBody(req, isUpload ? 3 * 1024 * 1024 : 200 * 1024);
    if (isUpload) ctx.raw = buf; else ctx.body = Object.fromEntries(new URLSearchParams(buf.toString('utf8')));
  } else if (method !== 'GET') return ctx.send(405, pages.errorPage(ctx, 405, 'طلب غير مدعوم', 'استخدم روابط الموقع.'));

  const b = ctx.body;

  if (isAdmin) {
    if (pathname === '/admin/login') {
      if (method === 'GET') return ctx.session ? ctx.redirect('/admin') : ctx.send(200, admin.loginPage(ctx));
      if (limited(`login:${ip}`, 8, 15 * 60e3)) return ctx.send(429, admin.loginPage(ctx, 'محاولات كثيرة. انتظر 15 دقيقة.'));
      const a = get('SELECT * FROM admins WHERE username=?', clean(b.username, 40));
      if (!a || !auth.verifyPassword(String(b.password || ''), a.password_hash)) return ctx.send(401, admin.loginPage(ctx, 'بيانات الدخول غير صحيحة.'));
      set.push(cookie('sid', auth.createSession(a.id), { strict: true, maxAge: auth.HOURS * 3600 }));
      return ctx.redirect('/admin');
    }
    if (!ctx.session) return ctx.redirect('/admin/login');
    let m;
    if (method === 'POST' && (m = /^\/admin\/products\/(\d+)\/image$/.exec(pathname))) {
      if (req.headers['x-csrf-token'] !== ctx.session.csrf) return ctx.json(403, { error: 'رمز الحماية غير صحيح.' });
      return admin.upload(ctx, Number(m[1]));
    }
    if (method === 'POST' && b._csrf !== ctx.session.csrf) return ctx.send(403, pages.errorPage(ctx, 403, 'طلب مرفوض', 'أعد فتح الصفحة وحاول مرة أخرى.'));
    if (pathname === '/admin/logout' && method === 'POST') { auth.endSession(cookies.sid); set.push(cookie('sid', '', { maxAge: 0 })); return ctx.redirect('/admin/login'); }
    return admin.handle(ctx);
  }

  const saveCart = (c) => set.push(cookie('cart', carts.serializeCart(c), { maxAge: 30 * 86400 }));
  const wantsJson = (req.headers.accept || '').includes('application/json');

  if (method === 'POST') {
    if (pathname === '/cart/add') {
      const id = Number(b.variant); const qty = parseIntStrict(b.qty);
      const v = carts.findVariant(id);
      const c = current.cleaned;
      const line = c.i.find((x) => x[0] === id);
      const max = v ? Math.min(v.stock, carts.MAX_QTY) : 0;
      let error = null;
      if (!v) error = 'هذا المنتج غير متاح.';
      else if (v.stock <= 0) error = 'نفدت الكمية من هذا المنتج.';
      else if (!qty) error = 'اختر كمية صحيحة.';
      else if ((line?.[1] || 0) + qty > max) error = `المتاح ${max} فقط${line ? `، وفي سلتك ${line[1]}` : ''}.`;
      else if (!line && c.i.length >= carts.MAX_LINES) error = 'السلة ممتلئة.';
      if (!error) { if (line) line[1] += qty; else c.i.push([id, qty]); saveCart(c); }
      const message = error ? { type: 'error', text: error } : { type: 'success', text: `أُضيف «${v.name} – ${v.label}» إلى السلة.` };
      if (wantsJson) return ctx.json(error ? 409 : 200, { message: message.text, count: carts.quote(c).count });
      return ctx.redirect(error ? (v ? `/product/${v.slug}` : '/products') : '/cart', message);
    }
    if (pathname === '/cart/update' || pathname === '/cart/remove') {
      const id = Number(b.variant); const c = current.cleaned;
      const line = c.i.find((x) => x[0] === id);
      if (!line) return ctx.redirect('/cart');
      if (pathname === '/cart/remove') { c.i = c.i.filter((x) => x[0] !== id); saveCart(c); return ctx.redirect('/cart', { type: 'success', text: 'تم حذف المنتج من السلة.' }); }
      const qty = parseIntStrict(b.qty); const v = carts.findVariant(id);
      if (!qty) return ctx.redirect('/cart', { type: 'error', text: 'الكمية يجب أن تكون 1 على الأقل. للإزالة استخدم «حذف».' });
      const max = Math.min(v.stock, carts.MAX_QTY);
      line[1] = Math.min(qty, max); saveCart(c);
      return ctx.redirect('/cart', qty > max ? { type: 'error', text: `المتاح ${max} فقط.` } : { type: 'success', text: 'تم تحديث الكمية.' });
    }
    if (pathname === '/cart/coupon') {
      if (limited(`coupon:${ip}`, 30, 10 * 60e3)) return ctx.redirect('/cart', { type: 'error', text: 'محاولات كثيرة، حاول لاحقاً.' });
      const code = clean(b.code, 30).toUpperCase();
      const c = current.cleaned;
      if (!code) { c.c = ''; saveCart(c); return ctx.redirect('/cart', { type: 'success', text: 'أُزيل كود الخصم.' }); }
      const problem = carts.couponError(carts.findCoupon(code), current.subtotal);
      if (problem) return ctx.redirect('/cart', { type: 'error', text: problem });
      c.c = code; saveCart(c); return ctx.redirect('/cart', { type: 'success', text: 'تم تطبيق الخصم.' });
    }
    if (pathname === '/cart/zone') { const c = current.cleaned; c.z = Number(b.zone) || 0; saveCart(c); return ctx.redirect('/cart'); }

    if (pathname === '/checkout') {
      if (limited(`order:${ip}`, 20, 10 * 60e3)) return ctx.redirect('/cart', { type: 'error', text: 'محاولات كثيرة، حاول بعد دقائق.' });
      const key = clean(b.key, 40) || token(16);
      const prior = get('SELECT token FROM orders WHERE checkout_key=?', key);
      if (prior) return ctx.redirect(`/order/${prior.token}`);
      if (!current.cleaned.i.length) { saveCart(current.cleaned); return ctx.redirect('/cart', { type: 'error', text: current.notices[0] || 'سلتك فارغة.' }); }
      const { data, errors } = orders.validateCheckout(b);
      const again = (problem) => {
        const q = carts.quote({ ...current.cleaned, z: data.zone });
        saveCart(q.cleaned);
        if (!q.lines.length) return ctx.redirect('/cart', { type: 'error', text: problem });
        return ctx.send(422, pages.checkout(ctx, q, { values: { ...b }, errors, problem, key }));
      };
      if (Object.keys(errors).length) return again();
      try {
        // نمرر السلة الأصلية كي يكتشف الطلب أي تغيّر في المخزون
        const order = orders.placeOrder(cart, data, key, Number(b.total));
        saveCart({ i: [], c: '', z: data.zone });
        return ctx.redirect(`/order/${order.token}`);
      } catch (e) {
        if (e instanceof orders.OrderError) return again(e.message);
        throw e;
      }
    }
    if (pathname === '/newsletter') {
      const email = clean(b.email, 120).toLowerCase();
      if (limited(`news:${ip}`, 5, 10 * 60e3)) return ctx.redirect('/', { type: 'error', text: 'محاولات كثيرة، حاول لاحقاً.' });
      if (!isEmail(email)) return ctx.redirect('/', { type: 'error', text: 'أدخل بريداً إلكترونياً صحيحاً.' });
      run('INSERT OR IGNORE INTO subscribers(email,created_at) VALUES(?,?)', email, new Date().toISOString());
      return ctx.redirect('/', { type: 'success', text: 'تم اشتراكك في النشرة.' });
    }
    if (pathname === '/contact') {
      if (limited(`contact:${ip}`, 5, 10 * 60e3)) return ctx.redirect('/contact', { type: 'error', text: 'أرسلت عدة رسائل، حاول لاحقاً.' });
      const values = { name: clean(b.name, 80), contact: clean(b.contact, 120), subject: clean(b.subject, 120), body: clean(b.body, 1500) };
      const errors = {};
      if (values.name.length < 2) errors.name = 'اكتب اسمك.';
      if (!isEmail(values.contact) && !normalizePhone(values.contact)) errors.contact = 'أدخل رقم موبايل أو بريداً صحيحاً.';
      if (values.subject.length < 3) errors.subject = 'اكتب موضوع الرسالة.';
      if (values.body.length < 10) errors.body = 'الرسالة قصيرة جداً (10 أحرف على الأقل).';
      if (Object.keys(errors).length) return ctx.send(422, pages.contact(ctx, { values, errors }));
      if (!b.website) run('INSERT INTO messages(name,contact,subject,body,created_at) VALUES(?,?,?,?,?)', values.name, values.contact, values.subject, values.body, new Date().toISOString());
      return ctx.redirect('/contact', { type: 'success', text: 'وصلتنا رسالتك، وسنرد عليك.' });
    }
    const review = /^\/product\/([^/]+)\/review$/.exec(pathname);
    if (review) {
      const p = catalog.bySlug(review[1]);
      if (!p) return notFound();
      if (limited(`review:${ip}`, 8, 10 * 60e3)) return ctx.redirect(`/product/${p.slug}`, { type: 'error', text: 'محاولات كثيرة، حاول لاحقاً.' });
      const values = { name: clean(b.name, 40), order: clean(b.order, 20).toUpperCase(), phone: clean(b.phone, 20), rating: parseIntStrict(b.rating), comment: clean(b.comment, 500) };
      const errors = {};
      if (values.name.length < 2) errors.name = 'اكتب اسمك.';
      if (!(values.rating >= 1 && values.rating <= 5)) errors.rating = 'اختر التقييم.';
      if (values.comment.length < 5) errors.comment = 'اكتب رأيك (5 أحرف على الأقل).';
      const order = get(`SELECT o.id FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.number=? AND o.phone=? AND o.status='delivered' AND i.product_id=?`, values.order, normalizePhone(values.phone) || '', p.id);
      if (!order) errors.order = 'لا يوجد طلب مسلَّم بهذا الرقم والموبايل يتضمن هذا المنتج.';
      else if (get('SELECT 1 x FROM reviews WHERE product_id=? AND order_id=?', p.id, order.id)) errors.order = 'سبق تقييم هذا المنتج من هذا الطلب.';
      if (Object.keys(errors).length) return ctx.send(422, pages.product(ctx, p, { values, errors }));
      run('INSERT INTO reviews(product_id,order_id,name,rating,comment,created_at) VALUES(?,?,?,?,?,?)', p.id, order.id, values.name, values.rating, values.comment, new Date().toISOString());
      return ctx.redirect(`/product/${p.slug}`, { type: 'success', text: 'شكراً لك. سيظهر تقييمك بعد المراجعة.' });
    }
    return notFound();
  }

  let m;
  if (pathname === '/') return ctx.send(200, pages.home(ctx));
  if (pathname === '/products' || pathname === '/offers') return ctx.send(200, pages.listing(ctx));
  if ((m = /^\/category\/([^/]+)$/.exec(pathname))) {
    const c = get('SELECT * FROM categories WHERE slug=?', m[1]);
    return c ? ctx.send(200, pages.listing(ctx, c)) : notFound();
  }
  if ((m = /^\/product\/([^/]+)$/.exec(pathname))) {
    const p = catalog.bySlug(m[1]);
    return p ? ctx.send(200, pages.product(ctx, p)) : notFound();
  }
  if (pathname === '/cart') { saveCart(current.cleaned); return ctx.send(200, pages.cart(ctx, current)); }
  if (pathname === '/checkout') {
    saveCart(current.cleaned);
    if (!current.lines.length) return ctx.redirect('/cart', { type: 'error', text: current.notices[0] || 'أضف منتجاً إلى السلة أولاً.' });
    return ctx.send(200, pages.checkout(ctx, current, { key: token(16), problem: current.notices.join(' ') || current.couponProblem }));
  }
  if (pathname === '/checkout/quote') return ctx.json(200, { total: carts.quote({ ...cart, z: Number(url.searchParams.get('zone')) || 0 }).total, html: pages.summaryRows(carts.quote({ ...cart, z: Number(url.searchParams.get('zone')) || 0 })).s });
  if ((m = /^\/order\/([\w-]{20,})$/.exec(pathname))) {
    const o = get('SELECT * FROM orders WHERE token=?', m[1]);
    return o ? ctx.send(200, pages.confirmation(ctx, o)) : notFound();
  }
  if (pathname === '/contact') return ctx.send(200, pages.contact(ctx));
  if (Object.hasOwn(pages.TEXT_PAGES, pathname)) return ctx.send(200, pages.textPage(ctx));
  return notFound();
}

seed();
const generated = auth.ensureAdmin();
const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    if (!e.status) console.error(e);
    if (!res.headersSent && !res.destroyed) send(req, res, e.status || 500, 'text/html; charset=utf-8', '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>خطأ</title><p>حدث خطأ غير متوقع. <a href="/">العودة للرئيسية</a></p>');
  });
});
server.requestTimeout = 30_000;
server.listen(PORT, () => {
  console.log(`المتجر: ${BASE_URL}\nلوحة التحكم: ${BASE_URL}/admin`);
  if (generated) console.log(`\nحساب المدير (يظهر مرة واحدة، احفظه):\n  المستخدم: admin\n  كلمة المرور: ${generated}\n`);
});
