# Demo data for map-vector-tile-compare

This orphan branch holds only the demo tile sets. It shares no history with
`main`. The Pages workflow (`.github/workflows/pages.yml`) copies these files to
`dist/demo/`, so the deployed tool serves them from its own origin (no CORS
needed, HTTP Range supported by GitHub Pages). They back the "Open the demo"
button and `demo.json`.

| File | Content |
|---|---|
| `base.pmtiles` | Chamonix valley, z0–14, MVT, Cartes (OpenMapTiles-derived) schema, **before** cartes/serveur#172 |
| `after.pmtiles` | same area, **after** #172 (mountain POIs at low zoom, massif and glacier names, via ferrata) |
| `demo.json` | the demo preset: both sides, generic style, initial view |

Area: XYZ tile z10/531/364, bbox `6.6796875,45.82879925,7.03125,46.07323063`.

## Provenance

Built on 2026-12-22/23 with `tilemaker/test/build.sh` from
[codeberg.org/cartes/serveur](https://codeberg.org/cartes/serveur) (MVT
encoding forced for the test builds; production uses MLT). Input: the
openstreetmap.fr Haute-Savoie extract, cut to the bbox above with
`tilemaker/test/prepare-data.sh`. `after.pmtiles` refreshed on 2026-12-24
with the PR's `node_keys` fix: `mountain_pass=yes`, `emergency=mountain_rescue`,
`man_made=water_point` and `climbing=crag` nodes were silently dropped before it.

To refresh: rerun those scripts, then replace the files on this branch with a
new commit (or an amended one, so clones stay small).

## License

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright),
available under the [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
These tiles are a Produced Work / Derivative Database of OpenStreetMap: any
redistribution must keep this attribution. The tool shows it on the map when
the demo is open.
