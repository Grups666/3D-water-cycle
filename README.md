# Interactive 3D Water Cycle

**Live Demo:** https://grups666.github.io/3D-water-cycle/

A multi-scale, zero-dependency interactive 3D diagram of Earth's global water cycle—depicting **15 global water storage pools**, **18 natural and anthropogenic fluxes**, and **6 deconstructible basin modules** with progressive sub-layer inspection.

![Interactive 3D Water Cycle — Modules Assembled vs Modules Exploded](./readme-overview.png)

## Highlights

- **Two-Stage 3D Basin Deconstruction**
  - **Macro Assembled / Exploded View:** Separate the coupled basin into 6 hydrological control volumes (*Atmosphere*, *Cryosphere*, *Watershed & Runoff*, *Human Water Use*, *Groundwater*, and *Coast & Ocean*).
  - **Sub-Layer Inspection:** Isolate any basin module to inspect its internal stratigraphic layers, phase fluxes, and upstream/downstream topological links.
- **Authoritative Scientific Grounding**
  - **Global Pools & Fluxes (L0):** U.S. Geological Survey (USGS) *The Water Cycle* (2022) & Abbott et al. (*Nature Geoscience*, 2019, 12, 533–540).
  - **Human Water Use:** USGS Circular 1441 (Dieter et al., 2018).
  - **Subsurface Zones:** USGS Water-Supply Paper 2220 (Heath, 1983).
  - **Runoff, Cryosphere & Coastal Mixing:** WMO / UNESCO *International Glossary of Hydrology* (WMO-No. 385, 2012) & NOAA.
- **Zero Build Step:** Pure static ES Modules + Three.js (`vendor/`), ready to run directly on GitHub Pages or any static HTTP server.

## Local Preview

```bash
python -m http.server 8080
```

Then open `http://localhost:8080/`.

## License

Released under the [MIT License](./LICENSE).