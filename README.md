# Cartaz

Duas recomendações no mesmo site.

**Filmes** mostra um catálogo com capas. Você marca o que já viu, treina uma rede neural no navegador e recebe 10 sugestões. Na hora de recomendar, o sistema busca os 10 títulos mais próximos no banco vetorial e o modelo reordena só esses 10.

**Pokémon** pede 3 tipos. A partir da tabela de fraquezas, monta um time de 6: um Pokémon de cada tipo escolhido e mais três que cobrem o que esses tipos não aguentam.

## O que usamos

- [TensorFlow.js](https://www.tensorflow.org/js) para treinar e rodar o `predict` no navegador
- [LanceDB](https://lancedb.com/) para guardar os vetores dos títulos e buscar os vizinhos
- [TMDB](https://www.themoviedb.org/) para a lista de filmes e séries, já com capa
- [PokéAPI](https://pokeapi.co/) para tipos, danos e sprites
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

Abra http://localhost:3000. No topo, alterne entre Filmes e Pokémon.
