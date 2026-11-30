# Ders Türleri: Uygulama Planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Yönetici ders türlerini (ad + 8 hazır renkten biri) tanımlar, gruplar ve ek dersler bir türe bağlanır, tür yönetici ve üye ekranlarında rozet ve filtre olarak görünür. Kurallar değişmez.

**Architecture:** Yeni `class_types` tablosu ve `groups.class_type_id` (birleşik yabancı anahtar, şube kalıbı). Dersin türü her zaman grubundan okunur. Sunucuda yeni bir servis (`adminClassTypes.js`) ve 5 uç var. Mevcut ders ve grup cevaplarına `classType` alanı ekleniyor. İstemcide ortak bir rozet ve filtre bileşeni, saf filtre fonksiyonları (`client/src/classTypes.js`), Ayarlar'da yeni bir bölüm ve beş ekranda rozet var.

**Tech Stack:** Express 5, PostgreSQL, `node:test`; React 19 + CSS modülleri.

**Spec:** `docs/superpowers/specs/2026-11-30-class-types-design.md`

**Dal ve PR:** tek dal `feat/class-types`, tek PR. İki commit durağı var: Task 2 sonu (sunucu) ve Task 5 sonu (istemci). Task 6 doğrulama ve README içindir.

**Pınar'ın yazacağı parçalar:** Task 2'de `resolveClassType` (~10 satır), Task 3'te `typesInList` (~8 satır). Plan bu yerlerde imzayı, testleri ve kuralları veriyor. Gövdeyi Pınar yazar. "Sen yaz" derse uygulayıcı yazar.

Tahmini toplam: ~9 saat.

## Global Constraints

- Renk anahtarları, tam olarak bu sırayla: `sage`, `rose`, `sky`, `sand`, `plum`, `teal`, `coral`, `slate`. Migration CHECK'i, sunucudaki `CLASS_TYPE_COLORS` ve istemcideki `CLASS_TYPE_COLORS` aynı listeyi kullanır.
- Tür adı: baştaki ve sondaki boşluk silinir, iç boşluklar teke indirilir (`trim().replace(/\s+/g, ' ')`). Uzunluk 2–40 karakter.
- Ad benzersizliği: `(studio_id, lower(translate(name, 'Iİ', 'ıi')))`. Kapalı türler de dahil.
- Hata kodları: `INVALID_CLASS_TYPE_NAME` (400), `INVALID_CLASS_TYPE_COLOR` (400), `CLASS_TYPE_NAME_TAKEN` (409), `CLASS_TYPE_NOT_FOUND` (404), `CLASS_TYPE_CLOSED` (400).
- `classType` DTO biçimi her yerde aynı: `{ id, name, color } | null`. Kapalı tür de döner.
- Rezervasyon, telafi, paket ve şube kuralları değişmez. `booking.js` ve `packageUsage.js` dosyalarına dokunulmaz.
- CSP değişmez. Rozet rengi `data-type-color` niteliği ve CSS'ten gelir, satır içi stil kullanılmaz.
- Tür tanımlamamış stüdyoda arayüzde tür izi görünmez.
- Arayüz metinleri Türkçe. Commit, push ve PR Pınar'da. Mesajlarda ve PR'da Claude adı ya da `Co-Authored-By` olmaz.

## Review Focus

1. **Kendi adını büyük/küçük harf değiştirerek kaydetmek** ("mat" → "Mat") başarılı olmalı, `CLASS_TYPE_NAME_TAKEN` dönmemeli → Task 1 testi `renaming a type to a different case of its own name succeeds`.
2. **Kapalı türü olan grubun başka bir alanını düzenlemek** hata vermemeli ve tür korunmalı → Task 2 testi `editing a group keeps its closed type`.
3. **`manage_groups` izni olmayan eğitmen** de Bugün ekranında rozeti görmeli → Task 2 testi `instructor today list carries classType`.
4. **Telafi seçiminde, seçili günde dersi olmayan bir türe geçmek:** seçili gün, filtrelenmiş listedeki ilk güne geçmeli, boş bir gün paneli kalmamalı → Task 3 testi `filtered days drop days without that type` ve Task 5'teki gün sıfırlama.
5. **Yazım farkıyla ad tekrarı** (`"Mat  Pilates"` ile `"mat pilates"`, `"Işık"` ile `"ışık"`) reddedilmeli → Task 1 testi `duplicate names are refused across case, Turkish I and spacing`.

---

### Task 1: Tablo, tür servisi ve uçlar (TDD), ~2,5 saat

**Files:**
- Create: `server/db/migrations/020_class_types.sql`
- Create: `server/src/services/adminClassTypes.js`
- Modify: `server/src/routes/admin.js` (yazma uçları, şubelerin altında), `server/src/routes/staff.js` (liste ucu, şube listesinin yanında), `server/src/routes/params.js` (`classTypeId`)
- Modify: `server/test/helpers.js` (`createClassType`)
- Test: `server/test/adminClassTypes.test.js`, `server/test/studioIsolation.test.js`

**Interfaces:**
- Produces:
  - `CLASS_TYPE_COLORS: string[]` (servisten dışa açılır)
  - `listClassTypes(actor, { db }) → Promise<Array<{ id, name, color, isActive, groupCount }>>`. Sıra `id`. `groupCount`: türe bağlı **açık** grup sayısı (`is_active`, regular ve extra).
  - `createClassType(admin, { name, color }, { db }) → Promise<{ classTypeId: number }>`
  - `updateClassType(admin, classTypeId, { name, color }, { db }) → Promise<ClassTypeListItem>`
  - `closeClassType(admin, id, { db })`, `reopenClassType(admin, id, { db }) → Promise<void>`
  - `classTypeDto(row) → { id, name, color } | null`: `row.class_type_id`, `row.class_type_name` ve `row.class_type_color` sütunlarından okur. Task 2 kullanır.
  - SQL'de kullanılacak sütun adları: `ct.id AS class_type_id, ct.name AS class_type_name, ct.color AS class_type_color`
  - Test yardımcısı: `createClassType(studioId, { name = 'Reformer', color = 'sage', isActive = true } = {}) → Promise<number>`
  - Uçlar: `GET /api/admin/class-types` (`can(null)`) → `{ classTypes }`. `POST` → 201 `{ classTypeId }`. `PUT /:id` → `{ classType }`. `POST /:id/close` ve `/:id/reopen` → `{ classTypes }`.

- [ ] **Step 1: Migration'ı yaz.** Tablo, index ve `groups.class_type_id` ile `groups_class_type_same_studio` kısıtı spec'teki "Veri modeli" bölümünde birebir yazılı. CHECK listesi Global Constraints'teki 8 anahtar. Dosyanın başına spec'e işaret eden bir yorum koy (014'teki gibi).

- [ ] **Step 2: Başarısız testleri yaz** (`adminClassTypes.test.js`, düzen `adminPackages.test.js` gibi: `useServer`, `resetDb`, `clientFor(await createAdmin(studio))`):
  - `creates, lists, updates a class type`: `{ name: '  Mat   Pilates ', color: 'sage' }` gönderilince 201 döner. Liste `[{ id, name: 'Mat Pilates', color: 'sage', isActive: true, groupCount: 0 }]` olur. PUT ile renk `rose` olunca cevap `classType.color === 'rose'`.
  - `validation codes`: `'A'` ve 41 karakterlik ad → `INVALID_CLASS_TYPE_NAME`. `color: 'red'` ve renk yok → `INVALID_CLASS_TYPE_COLOR`.
  - `duplicate names are refused across case, Turkish I and spacing`: `Mat Pilates` varken `mat  pilates` 409 `CLASS_TYPE_NAME_TAKEN` döner. `Işık` varken `ışık` 409 döner. Kapalı bir türün adı da 409 döner.
  - `renaming a type to a different case of its own name succeeds`: `mat` → PUT `Mat` 200 döner.
  - `close and reopen`: close sonrası listede `isActive: false`, reopen sonrası `true`. Açık grubu olan tür de kapatılabilir (200).
  - `groupCount counts open groups only`: biri kapalı iki grup bağlıyken `groupCount: 1`.
  - `instructor can list but not write`: `createInstructor` ile GET 200. POST, PUT, close ve reopen 403 döner.
  - `every colour key is accepted by the database`: `CLASS_TYPE_COLORS` içindeki her anahtarla oluşturma 201 döner. Listenin uzunluğu 8.

- [ ] **Step 3: Testleri çalıştır, kırıldığını gör.**
  Run: `cd server && npm test -- --test-name-pattern="class type"`
  Expected: FAIL (uçlar yok, 404).

- [ ] **Step 4: Servisi ve uçları yaz.** `adminBranches.js` kalıbında: `validate`, `nameSafe` (23505 → `CLASS_TYPE_NAME_TAKEN`) ve `setActive`. Başka stüdyonun ya da olmayan bir id için `CLASS_TYPE_NOT_FOUND` döner (`WHERE id = $1 AND studio_id = $2`, satır yoksa). Route gövdeleri şube uçlarıyla aynı biçimde. `params.js`'e `classTypeId = (req) => parseId(req.params.id, 'CLASS_TYPE_NOT_FOUND', 'Ders türü bulunamadı.')` eklenir.

- [ ] **Step 5: Veri ayrımı testini genişlet.** `studioIsolation.test.js` içinde `buildStudio` B stüdyosuna `B-GIZLI` adlı bir tür ekler. A'nın yöneticisi B'nin tür id'siyle PUT, close ve reopen yaptığında alacağı cevap, var olmayan bir id'ye verilen cevapla birebir aynı olmalı. A'nın GET cevabında da `B-GIZLI` geçmemeli. Dosyadaki mevcut karşılaştırma yardımcısını kullan.

- [ ] **Step 6: Testleri çalıştır.**
  Run: `cd server && npm test`
  Expected: hepsi PASS.

---

### Task 2: Grup ve ek derste tür, cevaplarda `classType`, demo verisi (TDD), ~2 saat

**Files:**
- Modify: `server/src/services/adminClassTypes.js` (`resolveClassType`, **Pınar yazar**)
- Modify: `server/src/routes/params.js` (`groupInput`'a `classTypeId`), `server/src/routes/staff.js:84-86` (ek ders gövdesine `classTypeId`)
- Modify: `server/src/services/adminGroups.js` (`createGroup`, `updateGroup`, `GROUP_SELECT` ve DTO'su)
- Modify: `server/src/services/adminExtraSessions.js` (`createExtraSession`)
- Modify: `server/src/services/schedule.js` (`SESSIONS_WITH_MY_STATUS`, `toSessionDto`)
- Modify: `server/src/services/adminSchedule.js` (Bugün sorgusu ~satır 34 ve DTO'su ~54, katılımcı listesi sorgusu ~155 ve DTO'su ~221)
- Modify: `server/src/scripts/seedDev.js`
- Test: `server/test/classTypeGroups.test.js`

**Interfaces:**
- Consumes: Task 1'den `classTypeDto`, sütun adları ve `createClassType` yardımcısı.
- Produces:
  - `resolveClassType(studioId, classTypeId, db, { currentId = null } = {}) → Promise<number | null>`
  - Grup cevaplarında (`GET /api/admin/groups`, `/groups/:id`), Bugün ve katılımcı listesi ders cevaplarında ve üye ders cevaplarında (`/api/sessions` ve diğer `toSessionDto` kullananlar): `classType: { id, name, color } | null`.

- [ ] **Step 1: Başarısız testleri yaz** (`classTypeGroups.test.js`):
  - `creates a group with a class type and lists it`: `POST /api/admin/groups` `classTypeId` ile. `GET /api/admin/groups` cevabında o grubun `classType` alanı `{ id, name: 'Reformer', color: 'sage' }`.
  - `group without classTypeId stays untyped`: alan gönderilmezse `classType: null`.
  - `classTypeId null removes the type`: PUT `{ ...form, classTypeId: null }` → `classType: null`.
  - `PUT without classTypeId keeps the type`: alan hiç gönderilmezse tür değişmez.
  - `another studio's type is refused`: 404 `CLASS_TYPE_NOT_FOUND`. `classTypeId: 'x'` ve `-1` de 404 döner.
  - `a closed type cannot be chosen`: 400 `CLASS_TYPE_CLOSED`.
  - `editing a group keeps its closed type`: tür kapatıldıktan sonra aynı `classTypeId` ile kapasite değiştiren PUT 200 döner, `classType.id` aynı kalır.
  - `extra session takes a class type`: `POST /api/admin/extra-sessions` `classTypeId` ile. Üyenin `/api/sessions` (telafi listesi) cevabında o dersin `classType.name` alanı doğru.
  - `instructor today list carries classType`: `manage_groups` izni olmayan, gruba atanmış eğitmenin `GET /api/admin/today` cevabında `classType` dolu.
  - `member sessions carry classType or null`: türlü ve türsüz iki grubun dersleri üye listesinde sırasıyla nesne ve `null` döner.

- [ ] **Step 2: Testleri çalıştır, kırıldığını gör.**
  Run: `cd server && npm test -- --test-name-pattern="class type|classType"`
  Expected: FAIL.

- [ ] **Step 3: `resolveClassType` (Pınar yazar).** Kurallar sırayla:
  1. `undefined` → `currentId` (oluşturmada `null`)
  2. `null` → `null`
  3. Pozitif güvenli tamsayı değilse → `CLASS_TYPE_NOT_FOUND`
  4. `classTypeId === currentId` → `currentId` (tür kapalı olsa bile)
  5. Aynı stüdyoda yoksa → `CLASS_TYPE_NOT_FOUND`, kapalıysa → `CLASS_TYPE_CLOSED`, değilse → id

  Örnek kalıp: `adminGroups.js` içindeki `resolveBranch` ve `adminBranches.js` içindeki `findOpenBranch`.

- [ ] **Step 4: Bağla.**
  - `createGroup` ve `createExtraSession`: transaction içinde `resolveClassType(actor.studio_id, input.classTypeId, client)`, sonuç INSERT'e girer.
  - `updateGroup`: `{ currentId: current.class_type_id }` ile çağrılır, sonuç UPDATE'e girer. Önizleme (`preview`) cevabı türü dikkate almaz. `current`'ı okuyan sorguya `g.class_type_id` eklenir.
  - Okuma sorgularına `LEFT JOIN class_types ct ON ct.id = g.class_type_id` ve üç sütun eklenir. DTO'lar `classType: classTypeDto(row)` alır.

- [ ] **Step 5: Demo verisi.** `seedDev.js` demo stüdyoya `Reformer` (`sage`) ve `Mat` (`rose`) türlerini ekler. Grupların yarısı Reformer, biri Mat olur, en az biri türsüz kalır. Böylece demo'da filtre ve rozet görünür, türsüz durum da denenebilir.

- [ ] **Step 6: Bütün testleri çalıştır.**
  Run: `cd server && npm test`
  Expected: hepsi PASS (mevcut grup, telafi ve izolasyon testleri dahil).

- [ ] **Step 7: Commit durağı 1 (Pınar).**
  ```bash
  git checkout -b feat/class-types
  ```
  ```bash
  git add server docs/superpowers/specs/2026-11-30-class-types-design.md docs/superpowers/plans/2026-11-30-class-types.md
  ```
  ```bash
  git commit -m "feat(server): class types for groups and extra sessions"
  ```

---

### Task 3: İstemci ortak parçaları: renkler, filtre fonksiyonları, rozet ve filtre (TDD), ~1 saat

**Files:**
- Create: `client/src/classTypes.js`
- Create: `client/src/components/ClassTypeBadge.jsx`, `client/src/components/ClassTypeFilter.jsx`, `client/src/components/ClassType.module.css`
- Test: `server/test/classTypesClient.test.js` (istemcide test çalıştırıcı yok, `phoneInput.test.js` gibi)

**Interfaces:**
- Produces:
  - `CLASS_TYPE_COLORS: string[]` (sunucudakiyle aynı)
  - `CLASS_TYPE_COLOR_LABELS: Record<string, string>`: seçici için erişilebilir adlar. `sage: 'Adaçayı'`, `rose: 'Gül'`, `sky: 'Gök'`, `sand: 'Kum'`, `plum: 'Erik'`, `teal: 'Camgöbeği'`, `coral: 'Mercan'`, `slate: 'Arduvaz'`.
  - `typesInList(items) → Array<{ id, name, color }>`: `item.classType` dolu olanlardan, id'ye göre tekil ve id sırasında (**Pınar yazar**)
  - `filterByType(items, typeId) → items`: `typeId === null` ise hepsi, değilse `item.classType?.id === typeId` olanlar
  - `<ClassTypeBadge classType />`: null ise `null` döner. Değilse `<span className={styles.badge} data-type-color={color}><span className={styles.dot} aria-hidden="true" />{name}</span>`.
  - `<ClassTypeFilter items value onChange />`: `typesInList(items).length < 2` ise `null` döner. Değilse "Tümü" ve tür düğmeleri. `value: number | null`, düğmelerde `aria-pressed`.

- [ ] **Step 1: Başarısız testleri yaz:**
  - `colour keys match the server`: istemci listesi, `server/src/services/adminClassTypes.js` içindeki `CLASS_TYPE_COLORS` ile `deepEqual`. Her anahtarın bir etiketi var.
  - `typesInList returns distinct types in id order`: `[{classType:{id:3,…}}, {classType:null}, {classType:{id:1,…}}, {classType:{id:3,…}}]` → id'ler `[1, 3]`.
  - `typesInList ignores untyped items`: hepsi null olan listede `[]`.
  - `filterByType with null returns everything`: aynı dizi uzunluğu.
  - `filtered days drop days without that type`: iki günlük listede sadece ikinci günde Mat varsa, `filterByType(list, matId)` ile elde edilen tarih kümesi sadece ikinci günü içerir.

- [ ] **Step 2: Çalıştır, kırıldığını gör.**
  Run: `cd server && npm test -- --test-name-pattern="typesInList|filterByType|colour keys"`
  Expected: FAIL.

- [ ] **Step 3: `classTypes.js`'i yaz** (`typesInList` gövdesini Pınar yazar), sonra iki bileşeni ve CSS'i yaz. CSS: `[data-type-color='sage'] { --type-color: … }` gibi 8 kural. Nokta `background: var(--type-color)` alır, yazı rengi temanın metin rengidir. Böylece yazı kontrastı renkten bağımsız kalır. Spec'in "yazı her renkte 4.5:1" ölçütü bu yolla karşılanır. Rozetin zemini `--type-color`'ın açık bir tonu olabilir. O zaman metin kontrastını her ton için kontrol et. Filtre düğmeleri gün sekmelerinin (`MakeupPickerPage.module.css` `.dayChip`) görünümüne yakın olmalı.

- [ ] **Step 4: Çalıştır.**
  Run: `cd server && npm test -- --test-name-pattern="typesInList|filterByType|colour keys"`
  Expected: PASS.

---

### Task 4: Yönetici ekranları, ~2,5 saat

**Files:**
- Create: `client/src/admin/ClassTypesSection.jsx`
- Modify: `client/src/admin/SettingsPage.jsx` (bölüm, `BranchesSection`'ın hemen altında)
- Modify: `client/src/admin/GroupFormPage.jsx`, `client/src/admin/ExtraSessionForm.jsx` ("Tür" seçimi)
- Modify: `client/src/admin/GroupsPage.jsx` (rozet + `ClassTypeFilter`)
- Modify: `client/src/admin/TodayPage.jsx:261`, `client/src/admin/SessionRosterPage.jsx:138` (grup adının yanında rozet)

**Interfaces:**
- Consumes: Task 1 uçları, Task 2'deki `classType` alanları, Task 3 bileşenleri ve `CLASS_TYPE_COLORS` / `CLASS_TYPE_COLOR_LABELS`.

- [ ] **Step 1: `ClassTypesSection`.** `BranchesSection.jsx` / `PackagesSection.jsx` düzeninde: liste, düzenleme ve ekleme formu, `FIELD_FOR_CODE` (`INVALID_CLASS_TYPE_NAME` ve `CLASS_TYPE_NAME_TAKEN` → `name`, `INVALID_CLASS_TYPE_COLOR` → `color`). Satırda rozet, "N grup" (`groupCount`), Düzenle ve Kapat/Aç var. Renk seçici, `name="color"` olan 8 radyo düğmesinden oluşur. Her biri bir renk noktası, erişilebilir adı `CLASS_TYPE_COLOR_LABELS`'tan gelir. Yeni türün varsayılan rengi listede henüz kullanılmayan ilk anahtar, hepsi kullanıldıysa `sage`. Hiç tür yokken bölümde kısa bir açıklama ve "Tür ekle" düğmesi görünür.
- [ ] **Step 2: Formlar.** İki form da `GET /api/admin/class-types`'ı yükler. Seçenekler: "Türsüz" (`''`), açık türler, ve grubun mevcut türü kapalıysa `"<ad> (kapalı)"`. Gönderirken `classTypeId: value ? Number(value) : null`. Düzenlemede alan her zaman gönderilir. Açık tür yoksa ve grubun türü de yoksa alan gösterilmez, istekte `classTypeId` gönderilmez. `CLASS_TYPE_NOT_FOUND` ve `CLASS_TYPE_CLOSED` hataları alanın altında gösterilir.
- [ ] **Step 3: Listeler.** `GroupsPage`: grup adının yanında `<ClassTypeBadge>`, listenin üstünde `<ClassTypeFilter items={groups} …>`. Liste `filterByType` ile süzülür. `TodayPage` ve `SessionRosterPage`: grup adının yanında rozet.
- [ ] **Step 4: Tarayıcıda kontrol** (`preview_start`, demo stüdyo `http://demo.localhost:5173`, yönetici girişi):
  - Ayarlar'dan bir tür ekle, adını değiştir, kapat ve aç.
  - Bir grubun türünü değiştir.
  - Gruplar listesinde filtrenin çalıştığını gör.
  - Bugün ekranında rozetleri gör.
  - Konsolda CSP ya da başka bir hata olmamalı (`read_console_messages`).

---

### Task 5: Üye ekranları, ~1 saat

**Files:**
- Modify: `client/src/pages/MakeupPickerPage.jsx` (filtre ve `SessionOption`'da rozet)
- Modify: `client/src/pages/MySessionsPage.jsx` (ders kartları ve "Sıradaki ders" alanı, ~satır 257 ve 368 çevresi)

**Interfaces:**
- Consumes: Task 2'deki `session.classType`, Task 3'teki `ClassTypeFilter`, `ClassTypeBadge` ve `filterByType`.

- [ ] **Step 1: Telafi seçimi.**
  - `typeFilter` state'i eklenir (`null` başlar). `<ClassTypeFilter items={sessions} …>` gün sekmelerinin üstünde durur.
  - `dates` ve `daySessions`, `filterByType(sessions, typeFilter)` üzerinden hesaplanır.
  - Filtre değişince `selectedDate` filtrelenmiş listenin ilk gününe, `pendingId` de `null`'a döner.
  - `SessionOption` içinde grup adının yanında `<ClassTypeBadge classType={session.classType} />` gösterilir. Bu, paket modelindeki "Ek dersler" listesine de kendiliğinden yansır.
- [ ] **Step 2: Derslerim.** Ders kartlarında ve "Sıradaki ders" alanında rozet gösterilir. Türsüz derste hiçbir şey görünmez.
- [ ] **Step 3: Tarayıcıda kontrol** (demo üye girişi, mobil görünüm `resize_window` `mobile`):
  - Telafi seçiminde filtreyle tür değiştir, gün sekmelerinin güncellendiğini gör.
  - Derslerim'de rozetleri gör.
  - Türü olmayan bir stüdyoda (demo dışı ya da türleri kapat ve gruplardan kaldır) hiçbir tür izi görünmemeli.
- [ ] **Step 4: İstemci derlemesi.**
  Run: `cd client && npm run build`
  Expected: hatasız biter.
- [ ] **Step 5: Commit durağı 2 (Pınar).**
  ```bash
  git add client server/test/classTypesClient.test.js
  ```
  ```bash
  git commit -m "feat(client): class type badges, filters and settings section"
  ```

---

### Task 6: README ve son doğrulama, ~0,5 saat

**Files:**
- Modify: `README.md` (yönetici özellik listesine "Class types" maddesi: etiket, renk, filtre, kurallara etki etmediği. "Key design decisions" bölümüne tek satır: türün gruptan okunması ve kural olmaması)

- [ ] **Step 1: README'yi güncelle.**
- [ ] **Step 2: Tüm testler ve derleme.**
  Run: `cd server && npm test` ve `cd client && npm run build`
  Expected: hepsi PASS, derleme hatasız.
- [ ] **Step 3: Commit ve PR (Pınar).**
  ```bash
  git add README.md
  ```
  ```bash
  git commit -m "docs: class types in README"
  ```
  ```bash
  git push -u origin feat/class-types
  ```
  PR'ı GitHub'dan aç. Açıklamada Claude adı geçmesin.
