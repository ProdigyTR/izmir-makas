# İzmir Makas

İzmir'in gerçek otoyollarında ve geniş caddelerinde, tarayıcıda oynanan çok oyunculu trafik ve yarış oyunu. Görüntü motoru yalnızca Three.js'tir. Araçlar, kokpitler, binalar, yollar ve sesler hazır model ya da ses dosyası kullanılmadan kodla üretilir.

## Kendi bilgisayarında çalıştır

Node.js 20 ya da üstü gerekir.

```
npm install
npm start
```

Tarayıcıda `http://localhost:8080` adresini aç. Aynı ağdaki arkadaşların `http://BİLGİSAYARIN_IP_ADRESİ:8080` ile girer. Windows güvenlik duvarı sorarsa izin ver.

## Sunucuya kur

Sunucuya şu dosya ve klasörleri kopyala: `server`, `shared`, `public`, `package.json`, `package-lock.json`. `tools`, `tests`, `node_modules` ve `data` gerekmez (`tools/cache` haritayı yeniden üretmek için indirilen ham veridir, yaklaşık 70 MB, kopyalama).

```
npm ci --omit=dev
PORT=8080 node server/index.mjs
```

Docker ile:

```
docker build -t izmir-makas .
docker run -d --name izmir-makas -p 8080:8080 -v izmir-makas-data:/app/data --restart unless-stopped izmir-makas
```

Tek bir Node süreci yeterlidir. Oyun durumu bellekte tutulduğu için birden fazla kopyayı yük dengeleyici arkasında çalıştırma: oyuncular farklı trafiklere düşer. İnternet sitesi barındırma paketleri (yalnızca dosya yüklenen türden) yetmez, Node.js çalıştırabilen bir sunucu gerekir.

### Alan adı ve HTTPS (Nginx)

WebSocket başlıklarının geçmesi şarttır:

```
server {
  listen 443 ssl;
  server_name oyun.ornek.com;
  # ssl_certificate ve ssl_certificate_key satırların
  location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_read_timeout 120s;
  }
}
```

### Sürekli çalışsın (systemd)

```
[Unit]
Description=Izmir Makas
After=network.target
[Service]
WorkingDirectory=/opt/izmir-makas
ExecStart=/usr/bin/node server/index.mjs
Environment=PORT=8080
Restart=always
User=www-data
[Install]
WantedBy=multi-user.target
```

`data` klasörüne bu kullanıcının yazabilmesi gerekir.

### Ayarlar (ortam değişkenleri)

| Değişken | Varsayılan | Ne yapar |
|---|---|---|
| `PORT` | 8080 | Dinlenen kapı |
| `HOST` | 0.0.0.0 | Dinlenen adres |
| `MAX_PLAYERS` | 60 | En fazla oyuncu |
| `TRAFFIC` | 1 | Başlangıç trafik yoğunluğu (0 boş, 1 normal, 2 çılgın). Sunucu yetişemezse araç sayısı kendiliğinden azalır |
| `DATA_DIR` | `./data` | Rekorların saklandığı klasör |

`/health` adresi sunucunun ayakta olduğunu, oyuncu sayısını ve tik süresini gösterir. Tik süresi 50 ms'ye yaklaşıyorsa sunucu yetişemiyor demektir.

## Oynanış

- **Serbest sürüş:** Yola çık, `M` ile haritayı aç, bir yere tıkla ve süreyi başlat. Trafiğin arasından en hızlı şekilde git. 1,5 km'den uzun yolların en iyi süreleri saklanır.
- **Makas puanı:** Araçların yakınından hızlı geçtikçe puan ve nitro kazanırsın. Art arda yaparsan çarpan büyür, çarparsan sıfırlanır.
- **Yarış:** Körfez Turu (19 km, şehir içi sahil), Çevre Yolu Fırtınası (33 km, otoyol ve tüneller), Karaburun Virajları (19 km, iki yönlü dağ yolu). Lobiye gir, istersen yapay zekâ rakip ekle, herkes hazır olunca başlar. Yarış boyunca sıralama ve aradaki mesafe canlı görünür. Yarış sürerken araç değiştirilemez. `P` ile açılan mola ekranından yarıştan çıkabilirsin. Bağlantın koparsa 25 saniye içinde kaldığın yere dönersin. İlk oyuncu bitirdikten 5 dakika sonra (yalnızca yapay zekâ bitirdiyse 15 dakika) yarış kapanır, son 5 dakikada kalan süre ekranda görünür.
- **Araçlar:** 18 araç, 1970'lerin sedanından 1500 beygirlik hiper otomobile. Önden, arkadan ve dört çeker. Hepsi baştan açık.
- **Hız radarları:** Yollarda 16 radar var. Altından geçerken hızın ölçülür, her radarın ilk 10'u Rekorlar sayfasında durur.
- **Hava ve saat:** Gün, yaklaşık 30 dakikada döner. Yağmur bütün oyuncularda aynı anda başlar. Islak yolda tutunma azalır, trafik de yavaşlar. İkisini de kendi ekranında Ayarlar bölümünden sabitleyebilirsin.
- **Simge yapılar:** Saat Kulesi, Asansör, körfez vapurları ve gerçek yerlerindeki rüzgâr türbinleri.

### Tuşlar

| Tuş | İş |
|---|---|
| Fare | Direksiyon. Sol tuş gaz, sağ tuş fren, orta tuş el freni, yan tuş nitro |
| `W A S D` ya da oklar | Gaz, fren, direksiyon |
| `Boşluk` / `Shift` | El freni / nitro |
| `C` / `B` | Kamera değiştir (dış, uzak, kaput, kokpit, tampon) / arkaya bak |
| `Q` `E` | Vites düşür, yükselt (düz vites açıkken) |
| `R` / `T` | Birkaç metre geriden yola geri koy / U dönüşü |
| `M` / `Y` / `P` | Harita / yarışlar / mola |
| `H` / `L` / `Enter` | Korna ve selektör (öndeki sürücü uygunsa sağa çekilir, basılı tutarsan sıradakiler de) / farlar / sohbet |
| `F` | Direksiyonu fare ile klavye arasında değiştir |

Oyun kolu ve dokunmatik ekran da çalışır.

## Bilmen gerekenler

- **Harita:** Yollar OpenStreetMap'ten gelir (© OpenStreetMap katkıcıları, ODbL). Bu ibare haritada görünür, kaldırma. Yükseklik verisi AWS Terrain Tiles (Mapzen; SRTM ve diğer açık kaynaklar) karolarındandır. Otoyollar, devlet yolları ve geniş caddeler vardır, dar ara sokaklar yoktur.
- **Araçlar:** Uzunluk, genişlik, yükseklik ve dingil mesafesi gerçek ölçülerdir. Gövde ve kokpitler gerçek araçlara bakılarak kodla modellenmiştir: tanınır biçimde benzerler, ama fabrika modelinin birebir taraması değildir.
- **Marka adları:** Oyunda gerçek marka ve model adları geçer. Arkadaşlarla oynamak için sorun çıkarmaz, ama oyunu ticari olarak yayınlayacaksan marka sahiplerinden izin almalı ya da adları `shared/cars.js` içinde değiştirmelisin.
- **Performans:** Tümleşik ekran kartında 1280x720 hedeflenmiştir. Kare hızı düşerse oyun çözünürlüğü kendiliğinden azaltır. Ayarlar bölümünden görüntü kalitesini de düşürebilirsin.

## Geliştirme

- `npm test` fizik ve trafik testlerini çalıştırır (Node 22 ya da üstü).
- `node tools/overlap.mjs` trafik araçlarının iç içe geçtiği anları sayar, `node tools/flow.mjs` trafiğin ortalama hızını ölçer.
- `node tools/botrace.mjs [yarış] [araçlar] [sn]` rakip sürücüleri trafikte yarıştırıp ortalama hızlarını yazar, `node tools/botlap.mjs` onların başka araçlara değdiği anları sayar.
- `node tools/blocked.mjs` savrulan araçların şeridine dönmesini ve dar yolda duran bir oyuncunun çevresinden geçişi dener.
- `node tools/load.mjs [oyuncu] [sn] [port]` çalışan bir sunucuya sahte oyuncular bağlayıp adım süresini ölçer (50 ms'nin altında kalmalı). Sunucunu yayına almadan önce bir kez denemek iyi olur.
- `node tools/drive.mjs 140 golf` yarış rotalarını tarayıcısız sürüp bariyere takılan yerleri listeler. `spots` eklenirse bütün duraklar arası rotaları dener.
- `node tools/density.mjs 130` oyuncunun önündeki trafik yoğunluğunu ölçer.
- `npm run build-map` yol verisini `tools/cache` içindeki ham OSM dosyalarından yeniden üretir.
