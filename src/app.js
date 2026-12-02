import { meanVector, splitGenres } from "./model/encoding.js";

const WATCHLIST_KEY = "cartaz:watchlist";
const PAGE_SIZE = 48;

const state = {
  titles: [],
  watchlist: loadWatchlist(),
  heroId: null,
  visible: PAGE_SIZE,
  modelReady: false,
  training: false,
  recommending: false,
  searchResults: null,
};

const ui = {
  hero: document.querySelector("#hero"),
  grid: document.querySelector("#catalogGrid"),
  watchlist: document.querySelector("#watchlist"),
  watchCount: document.querySelector("#watchCount"),
  trainButton: document.querySelector("#trainButton"),
  trainLog: document.querySelector("#trainLog"),
  progressBar: document.querySelector("#progressBar"),
  modelStatus: document.querySelector("#modelStatus"),
  profileButton: document.querySelector("#profileButton"),
  titleButton: document.querySelector("#titleButton"),
  results: document.querySelector("#results"),
  resultCaption: document.querySelector("#resultCaption"),
  featured: document.querySelector("#featured"),
  search: document.querySelector("#search"),
  typeFilter: document.querySelector("#typeFilter"),
  genreFilter: document.querySelector("#genreFilter"),
  loadMore: document.querySelector("#loadMore"),
  banner: document.querySelector("#banner"),
};

const worker = new Worker("./src/workers/modelTrainingWorker.js", { type: "module" });

function loadWatchlist() {
  try {
    const stored = JSON.parse(localStorage.getItem(WATCHLIST_KEY) || "[]");
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

function saveWatchlist() {
  localStorage.setItem(WATCHLIST_KEY, JSON.stringify(state.watchlist));
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function typeLabel(type) {
  if (type === "Movie") return "Filme";
  if (type === "TV Show") return "Série";
  return type || "Título";
}

function ratingLabel(rating) {
  if (!rating) return "";
  return /^\d/.test(String(rating)) ? `Nota ${rating}` : String(rating);
}

function posterMarkup(url, lazy = true) {
  if (!url) return "";
  const loading = lazy ? " loading=\"lazy\"" : "";
  return `<img class="poster" alt=""${loading} src="${escapeHtml(url)}" />`;
}

function showBanner(message) {
  ui.banner.hidden = false;
  ui.banner.textContent = message;
}

function filteredTitles() {
  const type = ui.typeFilter.value;
  const genre = ui.genreFilter.value;
  const source = state.searchResults || state.titles;
  return source.filter((title) => {
    if (!state.searchResults && type && title.type !== type) return false;
    if (genre && !splitGenres(title.listedIn).includes(genre)) return false;
    return true;
  });
}

function currentHero() {
  return state.titles.find((title) => title.id === state.heroId) || state.titles[0] || null;
}

function renderHero() {
  const title = currentHero();
  if (!title) {
    ui.hero.innerHTML = "";
    return;
  }
  state.heroId = title.id;
  const watched = state.watchlist.includes(title.id);
  const poster = posterMarkup(title.poster, false);
  const credit = title.cast || title.director || title.country;
  const details = [title.listedIn, title.duration].filter(Boolean).join(" · ");
  const copy = `
    <p class="kicker">${escapeHtml(typeLabel(title.type))} · ${escapeHtml(title.year || "")} · ${escapeHtml(ratingLabel(title.rating))}</p>
    <h2>${escapeHtml(title.title)}</h2>
    ${details ? `<p class="meta">${escapeHtml(details)}</p>` : ""}
    <p>${escapeHtml(title.description)}</p>
    ${credit ? `<p class="meta">${escapeHtml(credit)}</p>` : ""}
    <div class="hero-actions">
      <button class="primary" type="button" data-watch="${escapeHtml(title.id)}">${watched ? "Remover da lista" : "Já vi"}</button>
    </div>
  `;
  ui.hero.innerHTML = poster ? `<div class="hero-layout">${poster}<div>${copy}</div></div>` : copy;
}

function renderCatalog() {
  const titles = filteredTitles();
  const visible = titles.slice(0, state.visible);
  if (!visible.length) {
    const query = ui.search.value.trim();
    ui.grid.innerHTML = `<p class="meta">${query ? "Nenhum título encontrado no TMDB." : "Nenhum título neste filtro."}</p>`;
    ui.loadMore.hidden = true;
    return;
  }
  ui.grid.innerHTML = visible.map((title) => {
    const watched = state.watchlist.includes(title.id);
    return `
    <article class="card ${title.id === state.heroId ? "selected" : ""}">
      <button class="card-open" type="button" data-open="${escapeHtml(title.id)}">
        ${posterMarkup(title.poster)}
        <span class="pill">${escapeHtml(typeLabel(title.type))}</span>
        <h3>${escapeHtml(title.title)}</h3>
        <p class="meta">${escapeHtml(title.year || "—")} · ${escapeHtml(ratingLabel(title.rating))}</p>
        <p class="meta">${escapeHtml(title.listedIn)}</p>
      </button>
      <button class="text-button" type="button" data-watch="${escapeHtml(title.id)}">${watched ? "Na lista" : "Já vi"}</button>
    </article>
  `;
  }).join("");
  ui.loadMore.hidden = state.visible >= titles.length;
}

function renderWatchlist() {
  ui.watchCount.textContent = String(state.watchlist.length);
  const items = state.watchlist
    .map((id) => state.titles.find((title) => title.id === id))
    .filter(Boolean);
  ui.watchlist.innerHTML = items.length
    ? items.map((title) => `
      <button class="watch-item" type="button" data-watch="${escapeHtml(title.id)}">
        ${posterMarkup(title.poster)}
        <span class="watch-title">${escapeHtml(title.title)}</span>
        <span>remover</span>
      </button>
    `).join("")
    : `<p class="meta">Nenhum título marcado.</p>`;
  ui.trainButton.disabled = state.training || items.length === 0;
  const canRecommend = state.modelReady && !state.training && !state.recommending && items.length > 0;
  ui.profileButton.disabled = !canRecommend;
  ui.titleButton.disabled = !canRecommend || !currentHero();
}

function renderFeatured() {
  const title = currentHero();
  ui.featured.textContent = title
    ? `Em destaque: ${title.title}`
    : "Escolha um título no catálogo.";
}

function render() {
  renderHero();
  renderCatalog();
  renderWatchlist();
  renderFeatured();
}

function setModelStatus(ready) {
  state.modelReady = ready;
  ui.modelStatus.textContent = ready ? "Modelo pronto" : "Sem modelo";
  ui.modelStatus.classList.toggle("ready", ready);
  renderWatchlist();
}

function toggleWatch(id) {
  if (state.watchlist.includes(id)) {
    state.watchlist = state.watchlist.filter((item) => item !== id);
  } else {
    state.watchlist.push(id);
  }
  saveWatchlist();
  render();
}

async function readJson(response) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "Falha na consulta.");
  return body;
}

async function vectorsFor(ids) {
  const body = await readJson(await fetch("/api/items", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  }));
  return body.items || [];
}

async function recommend(mode) {
  const hero = currentHero();
  if (!state.modelReady || !state.watchlist.length || (mode === "title" && !hero)) return;

  state.recommending = true;
  renderWatchlist();
  ui.resultCaption.textContent = "Consultando o LanceDB…";
  ui.results.innerHTML = "";
  ui.results.scrollIntoView({ behavior: "smooth", block: "nearest" });

  try {
    const profileRows = await vectorsFor(state.watchlist);
    if (!profileRows.length) {
      throw new Error("Treine o modelo para gravar os vetores antes de recomendar.");
    }
    const profileVector = meanVector(profileRows.map((row) => row.vector));
    let queryVector = profileVector;
    let caption = "10 vizinhos do seu perfil, reordenados pelo predict.";

    if (mode === "title") {
      const seedRows = await vectorsFor([hero.id]);
      if (!seedRows.length) throw new Error("O título em destaque ainda não está no índice.");
      queryVector = seedRows[0].vector;
      caption = `10 vizinhos de ${hero.title}, reordenados pelo predict.`;
    }

    const excludeIds = mode === "title"
      ? [...new Set([...state.watchlist, hero.id])]
      : state.watchlist;

    const similar = await readJson(await fetch("/api/similar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vector: queryVector, limit: 10, excludeIds }),
    }));

    ui.resultCaption.textContent = caption;
    worker.postMessage({
      action: "predict",
      userVector: profileVector,
      candidates: similar.items,
    });
  } catch (error) {
    state.recommending = false;
    renderWatchlist();
    showBanner(error.message);
  }
}

function renderResults(results) {
  ui.results.hidden = false;
  ui.results.innerHTML = results.map((item, index) => `
    <article class="result-card${item.poster ? " with-poster" : ""}">
      ${posterMarkup(item.poster)}
      <div class="result-body">
        <div class="result-top">
          <span class="pill">${index + 1} · ${escapeHtml(typeLabel(item.type))}</span>
          <span class="score">${Math.round(item.score * 100)}%</span>
        </div>
        <h3>${escapeHtml(item.title)}</h3>
        <p class="meta">${escapeHtml(item.year || "—")} · ${escapeHtml(ratingLabel(item.rating))} · ${escapeHtml(item.genres || "")}</p>
        <p>${escapeHtml(item.description || "")}</p>
        <p class="meta">Distância no índice: ${Number(item.distance).toFixed(3)}</p>
      </div>
    </article>
  `).join("");
  ui.results.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

worker.onmessage = (event) => {
  const message = event.data || {};
  if (message.type === "ready") setModelStatus(message.modelReady);
  if (message.type === "progress") {
    ui.progressBar.style.width = `${message.progress || 0}%`;
    if (message.message) ui.trainLog.textContent = message.message;
  }
  if (message.type === "log") {
    ui.trainLog.textContent = `Época ${message.epoch}/${message.epochs} · perda ${message.loss.toFixed(3)} · acurácia ${Math.round(message.accuracy * 100)}%`;
  }
  if (message.type === "complete") {
    state.training = false;
    setModelStatus(true);
    ui.trainLog.textContent = `Treino concluído com ${message.trainedOn} títulos vistos e ${message.negatives} negativos.`;
  }
  if (message.type === "predictions") {
    state.recommending = false;
    renderWatchlist();
    renderResults(message.results || []);
  }
  if (message.type === "error") {
    state.training = false;
    state.recommending = false;
    renderWatchlist();
    showBanner(message.message);
  }
};

ui.grid.addEventListener("click", (event) => {
  const card = event.target.closest("[data-open]");
  if (!card) return;
  state.heroId = card.dataset.open;
  render();
});

document.body.addEventListener("click", (event) => {
  const button = event.target.closest("[data-watch]");
  if (!button) return;
  toggleWatch(button.dataset.watch);
});

let searchTimer = null;

async function searchCatalog() {
  const query = ui.search.value.trim();
  if (query.length < 2) {
    state.searchResults = null;
    renderCatalog();
    return;
  }
  const params = new URLSearchParams({ q: query });
  if (ui.typeFilter.value) params.set("type", ui.typeFilter.value);
  try {
    const body = await readJson(await fetch(`/api/search?${params}`));
    if (ui.search.value.trim() !== query) return;
    state.searchResults = body.titles || [];
    for (const title of state.searchResults) {
      if (!state.titles.some((item) => item.id === title.id)) state.titles.push(title);
    }
    renderCatalog();
  } catch (error) {
    showBanner(error.message);
  }
}

ui.search.addEventListener("input", () => {
  state.visible = PAGE_SIZE;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(searchCatalog, 300);
});
ui.typeFilter.addEventListener("change", () => {
  state.visible = PAGE_SIZE;
  if (ui.search.value.trim().length >= 2) searchCatalog();
  else renderCatalog();
});
ui.genreFilter.addEventListener("change", () => {
  state.visible = PAGE_SIZE;
  renderCatalog();
});
ui.loadMore.addEventListener("click", () => {
  state.visible += PAGE_SIZE;
  renderCatalog();
});
ui.trainButton.addEventListener("click", () => {
  if (!state.watchlist.length || state.training) return;
  state.training = true;
  ui.banner.hidden = true;
  renderWatchlist();
  ui.progressBar.style.width = "2%";
  ui.trainLog.textContent = "Iniciando o treino…";
  worker.postMessage({ action: "train", watchlistIds: state.watchlist });
});
ui.profileButton.addEventListener("click", () => recommend("profile"));
ui.titleButton.addEventListener("click", () => recommend("title"));

const catalogResponse = await fetch("/api/titles");
const catalog = await catalogResponse.json();
state.titles = catalog.titles || [];
const genres = [...new Set(state.titles.flatMap((title) => splitGenres(title.listedIn)))].sort((a, b) => a.localeCompare(b));
ui.genreFilter.innerHTML += genres.map((genre) => `<option value="${escapeHtml(genre)}">${escapeHtml(genre)}</option>`).join("");
state.heroId = state.titles[0]?.id || null;
render();
