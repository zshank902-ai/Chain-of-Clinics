/* eslint-disable @typescript-eslint/no-require-imports */
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const dbPath = path.join(__dirname, '..', 'dev.db');

if (!fs.existsSync(dbPath)) {
  console.error('ERROR: dev.db not found at', dbPath);
  process.exit(1);
}

console.log('✓ Database file exists:', dbPath);
console.log('  Size:', (fs.statSync(dbPath).size / 1024).toFixed(1), 'KB');

const migrationDir = path.join(__dirname, '..', 'prisma', 'migrations');
const dirs = fs.readdirSync(migrationDir).filter((d) => d !== 'migration_lock.toml');
console.log('\n✓ Migrations found:', dirs.join(', '));

let foundAntiDoubleBookingMigration = false;
for (const dir of dirs) {
  const sqlPath = path.join(migrationDir, dir, 'migration.sql');
  if (fs.existsSync(sqlPath)) {
    const sql = fs.readFileSync(sqlPath, 'utf8');
    const tables = (sql.match(/CREATE TABLE/g) || []).length;
    console.log(`  Tables in ${dir}: ${tables}`);

    if (sql.includes('idx_active_doctor_slot')) {
      foundAntiDoubleBookingMigration = true;
      console.log(`  ✓ ANTI-DOUBLE-BOOKING INDEX FOUND in ${dir}`);
    }
  }
}

if (!foundAntiDoubleBookingMigration) {
  console.error('  ✗ ANTI-DOUBLE-BOOKING INDEX NOT FOUND in any migration SQL');
  process.exit(1);
}

// Verify live SQLite schema directly inside dev.db
const db = new Database(dbPath, { readonly: true });
const liveTables = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE '_prisma%' AND name NOT LIKE 'sqlite_%' ORDER BY name")
  .all()
  .map((r) => r.name);

const expectedTables = [
  'Appointment',
  'Clinic',
  'Doctor',
  'DoctorSchedule',
  'ImportBatch',
  'Patient',
  'ReminderLog',
  'User',
];

console.log('\n✓ Live SQLite tables in dev.db:', liveTables.join(', '));
for (const expected of expectedTables) {
  if (!liveTables.includes(expected)) {
    console.error(`  ✗ Missing table in dev.db: ${expected}`);
    process.exit(1);
  }
}

const liveIndex = db
  .prepare("SELECT name, sql FROM sqlite_master WHERE type='index' AND name='idx_active_doctor_slot'")
  .get();

if (!liveIndex) {
  console.error('\n✗ Partial unique index idx_active_doctor_slot NOT present in live dev.db');
  process.exit(1);
}

console.log('\n✓ Live partial unique index verified in dev.db:');
console.log('  ' + liveIndex.sql);

db.close();

const clientPath = path.join(__dirname, '..', 'src', 'generated', 'prisma', 'client.ts');
if (!fs.existsSync(clientPath)) {
  console.error('\n✗ Prisma Client NOT found');
  process.exit(1);
}
console.log('\n✓ Prisma Client generated at: src/generated/prisma/client.ts');

console.log('\n═══════════════════════════════════════════');
console.log('  VERIFICATION GATE 1: ALL CHECKS PASSED');
console.log('═══════════════════════════════════════════');
