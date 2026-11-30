import 'dotenv/config';
import pool from '../src/db/pool.js';
import { openFirstBranch } from '../src/services/adminBranches.js';

if (!process.env.DB_NAME?.endsWith('_test')) {
  throw new Error('Tests must run against a *_test database. Use "npm test".');
}

export { pool };

// Her testten önce tüm tabloları boşaltır; testler birbirinin verisinden etkilenmez.
// RESTART IDENTITY: id'ler yeniden 1'den başlar. CASCADE: bağlı tablolar da boşalır.
export async function resetDb() {
  await pool.query(`
    TRUNCATE studios, studio_settings, branches, users, groups, group_days, group_members,
             sessions, credits, freezes, user_sessions, memberships, payments, packages, attendance,
             instructor_branches, instructor_permissions, class_types
    RESTART IDENTITY CASCADE
  `);
}

// Her test stüdyosunun kendi adresi (slug) olur: verilmezse "test-<sıra>". resetDb kimlikleri sıfırladığı için
// her testin ilk stüdyosu "test-1" olur; HTTP testleri varsayılan olarak test-1.localhost adresine gider.
export async function createStudio(settings = {}) {
  const { rows: [{ count }] } = await pool.query('SELECT count(*)::int AS count FROM studios');
  const slug = settings.slug ?? `test-${count + 1}`;
  const { rows: [studio] } = await pool.query(
    `INSERT INTO studios (name, slug) VALUES ('Test', $1) RETURNING id`,
    [slug],
  );
  await pool.query(
    `
    INSERT INTO studio_settings (studio_id, credit_validity_days, cancellation_deadline_hours,
                                 booking_window_days, refund_credit_on_makeup_cancel, max_makeups_per_month,
                                 allow_undo_cancel, allow_makeup_before_missed, makeup_booking_cutoff_minutes,
                                 membership_model, late_cancel_burns_session)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
    `,
    [
      studio.id,
      settings.creditValidityDays ?? 7,
      settings.cancellationDeadlineHours ?? 2,
      settings.bookingWindowDays ?? 14,
      settings.refundCreditOnMakeupCancel ?? true,
      settings.maxMakeupsPerMonth ?? null,
      settings.allowUndoCancel ?? true,
      settings.allowMakeupBeforeMissed ?? true,
      settings.makeupBookingCutoffMinutes ?? 0,
      settings.membershipModel ?? 'group',
      settings.lateCancelBurnsSession ?? true,
    ],
  );
  // Uygulamadaki gibi her stüdyo bir şubeyle ("Merkez") açılır.
  await openFirstBranch(studio.id, pool);
  return studio.id;
}

// Stüdyonun ilk açılan şubesi (createStudio'nun açtığı "Merkez").
export async function defaultBranchId(studioId) {
  const { rows: [branch] } = await pool.query(
    'SELECT id FROM branches WHERE studio_id = $1 ORDER BY id LIMIT 1',
    [studioId],
  );
  return branch.id;
}

// Stüdyoya ek bir şube açar (çok şubeli senaryolar için).
export async function createBranch(studioId, { name = 'B Şubesi', address = null, isActive = true } = {}) {
  const { rows: [branch] } = await pool.query(
    'INSERT INTO branches (studio_id, name, address, is_active) VALUES ($1, $2, $3, $4) RETURNING id',
    [studioId, name, address, isActive],
  );
  return branch.id;
}

// Stüdyoya bir ders türü açar.
export async function createClassType(studioId, { name = 'Reformer', color = 'sage', isActive = true } = {}) {
  const { rows: [type] } = await pool.query(
    'INSERT INTO class_types (studio_id, name, color, is_active) VALUES ($1, $2, $3, $4) RETURNING id',
    [studioId, name, color, isActive],
  );
  return type.id;
}

// branchId verilmezse grup stüdyonun ilk şubesine bağlanır.
export async function createGroup(studioId, { capacity = 3, branchId } = {}) {
  const { rows: [group] } = await pool.query(
    `
    INSERT INTO groups (studio_id, branch_id, name, start_time, duration_minutes, capacity)
    VALUES ($1, $2, 'G', '09:00', 60, $3) RETURNING id
    `,
    [studioId, branchId ?? (await defaultBranchId(studioId)), capacity],
  );
  return group.id;
}

// Şu andan `hoursFromNow` saat sonra başlayan bir ders. Testler gerçek saate göre çalışır,
// bu yüzden sabit tarih yerine "şimdiye göre" ders oluşturuyoruz.
export async function createSession(groupId, hoursFromNow, { capacity } = {}) {
  const { rows: [session] } = await pool.query(
    `
    INSERT INTO sessions (group_id, date, starts_at, capacity)
    -- $2 * interval '1 hour': make_interval tam sayı ister; bu yazım 0.5 (30 dk) gibi değerlere de izin verir.
    SELECT g.id,
           ((now() + $2::float8 * interval '1 hour') AT TIME ZONE st.timezone)::date,
           now() + $2::float8 * interval '1 hour',
           COALESCE($3, g.capacity)
    FROM groups g JOIN studios st ON st.id = g.studio_id
    WHERE g.id = $1
    RETURNING id
    `,
    [groupId, hoursFromNow, capacity ?? null],
  );
  return session.id;
}

// Stüdyonun saatine göre BUGÜN, verilen saatte ("09:00") bir ders. Gece yarısına yakın çalışan
// testlerde "şimdiden N saat sonra" ertesi güne kayabileceği için "bugün" testleri bunu kullanır.
export async function createSessionToday(groupId, time) {
  const { rows: [session] } = await pool.query(
    `
    INSERT INTO sessions (group_id, date, starts_at, capacity)
    SELECT g.id,
           (now() AT TIME ZONE st.timezone)::date,
           ((now() AT TIME ZONE st.timezone)::date + $2::time) AT TIME ZONE st.timezone,
           g.capacity
    FROM groups g JOIN studios st ON st.id = g.studio_id
    WHERE g.id = $1
    RETURNING id
    `,
    [groupId, time],
  );
  return session.id;
}

// Doğrudan veritabanına iptal / telafi yazar (süre kontrollerine takılmadan senaryo kurmak için).
export async function insertCancellation(userId, sessionId) {
  await pool.query(
    `INSERT INTO credits (user_id, source_session_id, expires_at) VALUES ($1, $2, now() + interval '30 days')`,
    [userId, sessionId],
  );
}

export async function insertMakeup(userId, sessionId) {
  await pool.query(
    `INSERT INTO credits (user_id, used_session_id, used_at, expires_at)
     VALUES ($1, $2, now(), now() + interval '30 days')`,
    [userId, sessionId],
  );
}

export async function createAdmin(studioId) {
  phoneCounter += 1;
  const { rows: [user] } = await pool.query(
    `
    INSERT INTO users (studio_id, role, full_name, phone, password_hash, must_change_password)
    VALUES ($1, 'admin', 'Yönetici', $2, 'x', false) RETURNING id
    `,
    [studioId, `+90531${String(phoneCounter).padStart(7, '0')}`],
  );
  return user.id;
}

let phoneCounter = 0;

// Gruba üye olan aktif bir müşteri oluşturur (groupId verilmezse grupsuz).
export async function createCustomer(studioId, groupId = null) {
  phoneCounter += 1;
  const { rows: [user] } = await pool.query(
    `
    INSERT INTO users (studio_id, role, full_name, phone, password_hash, must_change_password)
    VALUES ($1, 'customer', 'Müşteri', $2, 'x', false) RETURNING id
    `,
    [studioId, `+90530${String(phoneCounter).padStart(7, '0')}`],
  );
  if (groupId) {
    await pool.query(
      `INSERT INTO group_members (group_id, user_id, joined_on) VALUES ($1, $2, current_date - 30)`,
      [groupId, user.id],
    );
  }
  return user.id;
}

// Eğitmen: kullanıcı + şubeler + yetki satırı. permissions'ta verilmeyen sütunlar veritabanı varsayılanında kalır.
// Örnek: createInstructor(studio, { branchIds: [b], permissions: { view_customers: true } })
export async function createInstructor(studioId, { branchIds = [], permissions = {}, fullName = 'Eğitmen' } = {}) {
  phoneCounter += 1;
  const { rows: [user] } = await pool.query(
    `
    INSERT INTO users (studio_id, role, full_name, phone, password_hash, must_change_password)
    VALUES ($1, 'instructor', $2, $3, 'x', false) RETURNING id
    `,
    [studioId, fullName, `+90532${String(phoneCounter).padStart(7, '0')}`],
  );
  for (const branchId of branchIds) {
    await pool.query(
      'INSERT INTO instructor_branches (user_id, branch_id, studio_id) VALUES ($1, $2, $3)',
      [user.id, branchId, studioId],
    );
  }
  const columns = Object.keys(permissions);
  await pool.query(
    `INSERT INTO instructor_permissions (user_id${columns.map((c) => `, ${c}`).join('')})
     VALUES ($1${columns.map((_, i) => `, $${i + 2}`).join('')})`,
    [user.id, ...columns.map((c) => permissions[c])],
  );
  return user.id;
}

export async function setGroupInstructor(groupId, userId) {
  await pool.query('UPDATE groups SET instructor_id = $2 WHERE id = $1', [groupId, userId]);
}

// Elle verilmiş (kaynağı olmayan) bir telafi hakkı.
export async function grantCredit(userId, daysValid = 30) {
  await pool.query(
    `INSERT INTO credits (user_id, expires_at) VALUES ($1, now() + make_interval(days => $2))`,
    [userId, daysValid],
  );
}

export async function occupancy(sessionId) {
  const { rows: [row] } = await pool.query(
    'SELECT regular_count, makeup_count, booked_count, free_spots FROM session_occupancy WHERE session_id = $1',
    [sessionId],
  );
  return row;
}
