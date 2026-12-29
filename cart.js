'use strict';
const { all, get, setting } = require('./db');
const { decorateVariant } = require('./catalog');
const { cairoDate, money } = require('./util');

const MAX_LINES = 30;
const MAX_QTY = 50;

/** السلة المحفوظة في الكوكي: {i: [[variantId, qty]], c: code, z: zoneId} — الأسعار لا تُؤخذ من المتصفح أبداً */
function parseCart(value) {
  try {
    const c = JSON.parse(Buffer.from(value || '', 'base64url').toString('utf8'));
    const items = (Array.isArray(c.i) ? c.i : [])
      .filter((x) => Array.isArray(x) && Number.isInteger(x[0]) && Number.isInteger(x[1]) && x[1] > 0)
      .slice(0, MAX_LINES);
    return { i: items, c: typeof c.c === 'string' ? c.c.slice(0, 30) : '', z: Number.isInteger(c.z) ? c.z : 0 };
  } catch { return { i: [], c: '', z: 0 }; }
}
const serializeCart = (c) => Buffer.from(JSON.stringify(c)).toString('base64url');

function findVariant(id) {
  const v = get(`SELECT v.*, p.name, p.slug, p.id product_id FROM variants v JOIN products p ON p.id=v.product_id
    WHERE v.id=? AND v.active=1 AND p.active=1`, id);
  return v ? decorateVariant(v) : null;
}

function couponError(coupon, subtotal) {
  if (!coupon || !coupon.active) return 'كود الخصم غير صحيح.';
  if (coupon.ends && coupon.ends < cairoDate()) return 'انتهت صلاحية كود الخصم.';
  if (coupon.max_uses != null && coupon.used >= coupon.max_uses) return 'استُنفد عدد مرات استخدام هذا الكود.';
  if (subtotal < coupon.min_subtotal) return `هذا الكود يتطلب مشتريات لا تقل عن ${money(coupon.min_subtotal)}.`;
  return null;
}
const findCoupon = (code) => get('SELECT * FROM coupons WHERE code=?', String(code).trim().toUpperCase());
const discountFor = (coupon, subtotal) => Math.min(subtotal, coupon.type === 'percent' ? Math.floor((subtotal * coupon.value) / 100) : coupon.value);

/** المصدر الوحيد لحساب المبالغ: يستخدم في السلة وإتمام الطلب */
function quote(cart) {
  const lines = [];
  const notices = [];
  const seen = new Set();
  for (const [id, wanted] of cart.i) {
    if (seen.has(id)) continue;
    seen.add(id);
    const v = findVariant(id);
    if (!v) { notices.push('أُزيل من سلتك منتج لم يعد متاحاً.'); continue; }
    if (v.stock <= 0) { notices.push(`نفد «${v.name} – ${v.label}» من المخزون فأُزيل من سلتك.`); continue; }
    let qty = Math.min(wanted, v.stock, MAX_QTY);
    if (qty < wanted) notices.push(`عُدّلت كمية «${v.name} – ${v.label}» إلى ${qty} حسب المتاح.`);
    const image = get('SELECT path, alt FROM product_images WHERE product_id=? ORDER BY position, id LIMIT 1', v.product_id)
      || { path: '/static/img/no-image.svg', alt: v.name };
    lines.push({ variantId: id, productId: v.product_id, name: v.name, slug: v.slug, label: v.label, unit: v.final, was: v.was, qty, max: Math.min(v.stock, MAX_QTY), total: v.final * qty, image });
  }
  const subtotal = lines.reduce((s, l) => s + l.total, 0);
  let coupon = null; let discount = 0; let couponProblem = null;
  if (cart.c && lines.length) {
    const found = findCoupon(cart.c);
    couponProblem = couponError(found, subtotal);
    if (!couponProblem) { coupon = found; discount = discountFor(found, subtotal); }
  }
  const zones = all('SELECT * FROM shipping_zones WHERE active=1 ORDER BY id');
  const zone = zones.find((z) => z.id === cart.z) || null;
  const freeOver = Number(setting('free_shipping_over')) || 0;
  const free = freeOver > 0 && subtotal - discount >= freeOver;
  const shipping = !lines.length || !zone ? null : free ? 0 : zone.fee;
  const total = subtotal - discount + (shipping ?? 0);
  const cleaned = { i: lines.map((l) => [l.variantId, l.qty]), c: cart.c, z: cart.z };
  return { lines, notices, subtotal, discount, coupon, couponProblem, zones, zone, freeOver, free, shipping, total, count: lines.reduce((s, l) => s + l.qty, 0), cleaned };
}

module.exports = { parseCart, serializeCart, quote, findVariant, findCoupon, couponError, MAX_QTY, MAX_LINES };
