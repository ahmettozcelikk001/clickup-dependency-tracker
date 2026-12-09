# ClickUp Bağımlılık Takipçisi

PO odaklı, **salt okunur (read-only)** ClickUp iterasyon bağımlılık takip ve bloker analiz uygulaması.

## Özellikler
- **Bağımlılık Haritası:** İterasyon içi ve dışı tüm task bağımlılıklarını etkileşimli akış grafiğinde gösterir, kritik yolu ve döngüsel bağımlılıkları tespit eder.
- **Bloker Tablosu:** Aciliyet ve zincir etkisine göre sıralanmış bloker/bloklanan görev görünümü.
- **Salt Okunur Proxy:** ClickUp API'ye yalnızca `GET` istekleri atar; görevlerde hiçbir değişiklik yapmaz.
- **Açık / Koyu Tema:** Poppins yazı tipi ve Heroicons ikonlarıyla modern arayüz.

## Yerel Çalıştırma

Node.js 18+ yeterlidir (harici bağımlılık yoktur):

```bash
npm start
```

Tarayıcıda `http://127.0.0.1:3456` adresini açın.

## Vercel ile Yayınlama

1. Bu repoyu GitHub'a yükleyin.
2. [vercel.com/new](https://vercel.com/new) sayfasından repoyu seçip **Deploy** butonuna tıklayın.
3. `public/` statik arayüz olarak, `api/[...path].js` ise ClickUp API proxy fonksiyonu olarak otomatik yayınlanır.
