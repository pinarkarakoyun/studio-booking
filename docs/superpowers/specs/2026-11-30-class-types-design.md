# Ders Türleri: Tasarım

**Tarih:** 30 Kasım 2026
**Durum:** İnceleme bekliyor

## Amaç

Bazı stüdyolar sadece reformer pilates veriyor. Bazıları ise mat pilates, step, hamile pilatesi gibi farklı dersler de veriyor. Bugün sistemde ders türü kavramı yok. Tür bilgisi sadece grubun serbest metin adına yazılabiliyor ("Mat Pilates – Salı"), sistem bu addan bir anlam çıkarmıyor. Bu iş ders türlerini **etiket** olarak sisteme tanıtıyor:

- Yönetici türleri tanımlıyor (ad + renk).
- Her grup isteğe bağlı olarak bir türe bağlanıyor.
- Tür, yönetici ve üye ekranlarında renkli bir rozet olarak görünüyor.
- Listeler türe göre süzülebiliyor.

**Başarı ölçütleri:**

1. Yönetici Ayarlar'dan tür ekliyor, adını ve rengini değiştiriyor, kullanmadığı türü kapatıp yeniden açabiliyor.
2. Grup ve ek ders açarken bir tür seçilebiliyor ya da boş bırakılabiliyor. Bir grubun türü başka bir stüdyonun türü olamıyor (veritabanı düzeyinde).
3. Yönetici Gruplar listesini türe göre süzebiliyor. Üye de telafi ders seçiminde aynı şekilde süzebiliyor.
4. Türü olan ders, Bugün ekranında, katılımcı listesinde, Gruplar listesinde, Derslerim'de ve telafi seçiminde rozetle görünüyor.
5. Tür tanımlamamış stüdyoda arayüzde hiçbir tür izi yok. Bugünkü davranış aynen sürüyor.
6. Rezervasyon kuralları (telafi, paket, şube) hiç değişmiyor.

## Alınan kararlar

| Konu | Karar | Kimin |
|---|---|---|
| Türün anlamı | Sadece etiket. Telafi, paket ve rezervasyon kurallarını etkilemez | Pınar |
| Yapım yolu | A: ayrı `class_types` tablosu + `groups.class_type_id` | Pınar |
| Tür bilgileri | Ad ve renk | Pınar (taslağı onayladı) |
| Renk | 8 hazır renkten biri. Veritabanında renk kodu değil, anahtar saklanır (ör. `sage`) | Pınar (taslağı onayladı) |
| Silme | Silinmez, kapatılır. Kapalı tür yeni seçimde çıkmaz, bağlı gruplarda görünmeye devam eder | Pınar (taslağı onayladı) |
| Ad tekrarı | Aynı stüdyoda aynı ad iki kez olamaz. Türkçe büyük/küçük harf duyarsız, kapalılar dahil | Pınar (taslağı onayladı) |
| Grubun türü | İsteğe bağlı, varsayılan "Türsüz". Mevcut gruplar türsüz başlar | Pınar (taslağı onayladı) |
| Görünmezlik | Türü olmayan stüdyoda rozet, filtre ve tür alanı çıkmaz | Pınar (taslağı onayladı) |
| Filtre | En az iki farklı tür kullanılıyorsa görünür | Pınar (taslağı onayladı) |

## Yaklaşımlar

- **A (seçildi): `class_types` tablosu + `groups.class_type_id`.** İsimler tutarlı kalır, renk ve filtre doğal olarak gelir. Şube ve paket bölümlerinin kalıbını izler (kapatma, birleşik yabancı anahtar). İleride türe bağlı bir kural istenirse altyapı hazır olur. Bedeli: yeni tablo, yeni Ayarlar bölümü, formda seçim kutusu. Tahminen 1–1,5 gün.
- **B (elendi): grupta serbest metin alanı.** Yarım günlük iş. Ama yazım farkları türü böler ("Mat", "mat pilates"), renk için yer yok, ileride kural eklemek için önce verinin temizlenmesi gerekir.
- **Elendi: grubun adını tür saymak.** Bugün zaten mümkün, ama addan filtre ya da renk çıkarılamaz.

## Veri modeli

Yeni migration: `020_class_types.sql`.

```sql
CREATE TABLE class_types (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  studio_id  bigint NOT NULL REFERENCES studios (id),
  name       text NOT NULL
    CONSTRAINT class_types_name_length CHECK (char_length(name) BETWEEN 2 AND 40),
  color      text NOT NULL
    CONSTRAINT class_types_color_key CHECK (color IN (<8 anahtar>)),
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT class_types_id_studio_unique UNIQUE (id, studio_id)
);

-- 015'teki şube kuralıyla aynı: Türkçe I/ı, İ/i önce çevrilir, sonra küçültülür.
CREATE UNIQUE INDEX class_types_studio_name_unique
  ON class_types (studio_id, lower(translate(name, 'Iİ', 'ıi')));

ALTER TABLE groups ADD COLUMN class_type_id bigint;
-- Şubedeki birleşik anahtar kalıbı (014): grup başka stüdyonun türüne bağlanamaz.
-- class_type_id NULL iken anahtar denetlenmez (MATCH SIMPLE), yani türsüz grup serbest.
ALTER TABLE groups ADD CONSTRAINT groups_class_type_same_studio
  FOREIGN KEY (class_type_id, studio_id) REFERENCES class_types (id, studio_id);
CREATE INDEX groups_class_type_idx ON groups (class_type_id);
```

- **Dersin türü her zaman grubundan okunur.** `sessions` tablosuna tür yazılmaz. Şubedeki kararla aynı bedel geçerli: grubun türü değişirse geçmiş dersleri de yeni türle görünür. Etiket olduğu ve rapor olmadığı için bu kabul edilebilir.
- **Ek dersler** de `groups` satırı olduğu için (`kind = 'extra'`) aynı alanı kullanır.

### Renkler

8 anahtar ve her birinin görünümü tek bir yerde tanımlanır: istemcide bir CSS dosyası (`[data-type-color="sage"]` gibi seçicilerle) ve sunucuda geçerli anahtarların listesi. Anahtar listesi migration'daki CHECK ile aynı olmalı. Önerilen anahtarlar (yumuşak, krem zeminde okunur tonlar): `sage`, `rose`, `sky`, `sand`, `plum`, `teal`, `coral`, `slate`. Kesin tonları uygulayıcı seçer. Ölçüt: rozetteki yazı her renkte WCAG 4.5:1 kontrastı geçmeli. Rozet stüdyonun marka renklerinden bağımsızdır.

## Sunucu

### Uçlar (endpoint)

| Yöntem ve adres | Kim | Ne yapar |
|---|---|---|
| `GET /api/admin/class-types` | Tüm personel (`can(null)`, şube listesi gibi) | Stüdyonun bütün türleri, kapalılar dahil: `{ id, name, color, isActive, groupCount }`. Sıra: oluşturulma sırası (`id`). Eğitmen de grup ve ek ders formunda kullanır |
| `POST /api/admin/class-types` | Yönetici | `{ name, color }` ile tür açar |
| `PUT /api/admin/class-types/:id` | Yönetici | Ad ve rengi değiştirir |
| `POST /api/admin/class-types/:id/close` | Yönetici | Kapatır |
| `POST /api/admin/class-types/:id/reopen` | Yönetici | Yeniden açar |

- Yazma uçları `admin.js` içinde, şube ve paket uçlarının yanında yer alır. Okuma ucu `staff.js` içindedir.
- Servis dosyası: `server/src/services/adminClassTypes.js` (`adminBranches.js` / `adminPackages.js` kalıbında).
- Hata kodları: `INVALID_CLASS_TYPE_NAME` (boş, 2'den kısa, 40'tan uzun), `INVALID_CLASS_TYPE_COLOR` (listede olmayan anahtar), `CLASS_TYPE_NAME_TAKEN` (ad tekrarı, benzersizlik ihlali yakalanır), `CLASS_TYPE_NOT_FOUND` (başka stüdyonun ya da olmayan id).
- Ad, kaydetmeden önce baştaki ve sondaki boşluklardan temizlenir. Böylece `"Mat "` ile `"Mat"` aynı ad sayılır.
- **Kapatmanın ön şartı yok.** Şubeden farklı olarak, açık grubu olan tür de kapatılabilir. Tür bir etiket, kapanınca bir şey bozulmuyor.

### Grup ve ek ders

- `createGroup`, `updateGroup` (`adminGroups.js`) ve ek ders oluşturma (`adminExtraSessions.js`) yeni `classTypeId` alanını kabul eder. Anlamı `branchId` ile aynı:
  - `undefined`: istekte hiç yok. Güncellemede mevcut tür korunur, oluşturmada türsüz açılır.
  - `null`: türsüz.
  - Sayı: aynı stüdyonun **açık** bir türü olmalı. Değilse `CLASS_TYPE_NOT_FOUND` (başka stüdyo ya da yok) veya `CLASS_TYPE_CLOSED` döner.
- **İstisna:** güncellemede grubun zaten bağlı olduğu tür kapalıysa ve istek aynı id'yi gönderiyorsa kabul edilir. Formu açıp başka bir alanı değiştiren yönetici hata almamalı.
- `updateGroup`'taki önizleme ve "tarihten itibaren" mantığı türü etkilemez. Tür değişikliği anında ve bütün derslere uygulanır.

### Okuma uçlarına eklenecek alan

Aşağıdaki DTO'lara `classType: { id, name, color } | null` eklenir. Kapalı tür de döner, çünkü görünmeye devam etmesi gerekiyor:

- `schedule.js` → `SESSIONS_WITH_MY_STATUS` ve `toSessionDto`. Derslerim, telafi listesi ve ek dersler bunu kullanıyor.
- `adminSchedule.js` → Bugün listesi ve katılımcı listesinin ders bilgisi (`group_name`'in seçildiği sorgular).
- `adminGroups.js` → `GROUP_SELECT` (Gruplar listesi ve grup ayrıntısı).

Hepsi `LEFT JOIN class_types ct ON ct.id = g.class_type_id` ile yapılır.

## İstemci

### Ortak bileşen

`client/src/components/ClassTypeBadge.jsx`: `classType` null ise hiçbir şey çizmez. Değilse küçük renkli nokta ve adı çizer (`● Mat`). Renk `data-type-color` niteliğiyle CSS'ten gelir, satır içi stil kullanılmaz.

`ClassTypeFilter` (aynı klasör): verilen listedeki **farklı** türlerden düğmeler üretir (`[Tümü] [Reformer] [Mat]`). İkiden az tür varsa hiçbir şey çizmez. "Türsüz" bir tür sayılmaz ve ayrı bir düğmesi olmaz. Yani tek tür ve türsüz derslerden oluşan bir listede filtre görünmez (uygulayıcı kararı: filtre "türler arasında seçim" içindir, tek türde seçilecek bir şey yok). Türsüz öğeler sadece "Tümü" altında görünür. Seçim sayfada tutulur, saklanmaz. Düğme sırası türün `id` sırasıdır.

### Yönetici

- **Ayarlar → "Ders türleri" bölümü** (`ClassTypesSection.jsx`): `BranchesSection` / `PackagesSection` düzeninde. Her işlem hemen kaydedilir. Satırda rozet, ad, "N grup" bilgisi ve Düzenle, Kapat/Aç düğmeleri bulunur. Formda ad kutusu ve 8 renkten oluşan bir seçici (radyo düğmeleri) var. Bölüm her iki üyelik modelinde de görünür. Sadece yöneticiye açıktır (Ayarlar zaten öyle).
- **Grup formu** (`GroupFormPage.jsx`) ve **ek ders formu** (`ExtraSessionForm.jsx`): "Tür" seçimi. Seçenekler "Türsüz" ve açık türler. Grubun mevcut türü kapalıysa o da "(kapalı)" ekiyle listede kalır. Stüdyonun hiç açık türü yoksa ve grubun türü de yoksa alan gösterilmez.
- **Gruplar listesi** (`GroupsPage.jsx`): her grupta rozet, üstte `ClassTypeFilter`.
- **Bugün** (`TodayPage.jsx`) ve **katılımcı listesi** (`SessionRosterPage.jsx`): grup adının yanında rozet. Eğitmen aynı ekranları kullandığı için o da görür.

### Üye

- **Telafi seçimi** (`MakeupPickerPage.jsx`): gün sekmelerinin üstünde `ClassTypeFilter` var. Filtre önce uygulanır. Gün sekmeleri sadece seçili türde dersi olan günleri gösterir. Filtre değişince seçili gün, filtrelenmiş listedeki ilk güne geçer. Satırda (`SessionOption`) grup adının yanında rozet bulunur. Paket modelindeki "Ek dersler" bölümü de `SessionOption` kullandığı için rozeti kendiliğinden alır.
- **Derslerim** (`MySessionsPage.jsx`): her ders kartında ve "Sıradaki ders" alanında rozet.
- Üye tarafında ayrıca "stüdyonun türü var mı" bilgisine gerek yok. Rozet ve filtre gelen derslerin `classType` alanından karar veriyor.

## Testler

- **Servis ve uç testleri:** tür açma, düzenleme, kapatma ve açma. Ad tekrarı (`"Mat"` / `"MAT"` / `"Mat "`, `"Işık"` / `"ışık"`), geçersiz renk, eğitmenin yazma uçlarına erişememesi (403) ama listeyi okuyabilmesi.
- **Grup ve ek ders:** türle açma, türü kaldırma (`null`), başka stüdyonun türüyle açma (`CLASS_TYPE_NOT_FOUND`), kapalı türle açma (`CLASS_TYPE_CLOSED`), kapalı türü olan grubu aynı id ile güncelleme (kabul).
- **Veri ayrımı:** `studioIsolation.test.js` yeni uçları ve `classTypeId` alanını başka stüdyonun id'leriyle dener.
- **Okuma:** üye ders listesi, Bugün ve Gruplar cevabında `classType` dolu ve null hâlleri.
- **Migration:** mevcut gruplar `class_type_id = NULL` ile kalır, migration boş ve dolu veritabanında çalışır.
- **Demo verisi** (`seedDev.js`): demo stüdyoya iki tür (ör. Reformer, Mat) eklenir ve bazı gruplara bağlanır. Böylece özellik demo'da görünür.

## Kapsam dışı

- Türe bağlı kurallar: "telafi sadece aynı türde", "paket sadece şu türde geçer", türe göre kapasite ya da süre varsayılanı.
- Tanıtım sitesi: "Dersler" bölümü `site.json`'dan gelmeye devam eder.
- Analiz ekranında türe göre kırılım.
- Müşteri ayrıntı sayfasında (yönetici) tür rozeti.
- Tür sırasını elle değiştirme. Sıra oluşturulma sırasıdır.
- Serbest renk kodu.

## Uygulayıcıya bırakılanlar

- 8 rengin kesin tonları (kontrast ölçütüyle).
- Rozetin ve filtre düğmelerinin tam görünümü. Mevcut etiketler (`Ek ders`, şube adı) ve gün sekmeleriyle uyumlu olmalı.
- Ayarlar sayfasında bölümün yeri. Önerim: Şubeler bölümünün hemen altı.
