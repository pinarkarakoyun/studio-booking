import { useEffect, useId, useState } from 'react';
import { api } from '../api.js';
import Button from '../components/Button.jsx';
import ClassTypeBadge from '../components/ClassTypeBadge.jsx';
import Sheet from '../components/Sheet.jsx';
import TextField from '../components/TextField.jsx';
import { formatDay, formatTime } from '../format.js';
import { NO_HEALTH_DATA_HINT } from '../privacy.js';
import { showExtraTag } from '../extraSession.js';
import { extraSessionMessage, whatsappShareUrl } from '../whatsapp.js';
import styles from './Admin.module.css';
import { can, isInstructor } from './permissions.js';

// Gelmeyen birinin yanında yazan sebep. Stüdyonun iptal ettiği derste "iptal etti" demeyiz.
// Paket modelinde telafi yok: hak metinleri yerine yalnızca ne olduğu.
function reasonText(person, sessionCancelled, packageModel) {
  if (person.state === 'frozen') return 'dondurulmuş';
  if (packageModel) return sessionCancelled ? 'stüdyo iptal etti' : 'iptal etti';
  if (sessionCancelled) return person.creditState === 'used' ? 'telafi hakkını kullandı' : 'telafi hakkı verildi';
  if (person.creditState === 'unused') return 'iptal etti, telafi hakkı var';
  if (person.creditState === 'used') return 'iptal etti, telafisini seçti';
  return 'iptal etti';
}

// Katılımcının baş harfleri (en fazla iki): "Ayşe Nur Deneme" -> "AD".
function initials(fullName) {
  const words = fullName.trim().split(/\s+/);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return letters.map((word) => word.charAt(0).toLocaleUpperCase('tr')).join('');
}

// Gelecekler listesinde adın altındaki satır: düzenli üye mi, telafiyle mi geldi, yönetici mi ekledi.
function attendeeLine(person, packageModel) {
  if (person.state !== 'makeup') return 'Grup üyesi';
  if (person.creditState === 'added') return 'Yönetici ekledi';
  return packageModel ? 'Derse eklendi' : 'Telafi';
}

// Bir dersin katılımcı listesi; başlamamış bir ders buradan iptal edilebilir.
// showToast: başarı mesajı AdminApp'teki ortak toast'ta görünür; form hataları pencerenin içinde kalır.
export default function SessionRosterPage({ user, studio, sessionId, backLabel = 'Bugün', onBack, showToast }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  // Açık panel: 'cancel' | 'add' | { remove: kişi } | null
  const [panel, setPanel] = useState(null);
  const [absentError, setAbsentError] = useState(null);
  const [absentBusy, setAbsentBusy] = useState(null); // işaretlenmekte olan kişinin id'si
  const [takeOverBusy, setTakeOverBusy] = useState(false);
  const instructor = isInstructor(user);

  // "Ders başladı mı?" için şimdiki zaman, veri geldiği anda bir kez alınır (render sırasında değil).
  function load() {
    return api(`/api/admin/sessions/${sessionId}`).then(
      (result) => setData({ ...result, loadedAt: Date.now() }),
      (err) => setError(err.message),
    );
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ders değişince yeniden yüklenir
  }, [sessionId]);

  async function done(message) {
    setPanel(null);
    showToast('success', message);
    await load();
  }

  // Yoklama: "gelmedi" işaretini aç/kapat. Yalnızca kayıt; seans sayısını değiştirmez.
  async function toggleAbsent(person) {
    setAbsentBusy(person.id);
    setAbsentError(null);
    try {
      const result = await api(`/api/admin/sessions/${sessionId}/attendance/${person.id}`, {
        method: person.absent ? 'DELETE' : 'PUT',
      });
      setData({ ...result, loadedAt: Date.now() });
    } catch (err) {
      setAbsentError(err.message);
    } finally {
      setAbsentBusy(null);
    }
  }

  // Başka eğitmenin bugünkü dersine giren eğitmen: ders o gün için ona geçer, sonra yoklamayı alır.
  async function takeOver() {
    setTakeOverBusy(true);
    setAbsentError(null);
    try {
      const result = await api(`/api/admin/sessions/${sessionId}/take-over`, { method: 'POST' });
      setData({ ...result, loadedAt: Date.now() });
      showToast('success', 'Bu dersi bugün sen veriyorsun. Yoklamayı alabilirsin.');
    } catch (err) {
      setAbsentError(err.message);
    } finally {
      setTakeOverBusy(false);
    }
  }

  const back = (
    <button type="button" className={styles.back} onClick={onBack}>
      ‹ {backLabel}
    </button>
  );

  if (error || !data) {
    return (
      <main className={styles.page}>
        {back}
        {error && <p className={styles.muted}>{error}</p>}
      </main>
    );
  }

  const { session, attending, notAttending } = data;
  const packageModel = studio.membershipModel === 'package';
  const isCancelled = session.status === 'cancelled';
  const startsAt = new Date(session.startsAt).getTime();
  const canCancel = !isCancelled && startsAt > data.loadedAt;
  // Kişi ders bitene kadar eklenebilir (kapıdan gelen de kaydedilsin).
  const canEdit = !isCancelled && startsAt + session.durationMinutes * 60000 > data.loadedAt;
  // Ders başladıysa yoklama alınabilir (iki modelde de). Eğitmen yalnızca kendi dersinde (devraldığı dahil).
  const started = !isCancelled && startsAt <= data.loadedAt;
  const canMarkAbsent = started && (!instructor || (data.isMine && can(user, 'attendance')));
  // Üye eklemek için listeden seçmek gerekir: üyeleri görme yetkisi de olmalı.
  const canAddPerson = can(user, 'manage_attendees') && can(user, 'view_customers');
  const canRemovePerson = can(user, 'manage_attendees');
  const mayCancel = canCancel && (!instructor || (data.isMine && can(user, 'cancel_own_sessions')));
  const fill = Math.min(100, Math.round((session.bookedCount / session.capacity) * 100));

  return (
    <main className={styles.page}>
      {back}
      <h1 className={styles.rosterTitle}>
        {formatDay(session.date)}, {formatTime(session.startsAt, studio.timezone)}
      </h1>
      <p className={styles.subtitle}>
        {showExtraTag(session) && <span className={styles.tagExtra}>Ek ders</span>} {session.groupName} <ClassTypeBadge classType={session.classType} />,{' '}
        {session.durationMinutes} dk
        {isCancelled && ' (ders iptal edildi)'}
      </p>
      {isCancelled && session.cancelReason && <p className={styles.muted}>Sebep: {session.cancelReason}</p>}
      {/* Eğitmen dersin kimde olduğunu görür; yönetici aynı satırda o günkü eğitmeni değiştirebilir. */}
      {instructor && session.instructor && (
        <p className={styles.muted}>{data.isMine ? 'Bu dersi sen veriyorsun.' : `Eğitmen: ${session.instructor.name}`}</p>
      )}
      {!instructor && (
        <SessionInstructorPicker
          session={session}
          onChanged={(result) => {
            setData({ ...result, loadedAt: Date.now() });
            showToast('success', 'Dersin eğitmeni güncellendi.');
          }}
        />
      )}

      {/* Ek dersi duyurmak: WhatsApp hazır metinle açılır, "Gönder"e kişi basar. Ders başlayınca gerek kalmaz. */}
      {session.kind === 'extra' && canCancel && (
        <a
          className={styles.whatsappButton}
          href={whatsappShareUrl(
            extraSessionMessage({
              date: session.date,
              startsAt: session.startsAt,
              timeZone: studio.timezone,
              branchName: studio.branchCount > 1 ? session.branch.name : null,
              url: `${window.location.origin}/giris`,
            }),
          )}
          target="_blank"
          rel="noreferrer"
        >
          WhatsApp'ta paylaş
        </a>
      )}

      <div className={styles.rosterFill}>
        <span className={styles.bar} aria-hidden="true">
          <span style={{ width: `${fill}%` }} />
        </span>
        <strong>
          {session.bookedCount}/{session.capacity}
        </strong>
        <span className={styles.muted}>{session.freeSpots > 0 ? `${session.freeSpots} boş` : 'dolu'}</span>
      </div>

      <h2 className={styles.listLabel}>{started ? 'Gelenler' : 'Gelecekler'}</h2>
      {canMarkAbsent && attending.length > 0 && (
        <p className={styles.muted}>Gelmeyeni “Gelmedi” ile işaretle. Yalnızca kayıt için.</p>
      )}
      {data.canTakeOver && (
        <div className={styles.warning} role="status">
          <p>Bu ders {session.instructor ? `${session.instructor.name} hocanın` : 'başka bir eğitmenin'}. Yerine sen giriyorsan dersi devral, yoklamayı sen al.</p>
          <Button type="button" busy={takeOverBusy} busyLabel="Kaydediliyor…" onClick={takeOver}>
            Bu dersi ben veriyorum
          </Button>
        </div>
      )}
      {absentError && <p className={styles.formError}>{absentError}</p>}
      {attending.length === 0 ? (
        <p className={styles.muted}>Bu derse gelecek kimse yok.</p>
      ) : (
        <ul className={styles.people}>
          {attending.map((person) => (
            <li key={person.id} className={styles.person}>
              <span className={styles.avatar} aria-hidden="true">
                {initials(person.fullName)}
              </span>
              <span className={`${styles.personText} ${person.absent ? styles.inactive : ''}`}>
                <span className={styles.personName}>{person.fullName}</span>
                <small>{person.absent ? 'Gelmedi olarak işaretlendi' : attendeeLine(person, packageModel)}</small>
              </span>
              <span className={styles.personEnd}>
                {canMarkAbsent && (
                  <button
                    type="button"
                    className={`${styles.absentToggle} ${person.absent ? styles.absentOn : ''}`}
                    aria-pressed={person.absent}
                    aria-label={`${person.fullName} gelmedi`}
                    disabled={absentBusy === person.id}
                    onClick={() => toggleAbsent(person)}
                  >
                    Gelmedi
                  </button>
                )}
                {person.state === 'makeup' && canEdit && canRemovePerson && (
                  <button
                    type="button"
                    className={styles.paymentDelete}
                    aria-label={`${person.fullName} dersten çıkar`}
                    onClick={() => setPanel({ remove: person })}
                  >
                    Çıkar
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      {notAttending.length > 0 && (
        <>
          <h2 className={styles.listLabel}>Gelmeyecekler</h2>
          <ul className={styles.people}>
            {notAttending.map((person) => (
              <li key={person.id} className={`${styles.person} ${styles.inactive}`}>
                <span className={`${styles.avatar} ${styles.avatarMuted}`} aria-hidden="true">
                  {initials(person.fullName)}
                </span>
                <span className={styles.personText}>
                  <span className={styles.personName}>{person.fullName}</span>
                  <small>{reasonText(person, isCancelled, packageModel)}</small>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {canEdit && (canAddPerson || mayCancel) && (
        <>
          <h2 className={styles.listLabel}>İşlemler</h2>
          <ul className={styles.people}>
            {canAddPerson && (
              <li>
                <button type="button" className={styles.actionRow} onClick={() => setPanel('add')}>
                  <span>Derse kişi ekle</span>
                  <span aria-hidden="true">›</span>
                </button>
              </li>
            )}
            {mayCancel && (
              <li>
                <button type="button" className={`${styles.actionRow} ${styles.danger}`} onClick={() => setPanel('cancel')}>
                  <span>Dersi iptal et</span>
                  <span aria-hidden="true">›</span>
                </button>
              </li>
            )}
          </ul>
        </>
      )}

      <Sheet open={panel === 'cancel'} onClose={() => setPanel(null)} title="Dersi iptal et">
        {panel === 'cancel' && <CancelSessionForm sessionId={session.id} packageModel={packageModel} onDone={done} />}
      </Sheet>

      <Sheet open={panel === 'add'} onClose={() => setPanel(null)} title="Derse kişi ekle">
        {panel === 'add' && (
          <AddPersonForm
            sessionId={session.id}
            packageModel={packageModel}
            excludedIds={[...attending, ...notAttending].map((p) => p.id)}
            onDone={done}
          />
        )}
      </Sheet>

      <Sheet open={Boolean(panel?.remove)} onClose={() => setPanel(null)} title="Dersten çıkar">
        {panel?.remove && <RemovePerson sessionId={session.id} person={panel.remove} onDone={done} />}
      </Sheet>
    </main>
  );
}

// Yönetici: dersin o günkü eğitmeni. Liste bu şubeye atanmış, hesabı açık eğitmenler; "Grubun eğitmeni"
// seçilirse o günkü atama kalkar. Eğitmen yoksa hiçbir şey çizilmez.
function SessionInstructorPicker({ session, onChanged }) {
  const [instructors, setInstructors] = useState(null);
  const [error, setError] = useState(null);
  const fieldId = useId();

  useEffect(() => {
    api('/api/admin/instructors').then(
      ({ instructors: list }) =>
        setInstructors(list.filter((i) => i.status === 'active' && i.branches.some((b) => b.id === session.branch.id))),
      () => setInstructors([]),
    );
  }, [session.branch.id]);

  if (!instructors || (instructors.length === 0 && !session.instructor)) return null;

  async function change(event) {
    setError(null);
    const value = event.target.value;
    try {
      const result = await api(`/api/admin/sessions/${session.id}/instructor`, {
        method: 'PUT',
        body: { instructorId: value ? Number(value) : null },
      });
      onChanged(result);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <p className={styles.muted}>
      <label htmlFor={fieldId}>Eğitmen: </label>
      <select id={fieldId} value={session.instructor?.id ?? ''} onChange={change}>
        <option value="">Grubun eğitmeni</option>
        {session.instructor && !instructors.some((i) => i.id === session.instructor.id) && (
          <option value={session.instructor.id}>{session.instructor.name}</option>
        )}
        {instructors.map((i) => (
          <option key={i.id} value={i.id}>
            {i.fullName}
          </option>
        ))}
      </select>
      {error && <span className={styles.formError}> {error}</span>}
    </p>
  );
}

// Önce sunucudan "kaç kişi etkilenir?" önizlemesi alınır (aynı kod, sonunda geri alınır), sonra onay.
function CancelSessionForm({ sessionId, packageModel, onDone }) {
  const [preview, setPreview] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    api(`/api/admin/sessions/${sessionId}/cancel/preview`, { method: 'POST', body: {} }).then(setPreview, (err) =>
      setError(err.message),
    );
  }, [sessionId]);

  async function confirm() {
    setBusy(true);
    try {
      const result = await api(`/api/admin/sessions/${sessionId}/cancel`, { method: 'POST', body: { reason } });
      onDone(`Ders iptal edildi. ${summary(result, true, packageModel)}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <>
      <p className={styles.sheetText}>
        İptal kesindir, geri alınamaz. {preview ? summary(preview, false, packageModel) : !error && 'Etkisi hesaplanıyor…'}
      </p>
      <TextField
        label="Sebep (isteğe bağlı)"
        value={reason}
        maxLength={120}
        placeholder="Eğitmen izinli"
        onChange={(e) => setReason(e.target.value)}
        hint={`Müşteriler Derslerim'de iptal edilen dersin altında görür. ${NO_HEALTH_DATA_HINT}`}
      />
      {error && <p className={styles.formError}>{error}</p>}
      <div className={styles.formSubmit}>
        <Button variant="danger" size="lg" type="button" busy={busy} busyLabel="İptal ediliyor…" onClick={confirm} disabled={busy || !preview}>
          Dersi iptal et
        </Button>
      </div>
    </>
  );
}

// Sunucunun sayılarını cümleye çevirir. Önizlemede gelecek zaman, sonuçta geçmiş zaman.
function summary({ creditedMembers, refundedMakeups, creditsEnabled }, done, packageModel) {
  const parts = [];
  if (packageModel) {
    parts.push(`Bu ders kimsenin paketinden ${done ? 'düşmedi' : 'düşmez'}`);
  } else if (creditsEnabled) {
    parts.push(
      creditedMembers
        ? `${creditedMembers} kişiye telafi hakkı ${done ? 'verildi' : 'verilecek'}`
        : `Telafi hakkı ${done ? 'verilen' : 'verilecek'} kimse yok`,
    );
  } else {
    parts.push('Ayarlara göre kimseye telafi hakkı verilmez');
  }
  if (refundedMakeups) parts.push(`${refundedMakeups} telafi kaydı iptal ${done ? 'edildi' : 'edilecek'}, hakkı iade ${done ? 'edildi' : 'edilecek'}`);
  return `${parts.join('; ')}.`;
}

// Müşteri arayıp seç, sonra onayla. Bu dersin grubundaki üyeler ve zaten gelenler listede yok
// (sunucu da reddeder). Ders doluysa uyarı çıkar, "Yine de ekle" ile eklenir.
function AddPersonForm({ sessionId, packageModel, excludedIds, onDone }) {
  const [customers, setCustomers] = useState(null);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState(null);
  const [full, setFull] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('/api/admin/customers').then(({ customers: list }) => setCustomers(list), (err) => setError(err.message));
  }, []);

  async function submit(confirmFull) {
    setBusy(true);
    setError(null);
    try {
      const { usedCredit } = await api(`/api/admin/sessions/${sessionId}/attendees`, {
        method: 'POST',
        body: { userId: chosen.id, confirmFull },
      });
      if (packageModel) onDone(`${chosen.fullName} derse eklendi.`);
      else onDone(`${chosen.fullName} derse eklendi${usedCredit ? ', telafi hakkından düşüldü' : ', hak kullanılmadan'}.`);
    } catch (err) {
      if (err.code === 'SESSION_FULL') setFull(err.message);
      else setError(err.message);
      setBusy(false);
    }
  }

  if (chosen) {
    return (
      <>
        <p className={styles.sheetText}>
          <strong>{chosen.fullName}</strong>{' '}
          {packageModel && 'derse eklenir; ders bittiğinde paketinden bir seans düşer.'}
          {!packageModel &&
            (chosen.unusedCredits > 0
              ? `${chosen.unusedCredits} telafi hakkı var; geçerli bir hakkı varsa ondan düşülür.`
              : 'telafi hakkı yok; hak kullanılmadan eklenir.')}
        </p>
        {full && <p className={styles.formError}>{full} Yine de eklemek istiyor musun?</p>}
        {error && <p className={styles.formError}>{error}</p>}
        <div className={styles.formSubmit}>
          <Button size="lg" type="button" busy={busy} busyLabel="Ekleniyor…" onClick={() => submit(Boolean(full))}>
            {full ? 'Yine de ekle' : 'Derse ekle'}
          </Button>
          <Button variant="quiet" type="button" onClick={() => { setChosen(null); setFull(null); setError(null); }}>
            Başka birini seç
          </Button>
        </div>
      </>
    );
  }

  const excluded = new Set(excludedIds);
  const needle = query.trim().toLocaleLowerCase('tr');
  const matches = (customers ?? []).filter(
    (c) => c.status !== 'left' && !excluded.has(c.id) && c.fullName.toLocaleLowerCase('tr').includes(needle),
  );

  return (
    <>
      <TextField label="İsim ara" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Elif" />
      {error && <p className={styles.formError}>{error}</p>}
      {!customers && !error && <p className={styles.muted}>Yükleniyor…</p>}
      {customers && matches.length === 0 && <p className={styles.muted}>Eşleşen müşteri yok.</p>}
      <ul className={`${styles.people} ${styles.pickList}`}>
        {matches.map((c) => (
          <li key={c.id}>
            <button type="button" className={styles.memberRow} onClick={() => setChosen(c)}>
              <span className={styles.paymentRowText}>
                {c.fullName}
                <small>{c.group?.name ?? 'Grubu yok'}</small>
              </span>
              {c.unusedCredits > 0 && <span className={styles.paymentRowValue}>{c.unusedCredits} hak</span>}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function RemovePerson({ sessionId, person, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const added = person.creditState === 'added';

  async function run() {
    setBusy(true);
    try {
      await api(`/api/admin/sessions/${sessionId}/attendees/${person.id}`, { method: 'DELETE' });
      onDone(`${person.fullName} dersten çıkarıldı${added ? '.' : ', telafi hakkı geri verildi.'}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <>
      <p className={styles.sheetText}>
        {person.fullName} bu dersten çıkarılacak.{' '}
        {added ? 'Hak kullanılmadan eklendiği için geri verilecek bir hak yok.' : 'Kullandığı telafi hakkı geri verilecek.'}
      </p>
      {error && <p className={styles.formError}>{error}</p>}
      <div className={styles.formSubmit}>
        <Button size="lg" type="button" busy={busy} busyLabel="Çıkarılıyor…" onClick={run}>
          Dersten çıkar
        </Button>
      </div>
    </>
  );
}
