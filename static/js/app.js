/* ============================================================
   Film Öneri Sistemi - Arayüz Mantığı
   ============================================================ */
(() => {
  "use strict";

  const GENRE_LABELS = {
    Action: "Aksiyon",
    Adventure: "Macera",
    Animation: "Animasyon",
    Children: "Çocuk",
    Comedy: "Komedi",
    Crime: "Suç",
    Documentary: "Belgesel",
    Drama: "Dram",
    Fantasy: "Fantastik",
    "Film-Noir": "Kara Film",
    Horror: "Korku",
    IMAX: "IMAX",
    Musical: "Müzikal",
    Mystery: "Gizem",
    Romance: "Romantik",
    "Sci-Fi": "Bilim Kurgu",
    Thriller: "Gerilim",
    War: "Savaş",
    Western: "Western",
  };

  const fmt = new Intl.NumberFormat("tr-TR");

  const state = {
    popular: [],
    genres: [],
    selected: new Map(),
    genre: null,
    searchResults: [],
    activeIndex: -1,
    searchTimer: null,
    loading: false,
    maxPop: 1,
    reqSeq: 0,
  };

  const els = {
    errorBanner: document.getElementById("error-banner"),
    statMovies: document.getElementById("stat-movies"),
    statGenres: document.getElementById("stat-genres"),
    searchInput: document.getElementById("search-input"),
    searchClear: document.getElementById("search-clear"),
    suggestions: document.getElementById("suggestions"),
    pickedCount: document.getElementById("picked-count"),
    clearBtn: document.getElementById("clear-btn"),
    pickedList: document.getElementById("picked-list"),
    popularChips: document.getElementById("popular-chips"),
    genreList: document.getElementById("genre-list"),
    kSelect: document.getElementById("k-select"),
    recommendBtn: document.getElementById("recommend-btn"),
    resultsTitle: document.getElementById("results-title"),
    resultsSubtitle: document.getElementById("results-subtitle"),
    resultsBadge: document.getElementById("results-badge"),
    resultsLoading: document.getElementById("results-loading"),
    resultsGrid: document.getElementById("results-grid"),
    resultsEmpty: document.getElementById("results-empty"),
  };

  // ----------------------------------------------------------
  // Yardımcılar
  // ----------------------------------------------------------
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function genreLabel(name) {
    return GENRE_LABELS[name] || name;
  }

  async function api(url, options) {
    let res;
    try {
      res = await fetch(url, options);
    } catch (_err) {
      throw new Error("Sunucuya ulaşılamadı. Uygulamanın çalıştığından emin olun.");
    }
    let data = null;
    try {
      data = await res.json();
    } catch (_err) {
      data = null;
    }
    if (!res.ok) {
      throw new Error((data && data.error) || `Sunucu hatası (${res.status})`);
    }
    return data;
  }

  function showError(message) {
    els.errorBanner.textContent = message;
    els.errorBanner.classList.remove("hidden");
  }

  function hideError() {
    els.errorBanner.classList.add("hidden");
    els.errorBanner.textContent = "";
  }

  // ----------------------------------------------------------
  // Seçim işlemleri
  // ----------------------------------------------------------
  function normalizeMovie(movie) {
    return {
      id: movie.id,
      title: movie.title,
      genres: Array.isArray(movie.genres) ? movie.genres : [],
      pop: Number(movie.pop) || 0,
    };
  }

  function addMovie(movie) {
    if (!state.selected.has(movie.id)) {
      state.selected.set(movie.id, normalizeMovie(movie));
    }
  }

  function toggleMovie(movie) {
    if (state.selected.has(movie.id)) {
      state.selected.delete(movie.id);
    } else {
      state.selected.set(movie.id, normalizeMovie(movie));
    }
    renderPicked();
    renderPopular();
  }

  function renderPicked() {
    els.pickedList.replaceChildren();
    els.pickedCount.textContent = String(state.selected.size);

    if (state.selected.size === 0) {
      els.pickedList.appendChild(
        el("span", "picked-empty", "Henüz film seçmedin. Boş bırakırsan popüler filmleri gösteririm.")
      );
      return;
    }

    state.selected.forEach((movie) => {
      const chip = el("span", "picked-chip");
      chip.appendChild(el("span", "chip-title", movie.title));

      const removeBtn = el("button", "chip-remove", "✕");
      removeBtn.type = "button";
      removeBtn.title = "Kaldır";
      removeBtn.setAttribute("aria-label", `${movie.title} filmini kaldır`);
      removeBtn.addEventListener("click", () => {
        state.selected.delete(movie.id);
        renderPicked();
        renderPopular();
      });

      chip.appendChild(removeBtn);
      els.pickedList.appendChild(chip);
    });
  }

  function renderPopular() {
    els.popularChips.replaceChildren();

    state.popular.forEach((movie) => {
      const selected = state.selected.has(movie.id);
      const btn = el("button", "pop-chip" + (selected ? " selected" : ""));
      btn.type = "button";
      btn.title = movie.title;
      btn.setAttribute("aria-pressed", selected ? "true" : "false");

      const mark = el("span", "pop-mark", selected ? "✓" : "+");
      const title = el("span", "pop-title", movie.title);
      btn.append(mark, title);

      btn.addEventListener("click", () => toggleMovie(movie));
      els.popularChips.appendChild(btn);
    });
  }

  // ----------------------------------------------------------
  // Türler
  // ----------------------------------------------------------
  function renderGenres() {
    els.genreList.replaceChildren();

    state.genres.forEach((genre) => {
      const active = state.genre === genre;
      const btn = el("button", "genre-chip" + (active ? " active" : ""), genreLabel(genre));
      btn.type = "button";
      btn.dataset.genre = genre;
      btn.setAttribute("aria-pressed", active ? "true" : "false");

      btn.addEventListener("click", () => {
        state.genre = state.genre === genre ? null : genre;
        renderGenres();
        fetchRecommendations();
      });

      els.genreList.appendChild(btn);
    });
  }

  // ----------------------------------------------------------
  // Arama
  // ----------------------------------------------------------
  function openSuggestions() {
    els.suggestions.classList.remove("hidden");
  }

  function closeSuggestions() {
    els.suggestions.classList.add("hidden");
    els.suggestions.replaceChildren();
    state.searchResults = [];
    state.activeIndex = -1;
  }

  function renderSuggestions(results) {
    els.suggestions.replaceChildren();
    state.searchResults = results;
    state.activeIndex = -1;

    if (results.length === 0) {
      els.suggestions.appendChild(el("li", "suggestion-empty", "Eşleşen film bulunamadı."));
      openSuggestions();
      return;
    }

    results.forEach((movie, index) => {
      const already = state.selected.has(movie.id);
      const li = el("li", already ? "already" : "");
      li.dataset.index = String(index);

      const main = el("div", "suggestion-main");
      main.appendChild(el("span", "suggestion-title", movie.title));

      const genreText = (movie.genres || []).map(genreLabel).join(", ");
      const metaBits = [];
      if (genreText) metaBits.push(genreText);
      metaBits.push(`${fmt.format(movie.pop)} puan`);
      main.appendChild(el("span", "suggestion-meta", metaBits.join(" · ")));

      const tag = el("span", "suggestion-add", already ? "Seçili ✓" : "+ Ekle");
      li.append(main, tag);

      li.addEventListener("click", () => chooseSuggestion(index));
      els.suggestions.appendChild(li);
    });

    openSuggestions();
  }

  function chooseSuggestion(index) {
    const movie = state.searchResults[index];
    if (!movie) return;

    addMovie(movie);
    renderPicked();
    renderPopular();

    els.searchInput.value = "";
    els.searchClear.classList.add("hidden");
    closeSuggestions();
    els.searchInput.focus();
  }

  let searchSeq = 0;

  async function runSearch(query) {
    const seq = ++searchSeq;
    try {
      const data = await api(`/api/search?q=${encodeURIComponent(query)}&limit=8`);
      if (seq !== searchSeq) return;
      if (els.searchInput.value.trim() !== query) return;
      renderSuggestions(data.results || []);
    } catch (err) {
      if (seq !== searchSeq) return;
      showError(err.message);
    }
  }

  // ----------------------------------------------------------
  // Öneriler
  // ----------------------------------------------------------
  async function fetchRecommendations() {
    const reqId = ++state.reqSeq;
    state.loading = true;
    els.recommendBtn.disabled = true;
    els.resultsLoading.classList.remove("hidden");
    els.resultsEmpty.classList.add("hidden");

    try {
      const payload = {
        movies: Array.from(state.selected.keys()),
        genre: state.genre,
        k: parseInt(els.kSelect.value, 10) || 10,
      };
      const data = await api("/api/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (reqId !== state.reqSeq) return;
      hideError();
      renderResults(data);
    } catch (err) {
      if (reqId !== state.reqSeq) return;
      showError(err.message);
    } finally {
      if (reqId === state.reqSeq) {
        state.loading = false;
        els.recommendBtn.disabled = false;
        els.resultsLoading.classList.add("hidden");
      }
    }
  }

  function renderResults(data) {
    const items = data.items || [];
    const mode = data.mode;

    let title = "Popüler Film Vitrini";
    let subtitle = data.message || "";
    let badge = "";

    if (mode === "personalized") {
      title = "Senin İçin Seçilenler";
      const names = (data.selected || []).map((m) => m.title);
      let who = names.slice(0, 2).join(", ");
      if (names.length > 2) who += ` ve ${names.length - 2} film daha`;
      subtitle = `${who} sevdiğine göre en benzer ${items.length} film.`;
      badge = `${(data.selected || []).length} film seçili`;
    } else if (mode === "cold_start_genre") {
      title = `${genreLabel(data.genre)} · En Popülerler`;
      subtitle = data.message || "";
      badge = `Tür: ${genreLabel(data.genre)}`;
    } else {
      title = "Popüler Film Vitrini";
      subtitle = data.message || "";
      badge = "Soğuk başlangıç";
    }

    els.resultsTitle.textContent = title;
    els.resultsSubtitle.textContent = subtitle;
    if (badge) {
      els.resultsBadge.textContent = badge;
      els.resultsBadge.classList.remove("hidden");
    } else {
      els.resultsBadge.classList.add("hidden");
    }

    els.resultsGrid.replaceChildren();
    els.resultsEmpty.classList.add("hidden");

    if (items.length === 0) {
      els.resultsEmpty.textContent = "Öneri bulunamadı. Farklı filmler veya tür seçmeyi dene.";
      els.resultsEmpty.classList.remove("hidden");
      return;
    }

    const maxPop = data.max_pop || state.maxPop || 1;

    items.forEach((movie, index) => {
      const card = el("article", "movie-card");
      card.style.animationDelay = `${Math.min(index * 40, 400)}ms`;

      const top = el("div", "card-top");
      top.append(
        el("span", "rank", `#${index + 1}`),
        el("span", "pop-badge", `${fmt.format(movie.pop)} puan`)
      );
      card.appendChild(top);

      const heading = el("h3", "card-title", movie.title);
      heading.title = movie.title;
      card.appendChild(heading);

      const pills = el("div", "genre-pills");
      (movie.genres || []).forEach((g) => {
        pills.appendChild(el("span", "genre-pill", genreLabel(g)));
      });
      card.appendChild(pills);

      const scoreRow = el("div", "score-row");
      const head = el("div", "score-head");

      let label = "Popülerlik";
      let valueText = `${fmt.format(movie.score)} puan`;
      let pct = Math.round((Number(movie.score) / maxPop) * 100);
      let fillClass = "score-fill popularity";
      let valueClass = "score-value";

      if (movie.score_type === "similarity") {
        const simPct = Math.max(0, Math.min(100, Math.round(Number(movie.score) * 100)));
        label = "Benzerlik";
        valueText = `%${simPct}`;
        pct = simPct;
        fillClass = "score-fill";
        valueClass = "score-value similarity";
      }

      head.append(el("span", "score-label", label), el("span", valueClass, valueText));
      scoreRow.appendChild(head);

      const bar = el("div", "score-bar");
      const fill = el("div", fillClass);
      fill.style.width = `${Math.max(2, Math.min(100, pct))}%`;
      bar.appendChild(fill);
      scoreRow.appendChild(bar);

      if (movie.score_type === "similarity") {
        const foot = el("div", "score-foot", `Kosinüs benzerliği: ${Number(movie.score).toFixed(3)}`);
        scoreRow.appendChild(foot);
      }

      card.appendChild(scoreRow);
      els.resultsGrid.appendChild(card);
    });
  }

  // ----------------------------------------------------------
  // Olaylar
  // ----------------------------------------------------------
  function bindEvents() {
    els.searchInput.addEventListener("input", () => {
      const query = els.searchInput.value.trim();
      els.searchClear.classList.toggle("hidden", query.length === 0);
      clearTimeout(state.searchTimer);

      if (!query) {
        searchSeq++;
        closeSuggestions();
        return;
      }
      state.searchTimer = setTimeout(() => runSearch(query), 180);
    });

    els.searchInput.addEventListener("keydown", (event) => {
      if (els.suggestions.classList.contains("hidden")) return;

      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const items = els.suggestions.querySelectorAll("li:not(.suggestion-empty)");
        if (items.length === 0) return;

        if (event.key === "ArrowDown") {
          state.activeIndex = (state.activeIndex + 1) % items.length;
        } else {
          state.activeIndex = (state.activeIndex - 1 + items.length) % items.length;
        }
        items.forEach((li, i) => li.classList.toggle("active", i === state.activeIndex));
        items[state.activeIndex].scrollIntoView({ block: "nearest" });
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (state.searchResults.length > 0) {
          chooseSuggestion(state.activeIndex >= 0 ? state.activeIndex : 0);
        }
      } else if (event.key === "Escape") {
        closeSuggestions();
      }
    });

    els.searchClear.addEventListener("click", () => {
      clearTimeout(state.searchTimer);
      searchSeq++;
      els.searchInput.value = "";
      els.searchClear.classList.add("hidden");
      closeSuggestions();
      els.searchInput.focus();
    });

    document.addEventListener("click", (event) => {
      if (!event.target.closest(".search-wrap")) closeSuggestions();
    });

    els.clearBtn.addEventListener("click", () => {
      if (state.selected.size === 0 && state.genre === null) return;
      state.selected.clear();
      state.genre = null;
      renderPicked();
      renderPopular();
      renderGenres();
      fetchRecommendations();
    });

    els.recommendBtn.addEventListener("click", () => fetchRecommendations());

    els.kSelect.addEventListener("change", () => fetchRecommendations());
  }

  // ----------------------------------------------------------
  // Başlangıç
  // ----------------------------------------------------------
  async function init() {
    bindEvents();

    try {
      const data = await api("/api/initial");
      state.popular = data.popular || [];
      state.genres = data.genres || [];
      state.maxPop = data.max_pop || 1;

      els.statMovies.textContent = fmt.format(data.movie_count);
      els.statGenres.textContent = fmt.format((data.genres || []).length);

      renderGenres();
      renderPopular();
      renderPicked();

      // İlk açılış: soğuk başlangıç vitrini
      await fetchRecommendations();
    } catch (err) {
      showError(err.message);
      els.resultsSubtitle.textContent = "Veri yüklenemediği için öneri gösterilemiyor.";
      els.resultsLoading.classList.add("hidden");
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
