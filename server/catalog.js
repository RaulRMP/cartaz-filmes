import fs from "node:fs";

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
      continue;
    }

    if (char === ",") {
      row.push(field);
      field = "";
      continue;
    }

    if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field);
      field = "";
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
      continue;
    }

    field += char;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((value) => value !== "")) rows.push(row);
  }

  return rows;
}

export function loadCatalog(filePath) {
  const text = fs.readFileSync(filePath, "utf8");
  const rows = parseCsv(text);
  const header = rows[0].map((name) => name.trim());
  const index = Object.fromEntries(header.map((name, position) => [name, position]));

  return rows.slice(1).map((columns) => ({
    id: columns[index.show_id] || "",
    type: columns[index.type] || "",
    title: columns[index.title] || "",
    director: columns[index.director] || "",
    cast: columns[index.cast] || "",
    country: columns[index.country] || "",
    year: Number(columns[index.release_year]) || null,
    rating: columns[index.rating] || "NR",
    duration: columns[index.duration] || "",
    listedIn: columns[index.listed_in] || "",
    description: columns[index.description] || "",
  })).filter((title) => title.id && title.title);
}
