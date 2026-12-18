# Boş Tuval — AI-native web sayfası

> YZM301 isteğe bağlı bonus ödevi · Kısım 2 · Bireysel

Sayfa **bomboş** açılır. Ne istediğini yazarsın (ya da söylersin), yapay zekâ bir **kutu (widget)** önerir, **"Saklayayım mı?"** diye sorar, evet dersen kutu tuvale sabitlenir. Sonra kutuyu sürükler, boyutlandırır, yeni bir istekle iyileştirir ya da silersin. Zamanla boş tuval sana özel bir sayfaya dönüşür.

| | |
|---|---|
| **Canlı link** | https://eceyologlu2003-bot.github.io/bos-tuval/ |
| **Demo videosu (YouTube, liste dışı)** | https://youtu.be/rg9sdUwCtL0 |
| **Öğrenci** | Ece Yoloğlu · 241478071 |

## Ekran görüntüleri

| Boş tuval | Dolu tuval (5 kutu) |
|---|---|
| ![Boş tuval](docs/01-bos-tuval.png) | ![Dolu tuval](docs/02-dolu-tuval.png) |

## Özellikler (Z1–Z9)

| # | Özellik | Nasıl karşılandı |
|---|---|---|
| Z1 | Giriş | Kullanıcı adı ile yerel oturum (`js/auth.js`). Her kullanıcının tuvali kendi `localStorage` anahtarında durur; başkası göremez. |
| Z2 | Boş tuval | İlk girişte tuvalde hiç kutu yok; yalnızca örnek istek önerileri görünür. |
| Z3 | Niyetten kutu | Alt çubuğa yazılan (ya da 🎤 ile söylenen, Web Speech API) istek kutu tanımına çevrilir. |
| Z4 | "Saklayayım mı?" | Kutu önce önizleme olarak gelir; **Evet** kaydeder, **Hayır** (ya da Esc) kaybeder. |
| Z5 | Pin, taşı, boyutlandır | Kutu 6 sütunlu ızgaraya oturur; başlığından sürüklenir, sağ-alt köşeden boyutlanır. Çakışma olursa en yakın boş yere gider; yer yoksa büyütme reddedilir. |
| Z6 | Düzenle, sil | ✎ ile kutu seçilir, yeni istek onu iyileştirir ("geri sayıma ilerleme çubuğu ekle", "büyüt"). ✕ siler. |
| Z7 | Kalıcılık | Konum ve boyut `localStorage`'da; yenileme ve tekrar girişte aynen gelir. |
| Z8 | Canlı yayın | Statik site: GitHub Pages ya da Vercel. |
| Z9 | Güvenli hata yönetimi | Her hata Türkçe, anlaşılır bir mesaja çevrilir; sayfa çökmez (aşağıya bak). |

## Mimari

```
kullanıcı isteği ──► llm.js ──► Gemini (temperature 0, JSON modu)
                       │              │
                       │ anahtar yok  ▼
                       └──► localparser.js        JSON
                                      │
                                      ▼
                               schema.js  ← şemaya uymayan çıktı REDDEDİLİR
                                      │
                                      ▼
                            önizleme  ──Evet──► layout.js ──► store.js (localStorage)
                                      │                           │
                                      └──Hayır──► atılır          ▼
                                                            widgets.js çizer
```

**Kutu HTML değil JSON olarak tarif edilir.** Model serbest HTML/JS üretmez; yalnızca katalogdaki 7 bileşenden birini seçip parametrelerini doldurur ("decision, not generate"). Örnek:

```json
{ "action": "create",
  "box": { "type": "countdown", "title": "Final", "target": "2027-01-15T09:00", "w": 2, "h": 1 } }
```

Bileşenler: `note`, `todo`, `countdown`, `link`, `clock`, `weather`, `chart`. Hepsi DOM API ile (`textContent`) çizilir, `innerHTML` kullanılmaz; bilinmeyen alanlar atılır, `link.url` yalnızca `http(s)` olabilir. Bu yüzden XSS yüzeyi yoktur.

### Dosyalar

| Dosya | Görevi |
|---|---|
| `js/schema.js` | Kutu şeması ve doğrulama |
| `js/llm.js` | Gemini çağrısı, zaman aşımı, hata çevirisi |
| `js/localparser.js` | API anahtarı yokken kural tabanlı çözücü (TR/EN) |
| `js/layout.js` | Izgara yerleşimi, çakışma, boş yer bulma (saf fonksiyonlar) |
| `js/store.js`, `js/auth.js` | Kalıcılık ve oturum |
| `js/widgets.js` | 7 bileşenin çizimi |
| `js/app.js` | Arayüz akışı: giriş, önizleme, sürükle/boyutlandır |

### Hata yönetimi (Z9)

| Durum | Kullanıcı ne görür |
|---|---|
| API anahtarı yanlış (400/401/403) | "API anahtarı geçersiz ya da yetkisiz görünüyor." |
| Kota (429) | "İstek sınırına ulaşıldı. Bir dakika bekleyip tekrar dene." |
| Servis hatası (5xx) | "Yapay zekâ servisi şu an yanıt vermiyor." |
| Ağ yok | "Ağa bağlanılamadı." |
| 15 sn zaman aşımı | "Yapay zekâ zamanında yanıt vermedi." |
| Bozuk JSON / şemaya uymayan çıktı | "Yapay zekâ bozuk/geçersiz bir kutu üretti. Tekrar dene." |
| Hava durumu servisi çöktü | Yalnızca o kutuda "Hava durumu alınamadı" |
| Bozuk `localStorage` verisi | Bozuk kayıt atlanır, tuval boş açılır |

## API anahtarı güvenliği

Bu bir statik site olduğu için anahtar **koda gömülmez ve repoya girmez**. Kullanıcı kendi Gemini anahtarını **Ayarlar** penceresinden girer; yalnızca o tarayıcının `localStorage`'ında durur ve sadece Google'a istek atarken kullanılır. Anahtar girilmezse **çevrimdışı mod** çalışır (temel Türkçe/İngilizce kalıplar). `.env` dosyaları `.gitignore`'dadır.

Ücretsiz anahtar: <https://aistudio.google.com/apikey>

## Çalıştırma

```bash
git clone <repo-url> && cd <repo>
npx serve .            # ya da: python3 -m http.server 8000
```

Tarayıcıda `http://localhost:3000` (ya da `:8000`) açılır. ES modülleri kullanıldığı için dosyayı çift tıklayıp açmak çalışmaz, küçük bir sunucu gerekir.

### Yayınlama

**GitHub Pages:** Repo → Settings → Pages → *Deploy from a branch* → `main` / `(root)` → Save. Birkaç dakika sonra `https://<kullanıcı>.github.io/<repo>/` hazır olur.

## Test (bu dersten artı puan)

```bash
npm test                                   # birim testleri, ağ gerekmez
LIVE=1 GEMINI_API_KEY=... npm test          # aynı golden set'i gerçek Gemini ile dener
npm i && npx playwright install chromium && npm run e2e   # tarayıcıda uçtan uca
```

- **Determinizm:** LLM çağrısı `temperature: 0`, model sabit (`gemini-2.5-flash`), sistem istemi ve şema sabit. Çevrimdışı çözücü zaten tamamen deterministik.
- **Golden set:** `tests/golden.json` — 10 niyet ve her birinin beklenen kutu türü/alanları, ayrıca 3 iyileştirme örneği. Her çıktı şemadan geçirilir ve `type` doğrulanır.
- **Şema ve hata testleri:** 11 kötü girdi (bilinmeyen tür, `javascript:` URL, geçersiz saat dilimi…) reddedilir; sahte `fetch` ile 429/500/403, ağ hatası, zaman aşımı, bozuk JSON, boş yanıt senaryoları denenir.
- **Uçtan uca (Playwright):** giriş → boş tuval → 6 kutu → "Hayır" → iyileştir → taşı → boyutlandır → sil → yenile → başka kullanıcı → bozuk depolama. Ekran görüntüleri `docs/` altına bu testten çıkar.

**Sonuçlar:** birim testleri **46/46 geçti**, uçtan uca **17/17 adım geçti**.
Canlı Gemini sonucu: Canlı Gemini testi çalıştırılmadı; yukarıdaki sonuçlar çevrimdışı çözücü ve sahte servis ile alındı. *(LIVE=1 ile çalıştırınca yaz)*.

> Not: ekran görüntüsü *karşılaştırma* testi (`toHaveScreenshot`) yapılmadı; saat ve geri sayım sürekli değiştiği için piksel karşılaştırması kararsız olurdu. Ekran görüntüleri belge amaçlıdır.

## Maliyet

Bir istek yaklaşık 500 giriş + 100 çıkış token'dır. Gemini Flash ücretsiz katmanında **0 ₺/$**. Ücretli katmanda güncel fiyat için <https://ai.google.dev/pricing> sayfasına bak.

## Bu projede yeni olan neler?

Sıfırdan yazıldı; önceki bir projeden devam edilmedi.

## Bilinen sınırlar

- Giriş yerel bir ayrımdır (parola yok): aynı tarayıcıyı kullanan biri başka bir kullanıcı adıyla girebilir. Gerçek kimlik doğrulama için Firebase/Supabase Auth gerekir.
- Çevrimdışı mod yalnızca temel kalıpları tanır; serbest konuşma için Gemini anahtarı gerekir.
- Ses girişi yalnızca Web Speech API destekleyen tarayıcılarda (Chrome, Edge, Safari) görünür.
