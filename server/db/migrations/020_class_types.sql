-- Ders türleri: yöneticinin tanımladığı etiketler (ör. Reformer, Mat). Her grup isteğe bağlı bir türe bağlanır;
-- dersin türü her zaman grubundan okunur. Tür yalnızca etikettir: telafi, paket ve rezervasyon kurallarını etkilemez.
-- Tasarım: docs/superpowers/specs/2026-11-30-class-types-design.md

CREATE TABLE class_types (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  studio_id  bigint NOT NULL REFERENCES studios (id),
  name       text NOT NULL
    CONSTRAINT class_types_name_length CHECK (char_length(name) BETWEEN 2 AND 40),
  -- Renk kodu değil, 8 hazır renkten birinin anahtarı. Görünümü istemcideki CSS belirler.
  -- Liste server/src/services/adminClassTypes.js ve client/src/classTypes.js ile aynı olmalı.
  color      text NOT NULL
    CONSTRAINT class_types_color_key CHECK (color IN ('sage', 'rose', 'sky', 'sand', 'plum', 'teal', 'coral', 'slate')),
  -- Tür silinmez, kapatılır: kapalı tür yeni seçimde çıkmaz, bağlı gruplarda görünmeye devam eder.
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Aşağıdaki birleşik yabancı anahtar için: (id, studio_id) çifti benzersiz olmalı.
  CONSTRAINT class_types_id_studio_unique UNIQUE (id, studio_id)
);

-- Aynı stüdyoda aynı ad iki kez olamaz (kapalılar dahil). 015'teki şube kuralı: Türkçe I/ı, İ/i önce çevrilir.
CREATE UNIQUE INDEX class_types_studio_name_unique
  ON class_types (studio_id, lower(translate(name, 'Iİ', 'ıi')));

-- Grubun türü (boş = türsüz). Birleşik anahtar: grup başka bir stüdyonun türüne bağlanamaz.
-- class_type_id NULL iken anahtar denetlenmez (MATCH SIMPLE), türsüz grup serbesttir.
ALTER TABLE groups ADD COLUMN class_type_id bigint;
ALTER TABLE groups ADD CONSTRAINT groups_class_type_same_studio
  FOREIGN KEY (class_type_id, studio_id) REFERENCES class_types (id, studio_id);
CREATE INDEX groups_class_type_idx ON groups (class_type_id);
