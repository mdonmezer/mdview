# Kişisel BIST Charting Terminal

MacBook M2 üzerinde yerel çalışan ve aynı ağdaki (veya Tailscale üzerindeki) iPhone'dan da tam ekran uygulama (PWA) olarak kullanılabilen kişisel Borsa İstanbul teknik analiz terminali.

## Hızlı Başlangıç (MacBook M2)

```bash
chmod +x start.sh
./start.sh
```

* **MacBook:** `http://localhost:8000`
* **iPhone (aynı Wi-Fi):** Terminalde yazan `http://<Mac-IP>:8000` adresini Safari'de açın → **Paylaş → Ana Ekrana Ekle**.
* **iPhone (ev dışından / 4G-5G):** Mac ve iPhone'a ücretsiz **Tailscale** kurun; iPhone'dan `http://<Mac-Tailscale-IP>:8000` ile her yerden bağlanın.
* Favoriler, açık hisse/periyot, indikatör ayarları, şablonlar ve çizimler MacBook üzerindeki SQLite veritabanında (`data/bist.sqlite`) tutulur; **MacBook ve iPhone arasında otomatik senkronlanır**.

## Geliştirme Modu

```bash
# 1. Veri servisi
cd backend && ../.venv/bin/uvicorn app.main:app --reload --port 8000
# 2. Arayüz (HMR)
cd frontend && npm run dev
```
