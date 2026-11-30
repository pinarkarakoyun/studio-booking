import pool from '../db/pool.js';
import { AppError } from '../errors.js';

// Ders türleri. Yönetici türleri tanımlar (ad + hazır renk); gruplar isteğe bağlı bir türe bağlanır.
// Tür yalnızca etikettir: kuralları etkilemez. Tasarım: docs/superpowers/specs/2026-11-30-class-types-design.md

// 8 hazır renk anahtarı. Migration 020'deki CHECK ve client/src/classTypes.js ile aynı liste, aynı sıra.
export const CLASS_TYPE_COLORS = ['sage', 'rose', 'sky', 'sand', 'plum', 'teal', 'coral', 'slate'];


const NOT_FOUND = () => new AppError('CLASS_TYPE_NOT_FOUND', 'Ders türü bulunamadı.', 404);

// Ders ve grup cevaplarındaki tür: sorgu "ct" takma adlı LEFT JOIN ile şu üç sütunu seçer:
//   ct.id AS class_type_id, ct.name AS class_type_name, ct.color AS class_type_color
// Türsüz grupta üçü de NULL olur ve alan null döner. Kapalı tür de döner: bağlı gruplarda görünmeye devam eder.
export function classTypeDto(row) {
  if (row.class_type_id == null) return null;
  return { id: row.class_type_id, name: row.class_type_name, color: row.class_type_color };
}

function toDto(row) {
  return { id: row.id, name: row.name, color: row.color, isActive: row.is_active, groupCount: row.group_count };
}

// Tür listesi ve tek tür için aynı sorgu. groupCount: türe bağlı açık düzenli grup sayısı. Ek dersler sayılmaz:
// tek seferlik oldukları için hiç kapanmazlar, sayıya girselerdi sayı her ek dersle büyürdü. Gruplar listesiyle aynı sayı.
const TYPE_SELECT = `
  SELECT ct.id, ct.name, ct.color, ct.is_active,
         (SELECT count(*)::int FROM groups g WHERE g.class_type_id = ct.id AND g.is_active AND g.kind = 'regular') AS group_count
  FROM class_types ct
  WHERE ct.studio_id = $1
`;

// --- Grup ve ek ders formu ----------------------------------------------------------------------

// Formdan gelen tür id'sini denetler ve grubun yeni türünü döndürür (number | null). Sırayla:
//   1. classTypeId undefined (istekte hiç yok)  -> currentId (oluşturmada null; düzenlemede tür değişmez)
//   2. null (türsüz seçildi)                    -> null
//   3. pozitif güvenli tamsayı değil             -> CLASS_TYPE_NOT_FOUND
//   4. classTypeId === currentId                -> currentId (tür kapalı olsa bile: formu açıp başka bir alanı
//                                                  değiştiren yönetici hata almasın)
//   5. bu stüdyoda yoksa CLASS_TYPE_NOT_FOUND (NOT_FOUND()), kapalıysa CLASS_TYPE_CLOSED (400), değilse id
// Örnek kalıp: adminGroups.js'teki resolveBranch ve adminBranches.js'teki findOpenBranch.
export async function resolveClassType(studioId, classTypeId, db, { currentId = null } = {}) {
  if (classTypeId === undefined) return currentId;
  if (classTypeId === null) return null;
  if (!Number.isSafeInteger(classTypeId) || classTypeId <= 0) throw NOT_FOUND();
  if (classTypeId === currentId) return currentId;

  const { rows: [type] } = await db.query(
    'SELECT id, is_active FROM class_types WHERE id = $1 AND studio_id = $2',
    [classTypeId, studioId],
  );
  if (!type) throw NOT_FOUND();
  if (!type.is_active) throw new AppError('CLASS_TYPE_CLOSED', 'Bu ders türü kapalı; açık bir tür seç.', 400);
  return type.id;
}

// --- Liste ---------------------------------------------------------------------------------------

// Bütün türler, kapalılar dahil, oluşturulma sırasıyla. Eğitmen de okur (grup ve ek ders formu).
export async function listClassTypes(actor, { db = pool } = {}) {
  const { rows } = await db.query(`${TYPE_SELECT} ORDER BY ct.id`, [actor.studio_id]);
  return rows.map(toDto);
}

// --- Ekle / düzenle ------------------------------------------------------------------------------

// Ad sadeleştirilir: baştaki ve sondaki boşluk silinir, iç boşluklar teke iner ("Mat " ile "Mat" aynı ad).
function validate({ name, color }) {
  const cleanName = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
  // Uzunluk karakter (kod noktası) olarak sayılır, veritabanındaki char_length gibi. .length UTF-16 birimi sayar:
  // "🧘" orada 2 olur, sunucu kabul eder ama CHECK reddeder ve kullanıcı anlaşılır hata yerine 500 alırdı.
  const length = [...cleanName].length;
  if (length < 2 || length > 40) {
    throw new AppError('INVALID_CLASS_TYPE_NAME', 'Tür adı 2 ile 40 karakter arasında olmalı.', 400);
  }
  if (!CLASS_TYPE_COLORS.includes(color)) {
    throw new AppError('INVALID_CLASS_TYPE_COLOR', 'Listeden bir renk seç.', 400);
  }
  return { name: cleanName, color };
}

// Aynı ad çakışması veritabanındaki benzersiz index'ten (23505) gelir; anlaşılır bir hataya çevrilir.
async function nameSafe(work) {
  try {
    return await work();
  } catch (err) {
    if (err.code === '23505') throw new AppError('CLASS_TYPE_NAME_TAKEN', 'Bu adda bir ders türü zaten var.', 409);
    throw err;
  }
}

export async function createClassType(admin, input, { db = pool } = {}) {
  const type = validate(input);
  return nameSafe(async () => {
    const { rows: [row] } = await db.query(
      'INSERT INTO class_types (studio_id, name, color) VALUES ($1, $2, $3) RETURNING id',
      [admin.studio_id, type.name, type.color],
    );
    return { classTypeId: row.id };
  });
}

export async function updateClassType(admin, classTypeId, input, { db = pool } = {}) {
  const type = validate(input);
  return nameSafe(async () => {
    const { rowCount } = await db.query(
      'UPDATE class_types SET name = $3, color = $4 WHERE id = $1 AND studio_id = $2',
      [classTypeId, admin.studio_id, type.name, type.color],
    );
    if (rowCount === 0) throw NOT_FOUND();
    const { rows: [row] } = await db.query(`${TYPE_SELECT} AND ct.id = $2`, [admin.studio_id, classTypeId]);
    return toDto(row);
  });
}

// --- Kapat / aç ----------------------------------------------------------------------------------

// Şubeden farklı olarak ön şart yok: tür bir etiket, açık grubu olan tür de kapatılabilir.
async function setActive(admin, classTypeId, isActive, db) {
  const { rowCount } = await db.query(
    'UPDATE class_types SET is_active = $3 WHERE id = $1 AND studio_id = $2',
    [classTypeId, admin.studio_id, isActive],
  );
  if (rowCount === 0) throw NOT_FOUND();
}

export const closeClassType = (admin, id, { db = pool } = {}) => setActive(admin, id, false, db);
export const reopenClassType = (admin, id, { db = pool } = {}) => setActive(admin, id, true, db);
