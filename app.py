# -*- coding: utf-8 -*-
"""Film Öneri Sistemi - yerel web arayüzü (Flask).

Çalıştırma:
    .venv\\Scripts\\python.exe app.py
Ardından tarayıcıda: http://127.0.0.1:5000

Veri dosyası: arayuz_verisi.pt (bu dosyanın yanında olmalı)
"""

import os
import sys
import unicodedata

import numpy as np
from flask import Flask, jsonify, render_template, request

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_PATH = os.path.join(BASE_DIR, "arayuz_verisi.pt")

app = Flask(__name__)
app.json.ensure_ascii = False

STORE = {}
LOAD_ERROR = None


# ---------------------------------------------------------------------------
# Yardımcılar
# ---------------------------------------------------------------------------
def _normalize(text):
    """Arama için küçük harfe çevirir ve aksanları temizler."""
    text = unicodedata.normalize("NFKD", text)
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    return text.casefold().strip()


def load_data():
    """arayuz_verisi.pt dosyasını yükler; hata olursa LOAD_ERROR'a yazar."""
    global LOAD_ERROR
    STORE.clear()
    LOAD_ERROR = None

    if not os.path.exists(DATA_PATH):
        LOAD_ERROR = (
            "arayuz_verisi.pt bulunamadı. Dosyayı "
            f"'{BASE_DIR}' klasörüne kopyalayıp uygulamayı yeniden başlatın."
        )
        return

    try:
        import torch
    except ImportError:
        LOAD_ERROR = (
            "PyTorch yüklü değil. Kurulum: "
            "py -m pip install torch --index-url https://download.pytorch.org/whl/cpu"
        )
        return

    try:
        raw = torch.load(DATA_PATH, map_location="cpu", weights_only=False)
    except Exception as exc:  # noqa: BLE001
        LOAD_ERROR = f"arayuz_verisi.pt okunamadı (dosya bozuk olabilir): {exc}"
        return

    if not isinstance(raw, dict):
        LOAD_ERROR = "arayuz_verisi.pt beklenen biçimde değil (dictionary bulunamadı)."
        return

    missing = [k for k in ("titles", "genres", "pop", "vecs") if k not in raw]
    if missing:
        LOAD_ERROR = "arayuz_verisi.pt içinde eksik anahtar(lar): " + ", ".join(missing)
        return

    try:
        titles = [str(t) for t in raw["titles"]]
        genres_raw = ["" if g is None else str(g) for g in raw["genres"]]
        pop = np.asarray(raw["pop"], dtype=np.int64).reshape(-1)
        vecs = raw["vecs"]
        if hasattr(vecs, "detach"):
            vecs = vecs.detach().cpu().float().numpy()
        else:
            vecs = np.asarray(vecs, dtype=np.float32)
    except Exception as exc:  # noqa: BLE001
        LOAD_ERROR = f"arayuz_verisi.pt içeriği işlenemedi: {exc}"
        return

    if vecs.ndim != 2:
        LOAD_ERROR = "arayuz_verisi.pt içindeki 'vecs' 2 boyutlu bir tensör olmalı."
        return

    n = len(titles)
    if len(genres_raw) != n or len(pop) != n or vecs.shape[0] != n:
        LOAD_ERROR = (
            "Veri boyutları uyuşmuyor: "
            f"başlık {n}, tür {len(genres_raw)}, popülerlik {len(pop)}, vektör {vecs.shape[0]}."
        )
        return

    # Vektörleri float32'ye çevirip satır bazında normalize et (kosinüs benzerliği için).
    vecs = np.ascontiguousarray(vecs, dtype=np.float32)
    norms = np.linalg.norm(vecs, axis=1, keepdims=True)
    vecs = vecs / np.where(norms > 1e-12, norms, 1.0)

    genre_lists = [g.split("|") if g else [] for g in genres_raw]
    genre_names = sorted({g for lst in genre_lists for g in lst})
    genre_mask = {
        g: np.array([g in lst for lst in genre_lists], dtype=bool)
        for g in genre_names
    }
    search_keys = [_normalize(t) for t in titles]
    top_popular = [int(i) for i in np.argsort(-pop, kind="stable")[:12]]

    STORE.update(
        n=n,
        titles=titles,
        genres=genre_lists,
        pop=pop,
        vecs=vecs,
        genre_names=genre_names,
        genre_mask=genre_mask,
        search_keys=search_keys,
        top_popular=top_popular,
        max_pop=int(pop.max()) if n else 0,
    )


def item_payload(idx, score=None, score_type=None):
    """Bir filmi arayüze dönecek sözlüğe çevirir."""
    data = {
        "id": int(idx),
        "title": STORE["titles"][idx],
        "genres": list(STORE["genres"][idx]),
        "pop": int(STORE["pop"][idx]),
    }
    if score is not None:
        data["score"] = round(float(score), 4)
        data["score_type"] = score_type
    return data


def _data_error_response():
    return jsonify({"error": LOAD_ERROR or "Veri yüklenemedi."}), 503


# ---------------------------------------------------------------------------
# Sayfa ve API
# ---------------------------------------------------------------------------
@app.get("/")
def index():
    return render_template("index.html")


@app.get("/api/initial")
def api_initial():
    if LOAD_ERROR:
        return _data_error_response()
    return jsonify(
        {
            "movie_count": STORE["n"],
            "genre_count": len(STORE["genre_names"]),
            "genres": STORE["genre_names"],
            "popular": [item_payload(i) for i in STORE["top_popular"]],
            "max_pop": STORE["max_pop"],
        }
    )


@app.get("/api/search")
def api_search():
    if LOAD_ERROR:
        return _data_error_response()

    q = (request.args.get("q") or "").strip()
    try:
        limit = int(request.args.get("limit", 8))
    except (TypeError, ValueError):
        limit = 8
    limit = max(1, min(limit, 20))

    if not q:
        return jsonify({"query": q, "results": []})

    key = _normalize(q)
    if not key:
        return jsonify({"query": q, "results": []})

    pop = STORE["pop"]
    exact, starts, contains = [], [], []
    for i, title_key in enumerate(STORE["search_keys"]):
        if key not in title_key:
            continue
        if title_key == key:
            exact.append(i)
        elif title_key.startswith(key):
            starts.append(i)
        else:
            contains.append(i)

    by_pop = lambda lst: sorted(lst, key=lambda i: -int(pop[i]))  # noqa: E731
    ordered = (by_pop(exact) + by_pop(starts) + by_pop(contains))[:limit]

    return jsonify({"query": q, "results": [item_payload(i) for i in ordered]})


@app.post("/api/recommend")
def api_recommend():
    if LOAD_ERROR:
        return _data_error_response()

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        payload = {}

    n = STORE["n"]
    try:
        k = int(payload.get("k", 10))
    except (TypeError, ValueError):
        k = 10
    k = max(1, min(k, 30))

    raw_movies = payload.get("movies") or []
    if not isinstance(raw_movies, list):
        raw_movies = []
    selected = []
    for value in raw_movies:
        try:
            idx = int(value)
        except (TypeError, ValueError):
            continue
        if 0 <= idx < n and idx not in selected:
            selected.append(idx)

    raw_genre = payload.get("genre")
    genre = raw_genre.strip() if isinstance(raw_genre, str) and raw_genre.strip() else None
    if genre and genre not in STORE["genre_mask"]:
        return jsonify({"error": f"Bilinmeyen tür: {genre}"}), 400

    candidates = np.ones(n, dtype=bool)
    if genre:
        candidates &= STORE["genre_mask"][genre]

    # --- 1) Film seçildiyse: vektör ortalaması + kosinüs benzerliği ---
    if selected:
        candidates[selected] = False
        idxs = np.flatnonzero(candidates)
        if len(idxs) == 0:
            return jsonify({"error": "Seçiminize uygun film kalmadı."}), 404

        q_vec = STORE["vecs"][selected].mean(axis=0)
        q_norm = float(np.linalg.norm(q_vec))
        if q_norm > 1e-12:
            q_vec = q_vec / q_norm

        sims = STORE["vecs"] @ q_vec
        order = idxs[np.argsort(-sims[idxs], kind="stable")[:k]]
        items = [
            item_payload(int(i), score=float(sims[i]), score_type="similarity")
            for i in order
        ]
        selected_info = [item_payload(i) for i in selected]
        return jsonify(
            {
                "mode": "personalized",
                "selected": selected_info,
                "genre": genre,
                "k": k,
                "items": items,
                "message": f"{len(selected)} filme göre en benzer {len(items)} film",
            }
        )

    # --- 2) Soğuk başlangıç: seçim yok -> popülerlik ---
    idxs = np.flatnonzero(candidates)
    if len(idxs) == 0:
        return jsonify({"error": "Bu türde film bulunamadı."}), 404

    pop = STORE["pop"]
    order = idxs[np.argsort(-pop[idxs], kind="stable")[:k]]
    items = [
        item_payload(int(i), score=int(pop[i]), score_type="popularity")
        for i in order
    ]
    if genre:
        mode = "cold_start_genre"
        message = f"Henüz film seçmedin; {genre} türündeki en çok puanlanan filmler."
    else:
        mode = "cold_start"
        message = "Henüz film seçmedin; en çok puanlanan popüler filmler."
    return jsonify(
        {
            "mode": mode,
            "selected": [],
            "genre": genre,
            "k": k,
            "items": items,
            "max_pop": STORE["max_pop"],
            "message": message,
        }
    )


if __name__ == "__main__":
    load_data()
    if LOAD_ERROR:
        print("[HATA] " + LOAD_ERROR)
    else:
        print(
            f"Veri yüklendi: {STORE['n']:,} film, "
            f"{STORE['vecs'].shape[1]} boyutlu vektör, {len(STORE['genre_names'])} tür."
        )

    port = 5000
    if len(sys.argv) > 1:
        try:
            port = int(sys.argv[1])
        except ValueError:
            pass

    print(f"Film Öneri Sistemi çalışıyor -> http://127.0.0.1:{port}")
    app.run(host="127.0.0.1", port=port, debug=False)
