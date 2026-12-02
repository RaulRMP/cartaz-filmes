const IMAGE_BASE = "https://image.tmdb.org/t/p/w500";
const PAGES = 5;

async function tmdb(apiKey, pathname, params = {}) {
  const url = new URL(`https://api.themoviedb.org/3${pathname}`);
  url.searchParams.set("api_key", apiKey);
  url.searchParams.set("language", "pt-BR");
  for (const [name, value] of Object.entries(params)) {
    url.searchParams.set(name, String(value));
  }

  const response = await fetch(url);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.status_message || `TMDB respondeu ${response.status}.`);
  }
  return body;
}

function yearOf(value) {
  const year = Number(String(value || "").slice(0, 4));
  return Number.isFinite(year) && year > 0 ? year : null;
}

function voteLabel(value) {
  const vote = Math.round(Number(value) || 0);
  return String(Math.min(10, Math.max(0, vote)));
}

function genreNames(ids, names) {
  return (Array.isArray(ids) ? ids : [])
    .map((id) => names.get(id))
    .filter(Boolean)
    .join(", ");
}

function toTitle(item, { idPrefix, type, name, date, genres }) {
  if (!item?.poster_path || !name) return null;
  return {
    id: `${idPrefix}${item.id}`,
    type,
    title: name,
    director: "",
    cast: "",
    country: "",
    year: yearOf(date),
    rating: voteLabel(item.vote_average),
    duration: "",
    listedIn: genreNames(item.genre_ids, genres),
    description: item.overview || "",
    poster: `${IMAGE_BASE}${item.poster_path}`,
  };
}

export async function loadTmdbCatalog(apiKey) {
  const [movieGenreList, tvGenreList, moviePages, tvPages] = await Promise.all([
    tmdb(apiKey, "/genre/movie/list"),
    tmdb(apiKey, "/genre/tv/list"),
    Promise.all(Array.from({ length: PAGES }, (_, index) => tmdb(apiKey, "/discover/movie", {
      sort_by: "popularity.desc",
      include_adult: "false",
      page: index + 1,
    }))),
    Promise.all(Array.from({ length: PAGES }, (_, index) => tmdb(apiKey, "/discover/tv", {
      sort_by: "popularity.desc",
      include_adult: "false",
      page: index + 1,
    }))),
  ]);

  const movieGenres = new Map(movieGenreList.genres.map((genre) => [genre.id, genre.name]));
  const tvGenres = new Map(tvGenreList.genres.map((genre) => [genre.id, genre.name]));
  const seen = new Set();
  const titles = [];

  const add = (title) => {
    if (!title || seen.has(title.id)) return;
    seen.add(title.id);
    titles.push(title);
  };

  for (const page of moviePages) {
    for (const movie of page.results || []) {
      add(toTitle(movie, {
        idPrefix: "m",
        type: "Movie",
        name: movie.title,
        date: movie.release_date,
        genres: movieGenres,
      }));
    }
  }

  for (const page of tvPages) {
    for (const show of page.results || []) {
      add(toTitle(show, {
        idPrefix: "t",
        type: "TV Show",
        name: show.name,
        date: show.first_air_date,
        genres: tvGenres,
      }));
    }
  }

  if (!titles.length) throw new Error("O TMDB não devolveu títulos.");
  return titles;
}
