import pool from '../db/pool.js';
import { classTypeDto } from './adminClassTypes.js';
import { SESSION_WINDOW_DAYS } from './sessionGenerator.js';

// Müşterinin ekranında gösterilecek ders listeleri. Her ders için doluluk ve
// "bu derste benim durumum ne?" bilgisi birlikte dönüyor; ekran ayrıca hesap yapmak zorunda kalmıyor.
//
// my_status:
//   'attending' - düzenli grubum, geliyorum
//   'cancelled' - düzenli grubum, iptal ettim
//   'frozen'    - düzenli grubum ama o tarihte üyeliğim dondurulmuş
//   'makeup'    - telafiyle geliyorum
//   null        - bu dersle bir ilgim yok
//
// Son tarihler (cancel_deadline_at, makeup_deadline_at) mutlak zaman olarak dönüyor; ekran
// "iptal et" butonunu göstermek için bunu şimdiki zamanla karşılaştırıyor. Asıl kontrol yine sunucuda.
const SESSIONS_WITH_MY_STATUS = `
  SELECT s.id,
         s.date,
         s.starts_at,
         s.status AS session_status,
         s.cancel_reason,
         g.name AS group_name,
         g.kind,
         g.duration_minutes,
         b.name AS branch_name,
         ct.id AS class_type_id, ct.name AS class_type_name, ct.color AS class_type_color,
         o.capacity,
         o.booked_count,
         GREATEST(o.free_spots, 0) AS free_spots,
         s.starts_at - make_interval(hours => ss.cancellation_deadline_hours) AS cancel_deadline_at,
         s.starts_at - make_interval(mins => ss.makeup_booking_cutoff_minutes) AS makeup_deadline_at,
         -- İptal geri alınabilir mi? Stüdyo izin veriyorsa ve bu iptalden doğan hak henüz kullanılmadıysa
         -- (ör. "yerine şuna gel" ile hak hemen harcandıysa geri alınamaz). Ekran "Geri al"ı buna göre gösterir.
         -- Stüdyonun iptal ettiği derste "Geri al" olmaz: hakkı stüdyo verdi, ders yapılmayacak.
         -- Paket modelinde iptal satırı yanmış açılır ve telafiye kullanılmaz: ders başlayana kadar geri alınabilir.
         (s.status = 'scheduled' AND CASE WHEN ss.membership_model = 'package' THEN me.is_cancelled
                                          ELSE ss.allow_undo_cancel AND me.has_unused_credit END) AS can_undo_cancel,
         CASE
           WHEN me.is_makeup                    THEN 'makeup'
           WHEN me.is_member AND me.is_frozen    THEN 'frozen'
           WHEN me.is_member AND me.is_cancelled THEN 'cancelled'
           WHEN me.is_member                     THEN 'attending'
         END AS my_status
  FROM sessions s
  JOIN groups g             ON g.id = s.group_id
  JOIN branches b           ON b.id = g.branch_id
  LEFT JOIN class_types ct ON ct.id = g.class_type_id
  JOIN studios st           ON st.id = g.studio_id
  JOIN studio_settings ss   ON ss.studio_id = st.id
  JOIN session_occupancy o  ON o.session_id = s.id
  CROSS JOIN LATERAL (
    SELECT
      -- Üyenin bu dersin tarihindeki şubesi: o gün üyesi olduğu grubun şubesi (grubu yoksa NULL).
      -- Grup değiştiren üyede geçişten önceki günler eski, sonraki günler yeni şube sayılır.
      (SELECT mg.branch_id FROM group_members mgm JOIN groups mg ON mg.id = mgm.group_id
       WHERE mgm.user_id = $1
         AND mgm.joined_on <= s.date AND (mgm.left_on IS NULL OR s.date < mgm.left_on)
       LIMIT 1) AS my_branch_id,
      EXISTS (SELECT 1 FROM group_members gm
              WHERE gm.user_id = $1 AND gm.group_id = s.group_id
                AND gm.joined_on <= s.date AND (gm.left_on IS NULL OR s.date < gm.left_on)) AS is_member,
      EXISTS (SELECT 1 FROM freezes f
              WHERE f.user_id = $1 AND daterange(f.starts_on, f.ends_on, '[]') @> s.date) AS is_frozen,
      EXISTS (SELECT 1 FROM credits c WHERE c.user_id = $1 AND c.source_session_id = s.id) AS is_cancelled,
      EXISTS (SELECT 1 FROM credits c WHERE c.user_id = $1 AND c.used_session_id = s.id)   AS is_makeup,
      EXISTS (SELECT 1 FROM credits c WHERE c.user_id = $1 AND c.source_session_id = s.id
                AND c.used_session_id IS NULL AND c.forfeited_at IS NULL)                  AS has_unused_credit
  ) AS me
  WHERE g.studio_id = $2
    AND s.starts_at > now()
`;

function toSessionDto(row) {
  return {
    id: row.id,
    date: row.date,
    startsAt: row.starts_at,
    status: row.session_status,
    cancelReason: row.cancel_reason,
    groupName: row.group_name,
    // 'extra' = ek ders (haftalık programın dışında tek seferlik); ekran "Ek ders" etiketi gösterir.
    kind: row.kind,
    branchName: row.branch_name,
    classType: classTypeDto(row),
    durationMinutes: row.duration_minutes,
    capacity: row.capacity,
    bookedCount: row.booked_count,
    freeSpots: row.free_spots,
    cancelDeadlineAt: row.cancel_deadline_at,
    makeupDeadlineAt: row.makeup_deadline_at,
    myStatus: row.my_status,
    canUndoCancel: row.can_undo_cancel,
  };
}

// Müşterinin önümüzdeki dersleri: düzenli grubunun dersleri (iptal ettikleri dahil) ve telafileri.
// Stüdyonun iptal ettiği dersler de görünür (status = 'cancelled') ki müşteri haberdar olsun.
export async function listMySessions(user, { db = pool } = {}) {
  const { rows } = await db.query(
    `
    SELECT * FROM (${SESSIONS_WITH_MY_STATUS}
      -- ::int şart: "tarih + ?" ifadesinde Postgres parametrenin tipini tahmin edemiyor (gün mü, aralık mı?).
      AND s.date <= (now() AT TIME ZONE st.timezone)::date + $3::int
    ) AS sessions
    WHERE my_status IS NOT NULL
    ORDER BY starts_at
    `,
    [user.id, user.studio_id, SESSION_WINDOW_DAYS],
  );
  return rows.map(toSessionDto);
}

// Telafi seçilebilecek dersler: stüdyonun rezervasyon penceresindeki tüm planlı dersler.
// Dolu olanlar da listede (freeSpots = 0); ekran onları "dolu" diye gösterebilir.
// Şubeler: "diğer şubelerde telafi" kapalıysa yalnızca üyenin o günkü şubesinin dersleri (grubu olmayan üye
// hepsini görür; kendi şubesi yok). Açıkken hepsi; aynı gün içinde üyenin kendi şubesinin dersleri önce gelir.
// Liste yalnızca kolaylık: asıl kural rezervasyonda sunucuda uygulanır (booking.js, OTHER_BRANCH).
export async function listBookableSessions(user, { db = pool } = {}) {
  const { rows } = await db.query(
    `
    ${SESSIONS_WITH_MY_STATUS}
      AND s.status = 'scheduled'
      AND s.date <= (now() AT TIME ZONE st.timezone)::date + ss.booking_window_days
      AND (ss.makeup_other_branches OR me.my_branch_id IS NULL OR g.branch_id = me.my_branch_id)
    ORDER BY s.date, COALESCE(g.branch_id = me.my_branch_id, false) DESC, s.starts_at
    `,
    [user.id, user.studio_id],
  );
  return rows.map(toSessionDto);
}

// Ek dersler (paket modelinin "Ek dersler" bölümü için; grup modelinde ek dersler zaten telafi listesinde):
// rezervasyon penceresindeki planlı ek dersler, şube kuralı telafi listesiyle aynı. Kayıt olduysa myStatus 'makeup'.
export async function listExtraSessions(user, { db = pool } = {}) {
  const { rows } = await db.query(
    `
    ${SESSIONS_WITH_MY_STATUS}
      AND g.kind = 'extra'
      AND s.status = 'scheduled'
      AND s.date <= (now() AT TIME ZONE st.timezone)::date + ss.booking_window_days
      AND (ss.makeup_other_branches OR me.my_branch_id IS NULL OR g.branch_id = me.my_branch_id)
    ORDER BY s.starts_at
    `,
    [user.id, user.studio_id],
  );
  return rows.map(toSessionDto);
}

// Kullanılabilir telafi hakları: kullanılmamış, yanmamış, süresi dolmamış.
export async function listMyCredits(user, { db = pool } = {}) {
  const { rows } = await db.query(
    `
    SELECT c.id, c.expires_at, s.date AS source_date
    FROM credits c
    LEFT JOIN sessions s ON s.id = c.source_session_id
    WHERE c.user_id = $1
      AND c.used_session_id IS NULL
      AND c.forfeited_at IS NULL
      AND c.expires_at > now()
    ORDER BY c.expires_at
    `,
    [user.id],
  );
  // sourceDate null ise hak yöneticiden elle verilmiş demektir.
  return rows.map((row) => ({ id: row.id, expiresAt: row.expires_at, sourceDate: row.source_date }));
}
