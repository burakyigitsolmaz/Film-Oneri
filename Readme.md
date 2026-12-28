# Film Öneri Sistemi (Hibrit Derin Öğrenme + Flask Arayüzü)

Bu proje, **GroupLens MovieLens 25M** veri seti ve `all-MiniLM-L6-v2` metin gömmeleri (embeddings) kullanılarak eğitilmiş bir hibrit film öneri modelini, yerel bir **Flask** web arayüzü üzerinden kullanmak için geliştirilmiştir. 8 epoch eğittim, koyduğum erken durdurmayla en düşük doğrulama hatasını veren 4. epoch'u kullandım. Ondan sonra overfitting başlıyor, o yüzden 4. epoch'un ağırlıklarını aldım.

![Eğitim Eğrisi](egitim_egrisi.png)


## Nasıl Çalışıyor?

1. **Veri Kaynağı:** Eğitim aşamasında [GroupLens MovieLens 25M](https://files.grouplens.org/datasets/movielens/ml-25m.zip) veri seti (`ratings.csv`, `movies.csv`, `tags.csv`) kullanılmıştır.
2. **Model Eğitimi (`egitim/film_oneri_sistemi.ipynb`):**
   * Film başlığı, türleri ve etiketlerinden oluşan metinler, hazır (donuk/frozen) `all-MiniLM-L6-v2` modeliyle 384 boyutlu vektörlere dönüştürülür.
   * PyTorch tabanlı `HybridRecommender` modeli kullanıcı ve film gömmelerini, metin projeksiyonunu ve çok katmanlı algılayıcıyı (MLP) birleştirerek eğitilir.
   * Eğitim sonunda film gömmeleri, başlıklar, türler ve popülerlik verileri `arayuz_verisi.pt` dosyasına aktarılır.
3. **Web Arayüzü (`app.py`):**
   * `arayuz_verisi.pt` dosyasını yükler ve vektörleri normalize eder.
   * Seçilen filmlerin vektör ortalaması ile diğer filmler arasında **kosinüs benzerliği** (`@`) hesaplayarak öneri üretir.

## Klasör Yapısı (`FilmOneriWeb`)

```text
FilmOneriWeb/
├── egitim/
│   └── film_oneri_sistemi.ipynb# Colab eğitim ve veri dışa aktarma notebook'u
├── static/                     # Statik arayüz dosyaları
├── templates/                  # HTML şablonları
├── .gitignore                  # Git hariç tutma kuralları
├── app.py                      # Flask web uygulaması ve benzerlik API'si
├── arayuz_verisi.pt            # Eğitim çıktısı (film vektörleri, başlıklar, türler, popülerlik)
├── baslat.bat                  # Windows başlatma betiği
└── Readme.md                   # Proje dokümantasyonu
```

## Kurulum ve Çalıştırma

`arayuz_verisi.pt` dosyasının `app.py` ile aynı klasörde (`FilmOneriWeb/`) bulunduğundan emin olun.

### 1. Sanal Ortam ve Paketler

Komut satırında (`cmd`) `FilmOneriWeb` klasörüne girip sanal ortamı oluşturun ve gerekli paketleri (`flask`, `numpy` ve CPU `torch`) kurun:

```bash
python -m venv .venv
.venv\Scripts\activate
pip install flask numpy torch --index-url https://download.pytorch.org/whl/cpu
```

### 2. Uygulamayı Başlatma

Kurulum tamamlandıktan sonra `baslat.bat` dosyasını çalıştırın veya doğrudan şu komutu girin:

```bash
.venv\Scripts\python.exe app.py
```

Ardından tarayıcıda şu adresi açın:

* `http://127.0.0.1:5000`
