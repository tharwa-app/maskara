'use strict';
const { get, run, all, tx, setting } = require('./db');
const { quote } = require('./cart');
const { clean, normalizePhone, isEmail, token } = require('./util');

const STATUSES = { new: 'جديد', confirmed: 'مؤكد', shipped: 'تم الشحن', delivered: 'تم التسليم', cancelled: 'ملغي' };
const NEXT = { new: ['confirmed', 'cancelled'], confirmed: ['shipped', 'cancelled'], shipped: ['delivered', 'cancelled'], delivered: [], cancelled: [] };

/** طرق الدفع المتاحة: التحويل والمحفظة لا يظهران إلا بعد إدخال بياناتهما من لوحة التحكم */
function paymentMethods() {
  const list = [{ id: 'cod', name: 'الدفع عند الاستلام', note: 'تدفع نقداً لمندوب التوصيل.' }];
  if (setting('instapay_address')) list.push({ id: 'instapay', name: 'تحويل عبر إنستاباي', note: `حوّل المبلغ إلى ${setting('instapay_address')} واذكر رقم الطلب.` });
  if (setting('wallet_number')) list.push({ id: 'wallet', name: 'محفظة إلكترونية', note: `حوّل المبلغ إلى المحفظة ${setting('wallet_number')} واذكر رقم الطلب.` });
  return list;
}

function validateCheckout(body) {
  const data = {
    name: clean(body.name, 80), phone: clean(body.phone, 30), email: clean(body.email, 120).toLowerCase(),
    city: clean(body.city, 60), address: clean(body.address, 250), notes: clean(body.notes, 300),
    payment: clean(body.payment, 20), zone: Number(body.zone) || 0,
  };
  const errors = {};
  if (data.name.length < 3) errors.name = 'اكتب اسمك الكامل (3 أحرف على الأقل).';
  const phone = normalizePhone(data.phone);
  if (!phone) errors.phone = 'أدخل رقم موبايل مصرياً صحيحاً من 11 رقماً يبدأ بـ 010 أو 011 أو 012 أو 015.';
  if (data.email && !isEmail(data.email)) errors.email = 'البريد الإلكتروني غير صحيح.';
  if (!get('SELECT 1 x FROM shipping_zones WHERE id=? AND active=1', data.zone)) errors.zone = 'اختر المحافظة.';
  if (data.city.length < 2) errors.city = 'اكتب المدينة أو الحي.';
  if (data.address.length < 10) errors.address = 'اكتب العنوان بالتفصيل: الشارع ورقم العقار (10 أحرف على الأقل).';
  if (!paymentMethods().some((m) => m.id === data.payment)) errors.payment = 'اختر طريقة الدفع.';
  if (body.agree !== 'yes') errors.agree = 'يلزم الموافقة على سياسات الشحن والاسترجاع.';
  return { data: { ...data, phone: phone || data.phone }, errors };
}

class OrderError extends Error {}

function placeOrder(cart, data, checkoutKey, expectedTotal) {
  return tx(() => {
    const existing = get('SELECT * FROM orders WHERE checkout_key=?', checkoutKey);
    if (existing) return existing; // ضغط مزدوج على زر التأكيد
    const q = quote({ ...cart, z: data.zone });
    if (!q.lines.length) throw new OrderError('سلتك فارغة.');
    if (q.notices.length) throw new OrderError(q.notices.join(' '));
    if (q.couponProblem) throw new OrderError(`${q.couponProblem} احذف الكود أو غيّره من السلة.`);
    if (expectedTotal !== q.total) throw new OrderError('تغيّر الإجمالي (الأسعار أو الشحن). راجع الملخص ثم أكّد من جديد.');

    for (const l of q.lines) {
      const r = run('UPDATE variants SET stock=stock-? WHERE id=? AND stock>=?', l.qty, l.variantId, l.qty);
      if (r.changes !== 1) throw new OrderError(`الكمية المطلوبة من «${l.name}» لم تعد متاحة.`);
    }
    if (q.coupon) run('UPDATE coupons SET used=used+1 WHERE id=?', q.coupon.id);
    const now = new Date().toISOString();
    // لا نكتب فوق اسم عميل مسجل ببيانات يرسلها زائر يعرف رقمه
    run('INSERT INTO customers(phone,name,email,created_at) VALUES(?,?,?,?) ON CONFLICT(phone) DO NOTHING', data.phone, data.name, data.email, now);
    const customer = get('SELECT id FROM customers WHERE phone=?', data.phone);
    const nextId = get('SELECT COALESCE(MAX(id),0)+1 n FROM orders').n;
    const number = `SH-${String(1000 + nextId)}`;
    const t = token(18);
    const info = run(`INSERT INTO orders(number,token,checkout_key,customer_id,name,phone,email,governorate,city,address,notes,payment_method,subtotal,discount,coupon_code,shipping,total,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      number, t, checkoutKey, customer.id, data.name, data.phone, data.email, q.zone.name, data.city, data.address, data.notes,
      data.payment, q.subtotal, q.discount, q.coupon?.code ?? null, q.shipping, q.total, now);
    for (const l of q.lines) {
      run('INSERT INTO order_items(order_id,product_id,variant_id,name,label,unit_price,qty) VALUES(?,?,?,?,?,?,?)',
        info.lastInsertRowid, l.productId, l.variantId, l.name, l.label, l.unit, l.qty);
    }
    return get('SELECT * FROM orders WHERE id=?', info.lastInsertRowid);
  });
}

function setStatus(orderId, status) {
  return tx(() => {
    const o = get('SELECT * FROM orders WHERE id=?', orderId);
    if (!o || !NEXT[o.status]?.includes(status)) throw new OrderError('لا يمكن نقل الطلب إلى هذه الحالة.');
    if (status === 'cancelled') {
      for (const i of all('SELECT variant_id, qty FROM order_items WHERE order_id=?', orderId)) {
        if (i.variant_id) run('UPDATE variants SET stock=stock+? WHERE id=?', i.qty, i.variant_id);
      }
      if (o.coupon_code) run('UPDATE coupons SET used=MAX(used-1,0) WHERE code=?', o.coupon_code);
    }
    run('UPDATE orders SET status=? WHERE id=?', status, orderId);
  });
}

module.exports = { paymentMethods, validateCheckout, placeOrder, setStatus, OrderError, STATUSES, NEXT };
