'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'shahd-'));
const { get, run, all } = require('../src/db');
require('../src/seed').seed();
const { quote } = require('../src/cart');
const orders = require('../src/orders');
const catalog = require('../src/catalog');
const util = require('../src/util');

const data = { name: 'اختبار', phone: '01012345678', email: '', zone: 1, city: 'القاهرة', address: 'شارع الاختبار رقم 1', notes: '', payment: 'cod' };
const cart = (i, extra = {}) => ({ i, c: '', z: 1, ...extra });

test('الأرقام والهاتف', () => {
  assert.equal(util.parseMoney('١٢٫٥'), 1250);
  assert.equal(util.parseMoney('-1'), null);
  assert.equal(util.normalizePhone('+20 101 234 5678'), '01012345678');
  assert.equal(util.normalizePhone('0123'), null);
});
test('لا أسعار صفرية ولا مخزون سالب في قاعدة البيانات', () => {
  assert.throws(() => run('UPDATE variants SET price=0 WHERE id=1'));
  assert.throws(() => run('UPDATE variants SET stock=-1 WHERE id=1'));
});
test('حساب الإجمالي والخصم والشحن المجاني', () => {
  run("INSERT INTO coupons(code,type,value,max_uses) VALUES('X10','percent',10,1)");
  const q = quote(cart([[1, 2]], { c: 'X10' }));
  assert.deepEqual([q.subtotal, q.discount, q.shipping, q.total], [36000, 3600, 5000, 37400]);
  assert.equal(quote(cart([[3, 2]])).shipping, 0); // 1240 ج.م
});
test('المنتج النافد لا يدخل السلة والكمية لا تتجاوز المخزون', () => {
  const soldOut = get('SELECT id FROM variants WHERE stock=0').id;
  assert.equal(quote(cart([[soldOut, 1]])).lines.length, 0);
  assert.equal(quote(cart([[3, 40]])).lines[0].qty, 7);
});
test('الطلب ذري: لا يتكرر، ويخصم المخزون، والإلغاء يعيده مرة واحدة', () => {
  const stock = () => get('SELECT stock FROM variants WHERE id=2').stock;
  const before = stock();
  const c = cart([[2, 3]], { c: 'X10' });
  const total = quote(c).total;
  assert.throws(() => orders.placeOrder(c, data, 'a', total - 1), orders.OrderError);
  assert.equal(stock(), before);
  const o = orders.placeOrder(c, data, 'b', total);
  assert.equal(orders.placeOrder(c, data, 'b', total).id, o.id);
  assert.equal(stock(), before - 3);
  assert.throws(() => orders.placeOrder(c, data, 'c', total), orders.OrderError); // الكود استُنفد
  orders.setStatus(o.id, 'cancelled');
  assert.throws(() => orders.setStatus(o.id, 'cancelled'), orders.OrderError);
  assert.equal(stock(), before);
  assert.equal(get("SELECT used FROM coupons WHERE code='X10'").used, 0);
});
test('رفع السعر ثم تخفيضه لا يظهر خصماً', () => {
  run('UPDATE variants SET price=30000, sale_price=18000 WHERE id=1');
  run('INSERT INTO price_history(variant_id,price,changed_at) VALUES(1,30000,?)', new Date().toISOString());
  const v = catalog.decorateVariant(get('SELECT * FROM variants WHERE id=1'));
  assert.equal(v.final, 18000);
  assert.equal(v.was, null);
});
test('العرض المنتهي يعود للسعر الأساسي', () => {
  run("UPDATE variants SET sale_ends='2000-01-01' WHERE sale_price IS NOT NULL");
  for (const v of all('SELECT * FROM variants').map(catalog.decorateVariant)) assert.equal(v.final, v.price);
  assert.equal(catalog.search({ offers: true }).total, 0);
});
