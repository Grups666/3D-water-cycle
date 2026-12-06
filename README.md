# Interactive 3D Water Cycle

**Live Demo:** https://grups666.github.io/3D-water-cycle/

An interactive 3D diagram of Earth's global water cycle depicting **6 basin control volumes**, **15 global water storage pools**, and **18 natural and anthropogenic fluxes** with multi-scale stratigraphic inspection.

![Interactive 3D Water Cycle — Modules Assembled vs Modules Exploded](./assets/images/overview.png)

## Features

- **Multi-Scale 3D Basin Deconstruction**
  - **Assembled & Exploded Views:** Switch between the coupled global basin and 6 separated hydrological control volumes (*Atmosphere*, *Cryosphere*, *Watershed & Runoff*, *Human Water Use*, *Groundwater*, and *Coast & Ocean*).
  - **Internal Layer Inspection:** Isolate any control volume to expand its internal subsurface strata, cryospheric zones, and upstream/downstream flux pathways.
  - **Guided Interactive Tutorial:** Built-in 5-step interactive walkthrough covering 3D navigation, pool inspection, module separation, stratigraphic layers, and quantitative reference tables.
- **Scientific Grounding**
  - **Global Pools & Fluxes:** U.S. Geological Survey (USGS) *The Water Cycle* (2022) & Abbott et al. (*Nature Geoscience*, 2019, 12, 533–540).
  - **Human Water Use:** USGS Circular 1441 (Dieter et al., 2018).
  - **Subsurface Zones:** USGS Water-Supply Paper 2220 (Heath, 1983).
  - **Hydrological Terminology:** WMO / UNESCO *International Glossary of Hydrology* (WMO-No. 385, 2012) & NOAA.

## Project Structure

```text
├── index.html                  # Application entry point & quantitative reference tables
├── src/
│   ├── css/
│   │   ├── water-cycle.css     # Stage, legend, inspector, and data table styles
│   │   └── tutorial.css        # Guided walkthrough overlay styles
│   └── js/
│       ├── water-cycle.js      # Three.js procedural terrain, shaders, and ontology engine
│       └── tutorial.js         # Interactive 5-step walkthrough controller
├── assets/
│   ├── images/                 # Overview and preview imagery
│   └── vendor/                 # Vendored Three.js ES modules (zero build step)
└── LICENSE                     # MIT License
```

## Local Preview

Serve the repository root over any static HTTP server:

```bash
python -m http.server 8080
```

Open `http://localhost:8080/`.

## License

Released under the [MIT License](./LICENSE).
