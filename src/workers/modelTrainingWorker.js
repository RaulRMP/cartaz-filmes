import "https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js";
import {
  buildVocabulary,
  encodeTitle,
  meanVector,
} from "../model/encoding.js";

const EPOCHS = 40;

let _model = null;

function post(type, payload = {}) {
  postMessage({ type, ...payload });
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 8184;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode.apply(
      null,
      bytes.subarray(index, Math.min(index + chunk, bytes.length)),
    );
  }
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

async function saveModel(model) {
  const handler = tf.io.withSaveHandler(async (artifacts) => {
    const response = await fetch("/api/model", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        modelTopology: artifacts.modelTopology,
        weightSpecs: artifacts.weightSpecs,
        weightData: bytesToBase64(new Uint8Array(artifacts.weightData)),
      }),
    });
    if (!response.ok) {
      throw new Error("Não foi possível salvar o modelo.");
    }
    return {
      modelArtifactsInfo: {
        dateSaved: new Date(),
        modelTopologyType: "JSON",
      },
    };
  });
  await model.save(handler);
}

async function loadSavedModel() {
  const response = await fetch("/api/model");
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Não foi possível carregar o modelo.");

  const data = await response.json();
  const bytes = base64ToBytes(data.weightData);
  _model = await tf.loadLayersModel({
    load: async () => ({
      modelTopology: data.modelTopology,
      weightSpecs: data.weightSpecs,
      weightData: bytes.buffer,
    }),
  });
  return _model;
}

function sample(items, count) {
  const copy = items.slice();
  const size = Math.min(count, copy.length);
  for (let index = 0; index < size; index += 1) {
    const swap = index + Math.floor(Math.random() * (copy.length - index));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy.slice(0, size);
}

function createModel(inputDimension) {
  const model = tf.sequential();
  model.add(tf.layers.dense({ inputShape: [inputDimension], units: 64, activation: "relu" }));
  model.add(tf.layers.dense({ units: 32, activation: "relu" }));
  model.add(tf.layers.dense({ units: 1, activation: "sigmoid" }));
  model.compile({
    optimizer: tf.train.adam(0.01),
    loss: "binaryCrossentropy",
    metrics: ["accuracy"],
  });
  return model;
}

async function trainModel({ watchlistIds }) {
  post("progress", { progress: 5, message: "Lendo o catálogo" });
  const response = await fetch("/api/titles");
  if (!response.ok) throw new Error("Não foi possível ler o catálogo.");
  const { titles } = await response.json();

  const selected = new Set(watchlistIds);
  const watched = titles.filter((title) => selected.has(title.id));
  if (!watched.length) throw new Error("Marque pelo menos um título antes de treinar.");

  const vocabulary = buildVocabulary(titles);
  const userVector = meanVector(watched.map((title) => encodeTitle(title, vocabulary)));
  const negatives = sample(
    titles.filter((title) => !selected.has(title.id)),
    watched.length * 4,
  );

  const inputs = [];
  const labels = [];
  for (const title of [...watched, ...negatives]) {
    inputs.push([...userVector, ...encodeTitle(title, vocabulary)]);
    labels.push(selected.has(title.id) ? 1 : 0);
  }

  post("progress", { progress: 15, message: "Treinando a rede" });
  const xs = tf.tensor2d(inputs);
  const ys = tf.tensor2d(labels, [labels.length, 1]);
  if (_model) _model.dispose();
  _model = createModel(inputs[0].length);

  await _model.fit(xs, ys, {
    epochs: EPOCHS,
    batchSize: Math.min(32, inputs.length),
    shuffle: true,
    callbacks: {
      onEpochEnd: (epoch, logs) => {
        const accuracy = logs.acc ?? logs.accuracy ?? 0;
        post("log", {
          epoch: epoch + 1,
          epochs: EPOCHS,
          loss: logs.loss,
          accuracy,
        });
        post("progress", {
          progress: 15 + Math.round(((epoch + 1) / EPOCHS) * 65),
          message: `Época ${epoch + 1} de ${EPOCHS}`,
        });
      },
    },
  });
  xs.dispose();
  ys.dispose();

  post("progress", { progress: 85, message: "Gravando vetores no LanceDB" });
  const items = titles.map((title) => ({
    id: title.id,
    title: title.title,
    type: title.type,
    year: title.year || 0,
    rating: title.rating,
    duration: title.duration,
    genres: title.listedIn,
    description: (title.description || "").slice(0, 280),
    poster: title.poster || "",
    vector: encodeTitle(title, vocabulary),
  }));

  const saved = await fetch("/api/vectors", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
  });
  if (!saved.ok) {
    const body = await saved.json().catch(() => ({}));
    throw new Error(body.error || "Não foi possível gravar os vetores.");
  }

  post("progress", { progress: 94, message: "Salvando o modelo" });
  await saveModel(_model);
  post("progress", { progress: 100, message: "Modelo pronto" });
  post("complete", { trainedOn: watched.length, negatives: negatives.length });
}

function predict({ userVector, candidates }) {
  if (!_model) throw new Error("Treine o modelo antes de recomendar.");
  if (!candidates?.length) throw new Error("O índice não devolveu candidatos.");

  const inputs = candidates.map((candidate) => [...userVector, ...candidate.vector]);
  const xs = tf.tensor2d(inputs);
  const prediction = _model.predict(xs);
  const scores = prediction.dataSync();
  xs.dispose();
  prediction.dispose();

  const results = candidates
    .map((candidate, index) => ({
      id: candidate.id,
      title: candidate.title,
      type: candidate.type,
      year: candidate.year,
      rating: candidate.rating,
      duration: candidate.duration,
      genres: candidate.genres,
      description: candidate.description,
      poster: candidate.poster || "",
      distance: candidate.distance,
      score: scores[index],
    }))
    .sort((left, right) => right.score - left.score);

  post("predictions", { results });
}

const handlers = {
  train: trainModel,
  predict,
};

self.onmessage = (event) => {
  const { action, ...data } = event.data || {};
  const handler = handlers[action];
  if (!handler) return;
  Promise.resolve(handler(data)).catch((error) => {
    post("error", { message: error.message || "Falha no worker." });
  });
};

loadSavedModel()
  .then((model) => post("ready", { modelReady: Boolean(model) }))
  .catch((error) => post("error", { message: error.message }));
