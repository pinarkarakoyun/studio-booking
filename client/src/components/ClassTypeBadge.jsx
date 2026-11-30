import styles from './ClassType.module.css';

// Dersin ya da grubun türü: renkli nokta ve ad ("● Mat"). Türsüzse hiçbir şey çizmez.
export default function ClassTypeBadge({ classType }) {
  if (!classType) return null;
  return (
    <span className={styles.badge} data-type-color={classType.color}>
      <span className={styles.dot} aria-hidden="true" />
      {classType.name}
    </span>
  );
}
