'use strict';
const { all, get } = require('./db');
const { cairoDate, normalizeArabic } = require('./util');

const saleActive = (v, today = cairoDate()) => v.sale_price != null && (!v.sale_ends || v.sale_ends >= today);

/** أدنى سعر أساسي خلال آخر 30 يوماً: لا يُعرض خصم إلا مقارنةً به */
function referencePrice(v) {
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const inWindow = all('SELECT price FROM price_history WHERE variant_id=? AND changed_at>=?', v.id, since);
  const before = get('SELECT price FROM price_history WHERE variant_id=? AND changed_at<? ORDER BY changed_at DESC, id DESC LIMIT 1', v.id, since);
  return Math.min(v.price, ...inWindow.map((r) => r.price), ...(before ? [before.price] : []));
}

function decorateVariant(v) {
  const final = saleActive(v) ? v.sale_price : v.price;
  const ref = saleActive(v) ? referencePrice(v) : null;
  const was = ref && final < ref ? ref : null;
  return { ...v, final, was, percent: was ? Math.floor(((was - final) / was) * 100) : 0 };
}

const variantsOf = (productId) => all('SELECT * FROM variants WHERE product_id=? AND active=1 ORDER BY position, id', productId).map(decorateVariant);

function decorate(p) {
  const variants = variantsOf(p.id);
  const inStock = variants.filter((v) => v.stock > 0);
  const main = [...(inStock.length ? inStock : variants)].sort((a, b) => a.final - b.final)[0];
  const image = get('SELECT path, alt FROM product_images WHERE product_id=? ORDER BY position, id LIMIT 1', p.id)
    || { path: '/static/img/no-image.svg', alt: p.name };
  const rating = get("SELECT AVG(rating) avg, COUNT(*) n FROM reviews WHERE product_id=? AND status='approved'", p.id);
  return { ...p, variants, main, image, available: inStock.length > 0, onSale: variants.some((v) => v.was && v.stock > 0), rating };
}

/* المنتج يظهر في المتجر فقط إذا كان فعالاً وله وزن فعال بسعر أكبر من صفر */
const VISIBLE = 'p.active=1 AND EXISTS (SELECT 1 FROM variants x WHERE x.product_id=p.id AND x.active=1 AND x.price>0)';
const EFFECTIVE = 'CASE WHEN v.sale_price IS NOT NULL AND (v.sale_ends IS NULL OR v.sale_ends >= :today) THEN v.sale_price ELSE v.price END';
const SOLD = "(SELECT COALESCE(SUM(i.qty),0) FROM order_items i JOIN orders o ON o.id=i.order_id WHERE i.product_id=p.id AND o.status!='cancelled')";
const SORTS = {
  featured: 'available DESC, p.featured DESC, p.id',
  newest: 'available DESC, p.created_at DESC, p.id DESC',
  'price-asc': 'available DESC, price ASC, p.id',
  'price-desc': 'available DESC, price DESC, p.id',
  bestselling: `available DESC, ${SOLD} DESC, p.id`,
};

function search({ q = '', category = '', min = null, max = null, sort = 'featured', available = false, offers = false, page = 1, perPage = 12 }) {
  const params = {};
  const where = [VISIBLE];
  if (category) { where.push('c.slug = :category'); params.category = category; }
  normalizeArabic(q).split(' ').filter(Boolean).slice(0, 6).forEach((word, i) => {
    where.push(`p.search_text LIKE :q${i} ESCAPE '\\'`);
    params[`q${i}`] = `%${word.replace(/[\\%_]/g, '\\$&')}%`;
  });
  const priceExpr = `(SELECT MIN(${EFFECTIVE}) FROM variants v WHERE v.product_id=p.id AND v.active=1 AND (v.stock>0 OR NOT EXISTS (SELECT 1 FROM variants s WHERE s.product_id=p.id AND s.active=1 AND s.stock>0)))`;
  const rows = all(`SELECT p.*, c.name category_name, c.slug category_slug, ${priceExpr} price,
      EXISTS (SELECT 1 FROM variants s WHERE s.product_id=p.id AND s.active=1 AND s.stock>0) available
    FROM products p JOIN categories c ON c.id=p.category_id WHERE ${where.join(' AND ')}
    ORDER BY ${SORTS[sort] || SORTS.featured}`, ...(Object.keys({ ...params, today: cairoDate() }).length ? [{ ...params, today: cairoDate() }] : []));
  let filtered = rows.filter((r) => (min == null || r.price >= min) && (max == null || r.price <= max) && (!available || r.available));
  let items = null;
  if (offers) { items = filtered.map(decorate).filter((p) => p.onSale); filtered = items; }
  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / perPage));
  const current = Math.min(Math.max(1, page), pages);
  const slice = filtered.slice((current - 1) * perPage, current * perPage);
  return { total, pages, page: current, items: items ? slice : slice.map(decorate) };
}

const bySlug = (slug) => {
  const p = get(`SELECT p.*, c.name category_name, c.slug category_slug FROM products p JOIN categories c ON c.id=p.category_id WHERE p.slug=? AND ${VISIBLE}`, slug);
  return p ? { ...decorate(p), images: all('SELECT path, alt FROM product_images WHERE product_id=? ORDER BY position, id', p.id) } : null;
};

function bestSellers(limit = 4) {
  return all(`SELECT p.*, ${SOLD} sold FROM products p WHERE ${VISIBLE} AND ${SOLD} > 0 ORDER BY sold DESC LIMIT ?`, limit).map(decorate);
}

const categories = () => all(`SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id=c.id AND ${VISIBLE}) count FROM categories c ORDER BY position, id`);

module.exports = { search, bySlug, bestSellers, categories, decorateVariant, saleActive, referencePrice, VISIBLE, SORTS };
