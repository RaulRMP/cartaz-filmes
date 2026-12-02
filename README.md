# Cartaz

Recomenda filmes e séries a partir do que você já viu.

O catálogo chega com capas. Você marca os títulos, treina uma rede neural no navegador e recebe 10 sugestões. Na hora de recomendar, o sistema busca os 10 títulos mais próximos no banco vetorial e o modelo reordena só esses 10.

## O que usamos

- [TensorFlow.js](https://www.tensorflow.org/js) para treinar e rodar o `predict` no navegador
- [LanceDB](https://lancedb.com/) para guardar os vetores dos títulos e buscar os vizinhos
- [TMDB](https://www.themoviedb.org/) para a lista de filmes e séries, já com capa
- Node.js no servidor que entrega o catálogo e o banco vetorial

## Como rodar

Crie um arquivo `.env` na raiz com uma chave gratuita do TMDB:

```
TMDB_API_KEY=sua_chave
```

A chave sai em [themoviedb.org/settings/api](https://www.themoviedb.org/settings/api).

```
npm install
npm start
```

Abra http://localhost:3000.
