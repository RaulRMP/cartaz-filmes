const IMAGE_BASE = "https://image.tmdb.org/t/p/w500";
const MOVIE_PAGES = 40;
const TV_PAGES = 20;
const BATCH = 15;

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

function toTitle(item, { idPrefix, type, name, date, genres, requirePoster = true }) {
  if (!name || (requirePoster && !item?.poster_path)) return null;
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
    poster: item.poster_path ? `${IMAGE_BASE}${item.poster_path}` : "",
  };
}

async function paged(apiKey, pathname, total, extra) {
  const pages = [];
  for (let start = 1; start <= total; start += BATCH) {
    const end = Math.min(total, start + BATCH - 1);
    const batch = [];
    for (let page = start; page <= end; page += 1) {
      batch.push(tmdb(apiKey, pathname, { ...extra, page }));
    }
    pages.push(...await Promise.all(batch));
  }
  return pages;
}

export async function loadTmdbCatalog(apiKey) {
  const [movieGenreList, tvGenreList] = await Promise.all([
    tmdb(apiKey, "/genre/movie/list"),
    tmdb(apiKey, "/genre/tv/list"),
  ]);
  const movieGenres = new Map(movieGenreList.genres.map((genre) => [genre.id, genre.name]));
  const tvGenres = new Map(tvGenreList.genres.map((genre) => [genre.id, genre.name]));
  const byId = new Map();
  const titles = [];

  const add = (title) => {
    if (!title) return null;
    if (byId.has(title.id)) return byId.get(title.id);
    byId.set(title.id, title);
    titles.push(title);
    return title;
  };

  const addMovies = (results, requirePoster) => {
    for (const movie of results || []) {
      add(toTitle(movie, {
        idPrefix: "m",
        type: "Movie",
        name: movie.title,
        date: movie.release_date,
        genres: movieGenres,
        requirePoster,
      }));
    }
  };
  const addShows = (results, requirePoster) => {
    for (const show of results || []) {
      add(toTitle(show, {
        idPrefix: "t",
        type: "TV Show",
        name: show.name,
        date: show.first_air_date,
        genres: tvGenres,
        requirePoster,
      }));
    }
  };

  const [moviePages, tvPages] = await Promise.all([
    paged(apiKey, "/discover/movie", MOVIE_PAGES, {
      sort_by: "popularity.desc",
      include_adult: "false",
    }),
    paged(apiKey, "/discover/tv", TV_PAGES, {
      sort_by: "popularity.desc",
      include_adult: "false",
    }),
  ]);
  for (const page of moviePages) addMovies(page.results, true);
  for (const page of tvPages) addShows(page.results, true);
  if (!titles.length) throw new Error("O TMDB não devolveu títulos.");

  return {
    titles,
    async search(query, type) {
      const jobs = [];
      if (type !== "TV Show") {
        jobs.push(tmdb(apiKey, "/search/movie", { query, include_adult: "false" }).then((page) => ({ kind: "movie", page })));
      }
      if (type !== "Movie") {
        jobs.push(tmdb(apiKey, "/search/tv", { query, include_adult: "false" }).then((page) => ({ kind: "tv", page })));
      }
      const groups = await Promise.all(jobs);
      const found = [];
      const seen = new Set();
      const collect = (title) => {
        const stored = add(title);
        if (!stored || seen.has(stored.id)) return;
        seen.add(stored.id);
        found.push(stored);
      };
      for (const group of groups) {
        for (const item of group.page.results || []) {
          collect(group.kind === "tv"
            ? toTitle(item, {
              idPrefix: "t",
              type: "TV Show",
              name: item.name,
              date: item.first_air_date,
              genres: tvGenres,
              requirePoster: false,
            })
            : toTitle(item, {
              idPrefix: "m",
              type: "Movie",
              name: item.title,
              date: item.release_date,
              genres: movieGenres,
              requirePoster: false,
            }));
        }
      }
      return found;
    },
  };
}
