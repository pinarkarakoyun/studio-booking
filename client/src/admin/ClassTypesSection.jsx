import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { CLASS_TYPE_COLOR_LABELS, CLASS_TYPE_COLORS } from '../classTypes.js';
import Button from '../components/Button.jsx';
import ClassTypeBadge from '../components/ClassTypeBadge.jsx';
import typeStyles from '../components/ClassType.module.css';
import TextField from '../components/TextField.jsx';
import styles from './Admin.module.css';

// Ayarlar'daki "Ders türleri" bölümü (Reformer, Mat, Hamile pilatesi gibi). Şubeler bölümüyle aynı düzen: her işlem
// hemen kaydedilir, tür silinmez kapatılır. Tür yalnızca etikettir: rozet ve filtre olarak görünür, kuralları
// etkilemez. Tasarım: docs/superpowers/specs/2026-11-30-class-types-design.md

// Sunucunun hata kodu -> hatanın gösterileceği alan.
const FIELD_FOR_CODE = {
  INVALID_CLASS_TYPE_NAME: 'name',
  CLASS_TYPE_NAME_TAKEN: 'name',
  INVALID_CLASS_TYPE_COLOR: 'color',
};

// Yeni türün varsayılan rengi: listede henüz kullanılmayan ilk renk (hepsi kullanıldıysa ilki).
function nextFreeColor(types) {
  const used = new Set(types.map((type) => type.color));
  return CLASS_TYPE_COLORS.find((color) => !used.has(color)) ?? CLASS_TYPE_COLORS[0];
}

export default function ClassTypesSection() {
  const [types, setTypes] = useState(null);
  const [editing, setEditing] = useState(null); // null | 'new' | düzenlenen türün id'si
  const [draft, setDraft] = useState({ name: '', color: CLASS_TYPE_COLORS[0] });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('/api/admin/class-types').then(({ classTypes }) => setTypes(classTypes), (err) => setErrors({ form: err.message }));
  }, []);

  function startEdit(type) {
    setEditing(type ? type.id : 'new');
    setDraft(type ? { name: type.name, color: type.color } : { name: '', color: nextFreeColor(types) });
    setErrors({});
  }

  function set(field, value) {
    setDraft((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: null, form: null }));
  }

  async function run(work) {
    setBusy(true);
    try {
      await work();
    } catch (err) {
      setErrors({ [FIELD_FOR_CODE[err.code] ?? 'form']: err.message });
    } finally {
      setBusy(false);
    }
  }

  function save(event) {
    event.preventDefault();
    run(async () => {
      if (editing === 'new') await api('/api/admin/class-types', { method: 'POST', body: draft });
      else await api(`/api/admin/class-types/${editing}`, { method: 'PUT', body: draft });
      const { classTypes } = await api('/api/admin/class-types');
      setTypes(classTypes);
      setEditing(null);
    });
  }

  function setActive(type, active) {
    run(async () => {
      const { classTypes } = await api(`/api/admin/class-types/${type.id}/${active ? 'reopen' : 'close'}`, { method: 'POST' });
      setTypes(classTypes);
      setEditing(null);
    });
  }

  if (!types) {
    return (
      <section>
        <h2 className={styles.settingSection}>Ders türleri</h2>
        <p className={styles.muted}>{errors.form ?? 'Yükleniyor…'}</p>
      </section>
    );
  }

  const current = types.find((type) => type.id === editing);

  return (
    <section>
      <h2 className={styles.settingSection}>Ders türleri</h2>
      <p className={styles.muted}>
        {types.length === 0
          ? 'Farklı dersler veriyorsan (ör. Reformer, Mat) tür ekle; gruplarda ve üyenin ders listesinde renkli etiket olarak görünür.'
          : 'Türler gruplarda ve üyenin ders listesinde renkli etiket olarak görünür. Kuralları etkilemez.'}
      </p>

      {types.length > 0 && (
        <ul className={styles.list}>
          {types.map((type) => (
            <li key={type.id}>
              <button
                type="button"
                className={`${styles.groupRow} ${type.isActive ? '' : styles.inactive}`}
                onClick={() => startEdit(type)}
              >
                <span className={styles.groupTop}>
                  <ClassTypeBadge classType={type} />
                  <span className={styles.customerMeta}>{type.isActive ? `${type.groupCount} grup` : 'Kapalı'}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {editing === null && (
        <button type="button" className={styles.addRow} onClick={() => startEdit(null)}>
          + Tür ekle
        </button>
      )}

      {editing !== null && (
        <form className={styles.formCard} onSubmit={save} noValidate>
          <TextField label="Tür adı" value={draft.name} onChange={(e) => set('name', e.target.value)} error={errors.name} />
          <fieldset className={typeStyles.swatches}>
            <legend className={typeStyles.swatchLegend}>Renk</legend>
            {CLASS_TYPE_COLORS.map((color) => (
              <label key={color} className={typeStyles.swatch} data-type-color={color}>
                <input
                  type="radio"
                  name="color"
                  value={color}
                  checked={draft.color === color}
                  onChange={() => set('color', color)}
                  aria-label={CLASS_TYPE_COLOR_LABELS[color]}
                />
                <span className={typeStyles.swatchDot} aria-hidden="true" />
              </label>
            ))}
            {errors.color && <p className={styles.formError}>{errors.color}</p>}
          </fieldset>
          {errors.form && <p className={styles.formError}>{errors.form}</p>}
          <div className={styles.formSubmit}>
            <Button size="lg" type="submit" busy={busy} busyLabel="Kaydediliyor…">
              {editing === 'new' ? 'Türü ekle' : 'Türü kaydet'}
            </Button>
          </div>
          <p>
            <button type="button" className={styles.inlineButton} onClick={() => setEditing(null)}>
              Vazgeç
            </button>
            {current && (
              <>
                {' · '}
                <button type="button" className={styles.inlineButton} onClick={() => setActive(current, !current.isActive)}>
                  {current.isActive ? 'Türü kapat' : 'Türü yeniden aç'}
                </button>
              </>
            )}
          </p>
        </form>
      )}
    </section>
  );
}
