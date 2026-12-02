const API = "https://pokeapi.co/api/v2";

const TYPES = [
  ["normal", "Normal"],
  ["fighting", "Lutador"],
  ["flying", "Voador"],
  ["poison", "Venenoso"],
  ["ground", "Terrestre"],
  ["rock", "Pedra"],
  ["bug", "Inseto"],
  ["ghost", "Fantasma"],
  ["steel", "Aço"],
  ["fire", "Fogo"],
  ["water", "Água"],
  ["grass", "Planta"],
  ["electric", "Elétrico"],
  ["psychic", "Psíquico"],
  ["ice", "Gelo"],
  ["dragon", "Dragão"],
  ["dark", "Sombrio"],
  ["fairy", "Fada"],
];

const TYPE_LABEL = Object.fromEntries(TYPES);

const ui = {
  picks: document.querySelector("#typePicks"),
  count: document.querySelector("#typeCount"),
  button: document.querySelector("#buildTeam"),
  status: document.querySelector("#teamStatus"),
  grid: document.querySelector("#teamGrid"),
};

const selected = [];
let chart = null;
let building = false;

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderPicks() {
  const full = selected.length >= 3;
  ui.picks.innerHTML = TYPES.map(([name, label]) => {
    const active = selected.includes(name);
    return `<button class="type-pick${active ? " is-selected" : ""}" type="button" data-type="${name}" ${!active && full ? "disabled" : ""}>${label}</button>`;
  }).join("");
  ui.count.textContent = `${selected.length} de 3 tipos`;
  ui.button.disabled = selected.length !== 3 || building;
}

function toggleType(name) {
  if (building) return;
  const index = selected.indexOf(name);
  if (index >= 0) selected.splice(index, 1);
  else if (selected.length < 3) selected.push(name);
  renderPicks();
}

async function readJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("A PokéAPI não respondeu.");
  return response.json();
}

async function loadChart() {
  if (chart) return chart;
  const entries = await Promise.all(TYPES.map(async ([name]) => {
    const data = await readJson(`${API}/type/${name}`);
    const names = (list) => list.map((item) => item.name).filter((item) => TYPE_LABEL[item]);
    return [name, {
      from: names(data.damage_relations.double_damage_from),
      to: names(data.damage_relations.double_damage_to),
      resist: names([
        ...data.damage_relations.half_damage_from,
        ...data.damage_relations.no_damage_from,
      ]),
      pokemon: data.pokemon,
    }];
  }));
  chart = Object.fromEntries(entries);
  return chart;
}

function planRoles(chosen) {
  const roles = chosen.map((type) => ({
    type,
    reason: `Tipo escolhido: ${TYPE_LABEL[type]}`,
  }));
  const threats = new Map();
  for (const type of chosen) {
    for (const threat of chart[type].from) {
      threats.set(threat, (threats.get(threat) || 0) + 1);
    }
  }
  const covered = (threat) => roles.some((role) => chart[role.type].to.includes(threat));
  const ranking = [...threats.entries()].sort((left, right) => right[1] - left[1]);

  while (roles.length < 6) {
    const open = ranking.filter(([threat]) => !covered(threat));
    if (!open.length) {
      const used = new Set(roles.map((role) => role.type));
      const filler = TYPES
        .map(([name]) => name)
        .filter((name) => !used.has(name))
        .map((name) => ({
          name,
          score: ranking.filter(([threat]) => chart[name].to.includes(threat)).length,
        }))
        .sort((left, right) => right.score - left.score)[0];
      if (!filler) break;
      const hits = ranking
        .filter(([threat]) => chart[filler.name].to.includes(threat))
        .map(([threat]) => TYPE_LABEL[threat]);
      roles.push({
        type: filler.name,
        reason: hits.length ? `Reforça a cobertura contra ${hits.slice(0, 3).join(", ")}` : "Completa o time",
      });
      continue;
    }
    const [threat] = open[0];
    const used = new Set(roles.map((role) => role.type));
    const options = TYPES
      .map(([name]) => name)
      .filter((name) => !used.has(name) && chart[name].to.includes(threat))
      .map((name) => ({
        name,
        score: open.filter(([item]) => chart[name].to.includes(item)).length
          + (chart[name].resist.includes(threat) ? 2 : 0),
      }))
      .sort((left, right) => right.score - left.score);
    if (!options.length) {
      const index = ranking.findIndex(([item]) => item === threat);
      if (index >= 0) ranking.splice(index, 1);
      continue;
    }
    const pick = options[0].name;
    const hits = open
      .filter(([item]) => chart[pick].to.includes(item))
      .map(([item]) => TYPE_LABEL[item]);
    roles.push({ type: pick, reason: `Cobre ${hits.slice(0, 3).join(", ")}` });
  }

  return roles.slice(0, 6);
}

function sampleNames(typeName, used) {
  const primary = chart[typeName].pokemon.filter((entry) => (
    entry.slot === 1
    && !entry.pokemon.name.includes("-")
    && !used.has(entry.pokemon.name)
  ));
  const pool = primary.length
    ? primary
    : chart[typeName].pokemon.filter((entry) => !used.has(entry.pokemon.name));
  const names = pool.map((entry) => entry.pokemon.name);
  if (names.length <= 5) return names;
  const slice = names.slice(Math.floor(names.length * 0.45));
  const step = Math.max(1, Math.floor(slice.length / 5));
  const picks = [];
  for (let index = slice.length - 1; picks.length < 5 && index >= 0; index -= step) {
    picks.push(slice[index]);
  }
  return picks;
}

function displayName(species, fallback) {
  const names = species.names || [];
  const local = names.find((item) => item.language.name === "pt")
    || names.find((item) => item.language.name === "en");
  const raw = local?.name || fallback;
  return raw
    .replaceAll("-", " ")
    .replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
}

function statTotal(pokemon) {
  return pokemon.stats.reduce((total, stat) => total + stat.base_stat, 0);
}

async function pickPokemon(typeName, used) {
  const names = sampleNames(typeName, used);
  if (!names.length) throw new Error(`Nenhum Pokémon do tipo ${TYPE_LABEL[typeName]}.`);
  const details = await Promise.all(names.map((name) => readJson(`${API}/pokemon/${name}`)));
  details.sort((left, right) => statTotal(right) - statTotal(left));
  const pokemon = details[0];
  const species = await readJson(pokemon.species.url);
  const localName = displayName(species, pokemon.name);
  used.add(pokemon.name);
  return {
    name: localName,
    sprite: pokemon.sprites.other?.["official-artwork"]?.front_default || pokemon.sprites.front_default,
    types: pokemon.types.map((item) => item.type.name),
    total: statTotal(pokemon),
  };
}

function renderTeam(members) {
  ui.grid.innerHTML = members.map((member, index) => `
    <article class="team-card">
      <span class="pill">${index + 1}</span>
      <img alt="" src="${escapeHtml(member.sprite)}" />
      <h3>${escapeHtml(member.name)}</h3>
      <div class="team-types">
        ${member.types.map((type) => `<span class="pill">${escapeHtml(TYPE_LABEL[type] || type)}</span>`).join("")}
      </div>
      <p class="meta">${escapeHtml(member.reason)}</p>
      <p class="meta">Total ${member.total}</p>
    </article>
  `).join("");
}

async function buildTeam() {
  if (selected.length !== 3 || building) return;
  building = true;
  renderPicks();
  ui.grid.innerHTML = "";
  ui.status.textContent = "Lendo os tipos na PokéAPI…";
  try {
    await loadChart();
    const roles = planRoles([...selected]);
    ui.status.textContent = "Escolhendo os 6 Pokémon…";
    const used = new Set();
    const members = [];
    for (const role of roles) {
      const pokemon = await pickPokemon(role.type, used);
      members.push({ ...pokemon, reason: role.reason });
    }
    renderTeam(members);
    ui.status.textContent = "Time de 6 pronto. Três dos tipos escolhidos e três para cobrir as fraquezas.";
  } catch (error) {
    ui.status.textContent = error.message || "Não foi possível montar o time.";
  } finally {
    building = false;
    renderPicks();
  }
}

export function initPokemon() {
  renderPicks();
  ui.picks.addEventListener("click", (event) => {
    const button = event.target.closest("[data-type]");
    if (!button) return;
    toggleType(button.dataset.type);
  });
  ui.button.addEventListener("click", () => {
    buildTeam();
  });
}
