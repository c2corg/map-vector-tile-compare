# map-vector-tile-compare (résumé en français)

Compare deux jeux de tuiles vectorielles et/ou deux styles MapLibre côte à côte, dans une page
statique : https://c2corg.github.io/map-vector-tile-compare/ . Rien n'est envoyé à un serveur :
les fichiers locaux sont lus dans le navigateur. La documentation complète est en anglais :
[README.md](README.md).

Cet outil fait évoluer la page de comparaison `tilemaker/test/compare/` de cartes/serveur
(#172) : même barre du haut, même rideau (maplibre-gl-compare), même panneau « Couches
(source-layer) », même inspecteur au clic, même mode diff « ajouts seulement ».

- **Deux côtés A et B**, chacun avec ses tuiles (URL PMTiles ou fichier `.pmtiles` local,
  gabarit `{z}/{x}/{y}`, TileJSON) et son style : **générique** (généré à partir des
  `vector_layers`), **exemple** (instantané du style cartes.app « outdoors »), URL ou
  **fichier local**. Cliquer sur une pastille `A: …` ouvre le panneau de configuration.
- **Servir ses tuiles** : il faut le support des requêtes HTTP Range et CORS, par exemple
  `tools/serve-pmtiles.sh /tmp/tm-test 8090` (`npx http-server --cors`), puis
  `http://localhost:8090/base.pmtiles`. Safari bloque `http://localhost` depuis le site https :
  utiliser le sélecteur de fichier, ou lancer l'outil en local (`npm ci && npm run dev`).
- **Style local** : un `glyphs` relatif au fichier (ex. camptopo `../fonts/{fontstack}/{range}.pbf`)
  ne peut pas être résolu ; il est remplacé par des polices de repli, et un `sprite` relatif est
  retiré (icônes absentes). L'outil le signale.
- **Style cartes.app** : instantané régénéré par `node tools/fetch-prod-style.mjs` ; les couches
  relief/courbes (`dem-shared://`, `dem-contour://`) sont retirées, sans sprite (icônes ajoutées
  au runtime par l'appli).
- **Diff** : *best-effort*, sur les éléments rendus dans la vue actuelle, appariés par
  `osm_id`/`id`, sinon par (nom, classe, première coordonnée arrondie à 1e-5°). Un élément
  déplacé ou modifié apparaît comme supprimé + ajouté.
- **Démo** : « Ouvrir la démo » charge une vraie paire avant/après (vallée de Chamonix,
  cartes/serveur#172), copiée depuis la branche orpheline `demo-data` dans `demo/` par le
  workflow Pages (`npm run demo:fetch` en local ; après une mise à jour de `demo-data`, lancer
  `gh workflow run pages.yml`). Données © contributeurs OpenStreetMap, licence ODbL :
  l'attribution s'affiche sur la carte. Les données synthétiques des tests restent dans le menu
  `▾` (`?demo=fixtures`).
- Les anciens liens (`#z/lat/lon`, `?pmtilesBaseUrl=`, `?pmtilesAfterUrl=`, `?style=prod`) sont
  toujours compris. Interface en anglais et en français (`?lang=fr`).
