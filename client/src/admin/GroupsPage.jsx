import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { filterByType } from '../classTypes.js';
import ClassTypeBadge from '../components/ClassTypeBadge.jsx';
import ClassTypeFilter from '../components/ClassTypeFilter.jsx';
import { daysText } from './groupDays.js';
import styles from './Admin.module.css';

export default function GroupsPage({ studio, onOpen, onAdd }) {
  // Şube adı yalnızca çok şubeli stüdyoda.
  const multiBranch = studio.branchCount > 1;
  const [groups, setGroups] = useState(null);
  const [error, setError] = useState(null);
  const [showClosed, setShowClosed] = useState(false);
  // Tür filtresi (null = Tümü). Düğmeler yalnızca açık gruplarda en az iki farklı tür varsa görünür.
  const [typeFilter, setTypeFilter] = useState(null);

  useEffect(() => {
    api('/api/admin/groups').then(({ groups: list }) => setGroups(list), (err) => setError(err.message));
  }, []);

  const allOpen = groups?.filter((g) => g.isActive) ?? [];
  const shown = filterByType(groups ?? [], typeFilter);
  const open = shown.filter((g) => g.isActive);
  const closed = shown.filter((g) => !g.isActive);
  const members = open.reduce((sum, g) => sum + g.memberCount, 0);
  const seats = open.reduce((sum, g) => sum + g.capacity, 0);

  return (
    <main className={styles.page}>
      <div className={styles.titleRow}>
        <h1 className={styles.title}>Gruplar</h1>
        <button type="button" className={styles.addLink} onClick={onAdd}>
          + Ekle
        </button>
      </div>
      {groups && (
        <p className={styles.subtitle}>
          {open.length} grup, {members} üye, {seats} kişilik yer
        </p>
      )}
      {error && <p className={styles.muted}>{error}</p>}
      <ClassTypeFilter items={allOpen} value={typeFilter} onChange={setTypeFilter} />
      {groups && allOpen.length === 0 && <p className={styles.muted}>Henüz grup yok. İlk grubu ekleyerek başla.</p>}

      <ul className={styles.list}>
        {open.map((group) => (
          <li key={group.id}>
            <GroupRow group={group} multiBranch={multiBranch} onOpen={() => onOpen(group.id)} />
          </li>
        ))}
      </ul>

      {closed.length > 0 && (
        <>
          <button type="button" className={styles.closedToggle} onClick={() => setShowClosed((v) => !v)}>
            Kapalı gruplar ({closed.length}) {showClosed ? '▾' : '›'}
          </button>
          {showClosed && (
            <ul className={styles.list}>
              {closed.map((group) => (
                <li key={group.id}>
                  <GroupRow group={group} multiBranch={multiBranch} onOpen={() => onOpen(group.id)} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </main>
  );
}

function GroupRow({ group, multiBranch, onOpen }) {
  const full = group.memberCount >= group.capacity;
  const fill = Math.min(100, Math.round((group.memberCount / group.capacity) * 100));
  return (
    <button type="button" className={`${styles.groupRow} ${group.isActive ? '' : styles.inactive}`} onClick={onOpen}>
      <span className={styles.groupTop}>
        <span>
          <strong>{group.name}</strong> <ClassTypeBadge classType={group.classType} />
        </span>
        {group.isActive && (
          <strong className={full ? styles.full : undefined}>
            {group.memberCount}/{group.capacity}
          </strong>
        )}
      </span>
      <span className={styles.customerMeta}>
        {multiBranch && `${group.branch.name} · `}
        {daysText(group.weekdays)}, {group.startTime}, {group.durationMinutes} dk
        {group.instructor && ` · ${group.instructor.name}`}
      </span>
      {group.isActive && (
        <span className={`${styles.bar} ${styles.groupBar}`} aria-hidden="true">
          <span style={{ width: `${fill}%` }} />
        </span>
      )}
    </button>
  );
}
