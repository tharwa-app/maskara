'use strict';
const crypto = require('node:crypto');
const { get, run } = require('./db');
const { token } = require('./util');

const HOURS = 8;
const hashPassword = (password, salt = crypto.randomBytes(16)) =>
  `${salt.toString('hex')}:${crypto.scryptSync(password, salt, 64).toString('hex')}`;
function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(password, Buffer.from(salt, 'hex'), 64);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** ينشئ حساب المدير أول مرة. يعيد كلمة المرور فقط إن وُلدت تلقائياً */
function ensureAdmin() {
  if (get('SELECT 1 x FROM admins')) return null;
  const password = process.env.ADMIN_PASSWORD || token(12);
  if (password.length < 10) throw new Error('ADMIN_PASSWORD يجب ألا تقل عن 10 أحرف');
  run('INSERT INTO admins(username,password_hash) VALUES(?,?)', 'admin', hashPassword(password));
  return process.env.ADMIN_PASSWORD ? null : password;
}
function createSession(adminId) {
  run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
  const t = token(32);
  run('INSERT INTO sessions(token_hash,admin_id,csrf,expires_at) VALUES(?,?,?,?)', sha(t), adminId, token(24), Date.now() + HOURS * 36e5);
  return t;
}
const getSession = (t) => t ? get('SELECT s.*, a.username FROM sessions s JOIN admins a ON a.id=s.admin_id WHERE token_hash=? AND expires_at>?', sha(t), Date.now()) : null;
const endSession = (t) => t && run('DELETE FROM sessions WHERE token_hash=?', sha(t));

module.exports = { hashPassword, verifyPassword, ensureAdmin, createSession, getSession, endSession, HOURS };
