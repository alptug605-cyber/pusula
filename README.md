# Pusula

Windows için hızlı dosya bulucu: anlık dosya ve içerik araması, her yerden açılan hızlı menü (Ctrl + Space), disk haritası, Claude destekli asistan ve klasör düzenleyici.

## Kurulum

1. [Son sürümden](https://github.com/alptug605-cyber/pusula/releases/latest) `Pusula-Setup.exe` dosyasını indir ve çalıştır.
2. Windows uyarısı çıkarsa "Ek bilgi > Yine de çalıştır" de. Yönetici izni gerekmez.
3. Pusula Başlat menüsüne ve masaüstüne eklenir; Ctrl + Space ile hızlı menü açılır.

Kurulum istemeyenler için aynı sayfada taşınabilir `Pusula-Windows.zip` de var.

Güncellemeler Ayarlar > Güncelleme bölümünden denetlenir. Asistan ve düzenleyici için Ayarlar'a kendi Anthropic API anahtarını girmen gerekir.

## Geliştirme

```
npm install
npm start
node tools/release.js "Sürüm notu"
```
