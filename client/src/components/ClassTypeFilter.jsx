import { typesInList } from '../classTypes.js';
import styles from './ClassType.module.css';

// Listeyi türe göre süzen düğmeler: [Tümü] [Reformer] [Mat]. Listede en az iki farklı tür yoksa hiçbir şey çizmez
// (tür tanımlamamış stüdyoda da böylece hiçbir iz kalmaz). value: seçili türün id'si ya da null (Tümü).
export default function ClassTypeFilter({ items, value, onChange }) {
  const types = typesInList(items);
  if (types.length < 2) return null;
  return (
    <div className={styles.filter} role="group" aria-label="Ders türü">
      <button type="button" className={styles.chip} aria-pressed={value === null} onClick={() => onChange(null)}>
        Tümü
      </button>
      {types.map((type) => (
        <button
          key={type.id}
          type="button"
          className={styles.chip}
          aria-pressed={value === type.id}
          data-type-color={type.color}
          onClick={() => onChange(type.id)}
        >
          <span className={styles.dot} aria-hidden="true" />
          {type.name}
        </button>
      ))}
    </div>
  );
}
