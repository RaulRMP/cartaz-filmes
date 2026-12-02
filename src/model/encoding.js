const WEIGHTS = {
  year: 0.25,
  type: 0.25,
  rating: 0.2,
  genre: 0.3,
};

export function splitGenres(listedIn) {
  return String(listedIn || "")
    .split(",")
    .map((genre) => genre.trim())
    .filter(Boolean);
}

function unique(values) {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

export function buildVocabulary(titles) {
  const years = titles.map((title) => title.year).filter((year) => Number.isFinite(year));

  return {
    types: unique(titles.map((title) => title.type || "Unknown")),
    ratings: unique(titles.map((title) => title.rating || "NR")),
    genres: unique(titles.flatMap((title) => splitGenres(title.listedIn))),
    minYear: years.length ? Math.min(...years) : 0,
    maxYear: years.length ? Math.max(...years) : 1,
  };
}

export function vectorSize(vocabulary) {
  return 1 + vocabulary.types.length + vocabulary.ratings.length + vocabulary.genres.length;
}

export function encodeTitle(title, vocabulary) {
  const vector = new Array(vectorSize(vocabulary)).fill(0);
  const span = vocabulary.maxYear - vocabulary.minYear || 1;
  const year = Number.isFinite(title.year) ? title.year : vocabulary.minYear;
  vector[0] = ((year - vocabulary.minYear) / span) * WEIGHTS.year;

  const typeIndex = vocabulary.types.indexOf(title.type || "Unknown");
  if (typeIndex >= 0) vector[1 + typeIndex] = WEIGHTS.type;

  const ratingOffset = 1 + vocabulary.types.length;
  const ratingIndex = vocabulary.ratings.indexOf(title.rating || "NR");
  if (ratingIndex >= 0) vector[ratingOffset + ratingIndex] = WEIGHTS.rating;

  const genreOffset = ratingOffset + vocabulary.ratings.length;
  for (const genre of splitGenres(title.listedIn)) {
    const genreIndex = vocabulary.genres.indexOf(genre);
    if (genreIndex >= 0) vector[genreOffset + genreIndex] = WEIGHTS.genre;
  }

  return vector;
}

export function meanVector(vectors) {
  if (!vectors.length) return [];
  const total = new Array(vectors[0].length).fill(0);
  for (const vector of vectors) {
    for (let index = 0; index < vector.length; index += 1) {
      total[index] += Number(vector[index]) || 0;
    }
  }
  return total.map((value) => value / vectors.length);
}
