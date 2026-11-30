import { useEffect, useId, useState } from 'react';
import { api } from '../api.js';
import fieldStyles from '../components/TextField.module.css';

// Grup ve ek ders formundaki "Tür" seçimi. Seçenekler: "Türsüz", açık türler ve grubun mevcut türü kapalıysa o da
// "(kapalı)" ekiyle (formu açıp başka bir alanı değiştiren yönetici türü kaybetmesin; sunucu aynı id'yi kabul eder).
// Stüdyonun açık türü yoksa ve grubun türü de yoksa hiçbir şey çizmez. value: seçili id metin olarak, '' = türsüz.
export default function ClassTypeSelect({ value, onChange, current = null, error }) {
  const fieldId = useId();
  const [types, setTypes] = useState(null);

  useEffect(() => {
    api('/api/admin/class-types').then(({ classTypes }) => setTypes(classTypes), () => setTypes([]));
  }, []);

  if (!types) return null;
  const open = types.filter((type) => type.isActive);
  const currentClosed = current && !open.some((type) => type.id === current.id);
  if (open.length === 0 && !current) return null;

  return (
    <div className={fieldStyles.field}>
      <label htmlFor={fieldId} className={fieldStyles.label}>
        Tür
      </label>
      <div className={`${fieldStyles.control} ${error ? fieldStyles.invalid : ''}`}>
        <select id={fieldId} className={fieldStyles.input} value={value} onChange={onChange}>
          <option value="">Türsüz</option>
          {currentClosed && <option value={current.id}>{current.name} (kapalı)</option>}
          {open.map((type) => (
            <option key={type.id} value={type.id}>
              {type.name}
            </option>
          ))}
        </select>
      </div>
      {error && <p className={fieldStyles.error}>{error}</p>}
    </div>
  );
}
