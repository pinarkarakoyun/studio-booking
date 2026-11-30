// İstemcideki ders türü yardımcıları (client/src/classTypes.js). İstemcide test çalıştırıcı olmadığı için
// saf fonksiyonlar burada, sunucunun node:test düzeniyle sınanır.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { CLASS_TYPE_COLOR_LABELS, CLASS_TYPE_COLORS, filterByType, typesInList } from '../../client/src/classTypes.js';
import { CLASS_TYPE_COLORS as SERVER_COLORS } from '../src/services/adminClassTypes.js';

const REFORMER = { id: 1, name: 'Reformer', color: 'sage' };
const MAT = { id: 3, name: 'Mat', color: 'rose' };

describe('class type helpers', () => {
  test('colour keys match the server', () => {
    assert.deepEqual(CLASS_TYPE_COLORS, SERVER_COLORS);
    for (const key of CLASS_TYPE_COLORS) assert.ok(CLASS_TYPE_COLOR_LABELS[key], key);
  });

  test('typesInList returns distinct types in id order', () => {
    const items = [{ classType: MAT }, { classType: null }, { classType: REFORMER }, { classType: MAT }];
    assert.deepEqual(typesInList(items), [REFORMER, MAT]);
  });

  test('typesInList ignores untyped items', () => {
    assert.deepEqual(typesInList([{ classType: null }, {}]), []);
  });

  test('filterByType with null returns everything', () => {
    const items = [{ classType: MAT }, { classType: null }];
    assert.equal(filterByType(items, null).length, 2);
  });

  test('filtered days drop days without that type', () => {
    const items = [
      { date: '2026-12-01', classType: REFORMER },
      { date: '2026-12-02', classType: MAT },
      { date: '2026-12-02', classType: null },
    ];
    const days = new Set(filterByType(items, MAT.id).map((s) => s.date));
    assert.deepEqual([...days], ['2026-12-02']);
  });
});
