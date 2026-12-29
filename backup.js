'use strict';
const path = require('node:path');
const { db, DATA_DIR } = require('./db');
const file = path.join(DATA_DIR, `backup-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
console.log('تم حفظ النسخة الاحتياطية:', file, '(انسخ أيضاً مجلد uploads)');
