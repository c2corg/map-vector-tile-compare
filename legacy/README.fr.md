## Page de comparaison visuelle (`compare/`)

`compare/index.html` affiche `base.pmtiles` (avant) et `after.pmtiles` (après)
côte à côte (MapLibre GL + protocole `pmtiles` + `maplibre-gl-compare`, tout
chargé depuis des CDN — aucun `npm install` dans le dépôt). Elle ne dépend
d'aucun autre dépôt (en particulier pas de `../camptopo` : l'ancienne version
de cette page allait y chercher le style camptopo, ce n'est plus le cas).

```sh
./serve.sh start    # sert les pmtiles (port 8090) et compare/ (port 8089)
# ouvrir l'URL affichée, http://localhost:8089/
./serve.sh stop
```

### Styles disponibles (boutons en haut de page)

- **générique** (par défaut) : généré en JavaScript à partir des métadonnées
  PMTiles de chaque archive (`vector_layers`, lues via `pmtiles.PMTiles(...).getMetadata()`) :
  une couche fill/line/circle par source-layer (filtrée par type de géométrie),
  coloriée par un hash du nom de la couche, plus des labels sur le champ `name`
  quand il existe dans les métadonnées (points et lignes, pas les polygones).
  Si les métadonnées sont indisponibles, repli sur une liste de source-layers
  connue du schéma (`place`, `transportation`, `poi`, etc.).
- **cartes.app (prod)** : charge `compare/cartes-app-outdoors.style.json`, un
  instantané figé du style `outdoors` tel que servi par https://cartes.app, où
  la source vectorielle `openmaptiles` est remplacée par le pmtiles local (voir
  `fetch-prod-style.mjs` ci-dessous). **Ce que ça teste vraiment** : le rendu
  avec le *vrai* style de prod (couleurs, règles de zoom, labels), mais pas à
  l'identique : pas de sprite (l'appli n'en déclare pas dans son style, les
  icônes sont ajoutées au runtime par le code React, absent ici — attendu,
  pas une régression), et les couches reliefs/contours/incendies utilisent des
  protocoles internes à l'appli (`dem-shared://`, `dem-contour://`, service
  météo) indisponibles ici : elles ne s'afficheront pas (erreurs réseau/protocole
  silencieuses, sans impact sur le reste).
- **local (fichier)…** : ouvre un sélecteur de fichier pour charger n'importe
  quel `style.json` (ex. `camptopo-styles/base/dist/base.json` d'un checkout
  voisin de camptopo) ; la source vectorielle nommée `openmaptiles` (ou la
  première source de type `vector` trouvée) est remplacée par le pmtiles local,
  exactement comme pour le style de prod. Un `glyphs`/`sprite` **relatif** dans
  le fichier (ex. camptopo : `../fonts/{fontstack}/{range}.pbf`, pensé pour être
  résolu à côté du fichier, pas depuis cette page) ne peut pas être résolu —
  pire, un `glyphs` relatif inatteignable bloquait silencieusement le chargement
  de *toutes* les données (pas seulement les labels : une tuile avec une seule
  couche `symbol` en échec ne remontait plus aucune feature, même sur des
  source-layers sans rapport). La page détecte ce cas et substitue le `glyphs`
  de cartes.app (prod) — un remplacement, pas le vrai glyphs du style chargé,
  mais qui évite le blocage — et retire un `sprite` relatif (pas de substitut
  fiable : icônes absentes plutôt que fausses). Signalé dans le statut en bas
  de page.

Dans les trois cas, la vue (centre/zoom, conservée dans le hash `#z/lat/lon` de
l'URL) et le curseur de comparaison ne bougent pas au changement de style.

### Régénérer `cartes-app-outdoors.style.json`

cartes-app-web construit son style en TypeScript (`app/styles/base.ts`,
`baseStyle('outdoors')`) et ne sert aucun `style.json` statique : il n'y a donc
rien à récupérer par un simple `fetch`. Le fichier commité est un instantané
ponctuel de `map.getStyle()` obtenu en pilotant le site déployé avec Playwright
(l'instance MapLibre n'étant pas exposée en global, on la retrouve en parcourant
l'arbre de fibers React depuis le `<canvas>` — voir les commentaires du script).
cartes-app-web est sur `maplibre-gl` 6.21.0 (bien plus récente que la version
pinnée par `index.html`, 4.7.1, choisie car la v6 n'a plus de bundle `<script>`
global/UMD, ESM uniquement) : le script retire donc aussi, après coup, les
quelques propriétés de style-spec que notre version plus ancienne ne connaît
pas encore (ex. `fill-extrusion-rounded-corner-distance`), sous peine de voir
le style entier rejeté à la validation.

```sh
cd compare
npm install --no-save playwright && npx playwright install chromium
node fetch-prod-style.mjs   # écrase cartes-app-outdoors.style.json (~125 Ko)
```

À relancer si le style de prod change significativement (nouvelles couches,
palette...). Le fichier est volontairement minifié (pas de `npm install` dans
le dépôt pour le lire, mais pas la peine de l'alourdir) ; ne pas l'éditer à la
main, le régénérer.

### Autres fonctionnalités de la page

- **Panneau de couches** (à droite) : une case à cocher par `source-layer`
  (regroupe toutes les couches de style qui en dépendent, dans les deux
  cartes), pour isoler visuellement une couche. Reconstruit après chaque
  changement de style.
- **Inspecteur au clic** : cliquer sur un élément (dans la moitié avant ou
  après) ouvre une popup listant, pour chaque élément à cet endroit, son
  `source-layer`, son type de géométrie et toutes ses propriétés (`mz`, `rank`,
  `class`, `subclass`, `ele`...). Le curseur devient une main au survol d'un
  élément. Le zoom courant est affiché en continu dans la barre du haut.
- **Mode diff** (case à cocher "diff (ajouts seulement)") : surligne en
  magenta les éléments visibles dans "après" mais absents de "avant", dans la
  vue actuelle. *Best-effort*, annoncé comme tel dans l'UI : comparaison par
  `source-layer` + `osm_id`/`id` s'ils existent dans les propriétés, sinon par
  (nom, classe, géométrie arrondie à 1e-5°) ; ne traite que les points et les
  lignes (pas les polygones) ; un élément simplement déplacé ou dont un
  attribut a changé apparaîtra à tort comme un ajout.

Changer de secteur : `?lon=...&lat=...&z=...` (ou directement le hash
`#z/lat/lon`, mis à jour en continu). Forcer le style de prod au chargement :
`?style=prod`.

### Constat du lot #172 (POI montagne, via ferrata, massifs)

Le style camptopo (`camptopo-styles/base/dist/base.json`, hors de ce dépôt) a
depuis été mis à jour pour exploiter ces nouvelles données (voir l'historique
de camptopo) : ce constat initial n'est plus d'actualité, gardé pour mémoire.
Utiliser le style **local (fichier)…** ci-dessus pour comparer visuellement
avec un checkout de camptopo.

Voir aussi le commit local (non poussé) alignant le minzoom de
`highway=via_ferrata` sur celui des autres chemins dans les tuiles (`pathValues`
dans `process-openmaptiles.lua`) : il montrait auparavant à z10, bien avant les
autres chemins (z14).

