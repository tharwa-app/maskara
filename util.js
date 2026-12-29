'use strict';
const crypto = require('node:crypto');

class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const raw = (s) => new Raw(String(s));
const escape = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const render = (v) => {
  if (v === null || v === undefined || v === false) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(render).join('');
  return escape(v);
};
/** قالب HTML يهرّب كل القيم تلقائياً */
const html = (strings, ...values) => new Raw(strings.reduce((out, s, i) => out + s + (i < values.length ? render(values[i]) : ''), ''));

/** المبالغ مخزنة بالقروش (أعداد صحيحة) لتفادي أخطاء الكسور */
const money = (piasters) => `${(piasters / 100).toLocaleString('en-US', { minimumFractionDigits: piasters % 100 ? 2 : 0, maximumFractionDigits: 2 })} ج.م`;

/** يحول نص المستخدم (بأرقام عربية أو إنجليزية) إلى قروش، أو null */
const toLatinDigits = (s) => String(s ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/٫/g, '.');
const parseMoney = (s) => {
  const t = toLatinDigits(s).trim();
  return /^\d{1,7}(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : null;
};
const parseIntStrict = (s) => {
  const t = toLatinDigits(s).trim();
  return /^\d{1,9}$/.test(t) ? Number(t) : null;
};

const cairoDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d);
const formatDate = (iso) => new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', dateStyle: 'medium' }).format(new Date(iso));

const normalizeArabic = (s) => String(s ?? '').toLowerCase()
  .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
  .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/\s+/g, ' ').trim();

const slugify = (s) => String(s ?? '').trim().toLowerCase()
  .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
  .replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80);

/** رقم موبايل مصري: يعيده بصيغة 01XXXXXXXXX أو null */
const normalizePhone = (s) => {
  let t = toLatinDigits(s).replace(/[\s\-()]/g, '');
  t = t.replace(/^(\+20|0020)/, '0');
  return /^01[0125]\d{8}$/.test(t) ? t : null;
};
const isEmail = (s) => typeof s === 'string' && s.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
const clean = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, max);
const token = (bytes = 24) => crypto.randomBytes(bytes).toString('base64url');

module.exports = { html, raw, escape, money, toLatinDigits, parseMoney, parseIntStrict, cairoDate, formatDate, normalizeArabic, slugify, normalizePhone, isEmail, clean, token };
