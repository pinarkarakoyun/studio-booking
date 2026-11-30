// Ders türü yardımcıları (rozet, filtre, Ayarlar'daki renk seçici). Tür yalnızca etikettir: kuralları etkilemez.
// Tasarım: docs/superpowers/specs/2026-11-30-class-types-design.md
// Saf fonksiyonlar server/test/classTypesClient.test.js'te sınanır (istemcide test çalıştırıcı yok).

// 8 hazır renk anahtarı. server/src/services/adminClassTypes.js ve migration 020'deki CHECK ile aynı liste, aynı sıra.
// Görünümleri components/ClassType.module.css'te.
export const CLASS_TYPE_COLORS = ['sage', 'rose', 'sky', 'sand', 'plum', 'teal', 'coral', 'slate'];

// Renk seçicide ekran okuyucunun okuyacağı adlar.
export const CLASS_TYPE_COLOR_LABELS = {
  sage: 'Adaçayı', rose: 'Gül', sky: 'Gök', sand: 'Kum', plum: 'Erik', teal: 'Camgöbeği', coral: 'Mercan', slate: 'Arduvaz',
};

// Listedeki (ders ya da grup) farklı türler, id sırasıyla. Türsüz öğeler sayılmaz: "Türsüz" bir tür değildir.
// Filtre bu listenin uzunluğuna bakar: ikiden azsa seçilecek bir şey yoktur.
export function typesInList(items) {
  const byId = new Map();
  for (const item of items) {
    const type = item.classType;
    if (type && !byId.has(type.id)) byId.set(type.id, type);
  }
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

// typeId null ise hepsi ("Tümü"), değilse yalnızca o türdekiler.
export function filterByType(items, typeId) {
  return typeId === null ? items : items.filter((item) => item.classType?.id === typeId);
}
