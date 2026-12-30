<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/logo-white.svg">
  <img src="public/logo.svg" alt="PlaceCheck" width="360">
</picture>

### What’s it like to live here? Open area reports for any address in the Philippines, with every figure traced to its source.

[![License: MIT](https://img.shields.io/badge/license-MIT-0A44BD?style=flat-square)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%E2%89%A5%2022-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white)](package.json)
[![WCAG 2.2 AA target](https://img.shields.io/badge/WCAG-2.2%20AA%20target-0A44BD?style=flat-square)](#accessibility-privacy-and-security)

[![React](https://img.shields.io/badge/React-19-149ECA?style=flat-square&logo=react&logoColor=white)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vite.dev)
[![MapLibre](https://img.shields.io/badge/MapLibre%20GL-6-396CB2?style=flat-square&logo=maplibre&logoColor=white)](https://maplibre.org)
[![PMTiles](https://img.shields.io/badge/PMTiles-4-0C1B33?style=flat-square)](https://protomaps.com/docs/pmtiles)
[![Vitest](https://img.shields.io/badge/Vitest-5-6E9F18?style=flat-square&logo=vitest&logoColor=white)](https://vitest.dev)

**PlaceCheck** · [Open data](#open-data) · [Methodology](#data-sources-and-integrity) · [Contributing](#contributing)

</div>

> [!IMPORTANT]
> PlaceCheck is an independent, open-source civic-tech project. It is not a government website and has no affiliation with the PSA, PNP, Project NOAH or any government agency. Figures describe areas, not the safety of a place or the conduct of any person: check them against the publisher before you rely on them.

---

## Contents

- [Overview](#overview)
- [Features](#features)
- [Technology stack](#technology-stack)
- [Architecture](#architecture)
- [Data sources and integrity](#data-sources-and-integrity)
- [Accessibility, privacy and security](#accessibility-privacy-and-security)
- [Getting started](#getting-started)
- [Testing](#testing)
- [Project structure](#project-structure)
- [Configuration and deployment](#configuration-and-deployment)
- [MCP server](#mcp-server)
- [Open data](#open-data)
- [Known limitations](#known-limitations)
- [Contributing](#contributing)
- [Licences and acknowledgements](#licences-and-acknowledgements)

## Overview

Type an address, barangay or coordinates and PlaceCheck builds an area report: schools, hospitals and clinics, transport and amenities nearby, barangay population and age structure, poverty and home prices for the wider area, flood and landslide hazard at the exact point, a labelled noise estimate and regional crime context. The home page map shades every province and town by schools, amenities, hospitals or population density, and every region by crime (from CrimeWatch). Each section says how close its figure gets to the address (the point, the barangay, the city or only the region), and where open data doesn’t exist, the report says so instead of guessing.

It is a static site with no backend. Hazards, map features, boundaries and crime figures are read straight from their publishers in the browser; the census is converted once and served as static JSON.

| | |
|---|---|
| **Coverage** | Nationwide: 18 regions, 1,642 cities and municipalities, 42,041 barangays (PSGC 3Q 2026) |
| **Point data** | Project NOAH hazards and OpenStreetMap features, read per address |
| **Hosted data** | 2020 census by barangay, age and sex, as 1,643 small JSON files (about 9 MB); BIR zonal values for 1,603 cities and municipalities, one JSON file each plus an index (about 31 MB, 6.7 MB gzipped), and a summary file per town without the entries (about 4.8 MB) |
| **Principles** | Every figure sourced · show figures at the level they’re published · estimates labelled · no rankings or safety scores |

## Features

| Area | What it offers |
|---|---|
| **Address search** | Google Places autocomplete when a key is configured, Nominatim otherwise; pasted `lat, lon` works too. The report flags street- or area-level matches. |
| **Area report** | Environment, air quality, crime, people, transport, amenities, schools, noise, affluence, housing and BIR zonal values (the barangay's median per m² by land class against its city's), each tagged *Open data*, *Wider area*, *Estimate* or *Not yet available*, with an at-a-glance summary and a map of the boundary and nearby facilities. |
| **Zonal values map** | `/zonal/`: BIR zonal values per m² shaded dark green (lower) to red (higher), from provinces down to towns, barangays and, where a schedule's street names match OpenStreetMap, the streets themselves. Residential, commercial, industrial, agricultural or all land; towns and barangays compared within their region by default, or nationwide. Every entry links to the BIR file, worksheet and row it comes from. |
| **Places directory** | Region → province or NCR district → city or municipality, with nested PSGC URLs (`/places/0700000000/0702200000/0731100000/`). City pages show census figures, zonal values, regional crime and a sortable table of every barangay (with its residential zonal value), each linking to its report. |
| **Open data** | The converted census as static JSON by PSGC code, plus a city-level index. |
| **Trust pages** | Methodology, data sources, privacy, accessibility and about, each with an on-page contents list. |

## Technology stack

| Layer | Technology | Role |
|---|---|---|
| UI | **React 19** | Single-page app with a small History API router (`src/lib/router.tsx`) |
| Language | **TypeScript 7** (strict) | App, data scripts’ shared logic and tests |
| Styling | **Tailwind CSS 4** | BetterGov design tokens (`ed-*`), Figtree, Inter and JetBrains Mono |
| Build | **Vite 8** | Dev server, bundling, code splitting for the map |
| Maps | **Google Maps JavaScript API** or **MapLibre GL 6** | Google map when Google supplies the search (its terms require it); MapLibre on OpenStreetMap tiles otherwise |
| Vector tiles | **pmtiles**, **@mapbox/vector-tile**, **pbf** | HTTP range reads of single tiles from NOAH and OSM archives on Hugging Face |
| Boundaries | **topojson-client** | PSGC hierarchy, one small TopoJSON file per level |
| Data pipeline | **Node.js ≥ 22**, **exceljs** | Streams the census spreadsheet into per-city JSON |
| Tests and lint | **Vitest 5**, **oxlint** | Geometry, matching, census conversion, heuristics |

## Architecture

```mermaid
flowchart LR
  Q["Address"] --> G["Google Places<br/>or Nominatim"]
  G --> P(("lat, lon"))
  P --> L["PSGC boundaries<br/>region → province → city → barangay"]
  P --> H["Project NOAH PMTiles<br/>one z14 tile per hazard layer"]
  P --> O["ph-osm-pmtiles<br/>z12 tiles within 1 km"]
  L --> C["CrimeWatch<br/>regional indicators, city population"]
  L --> S[("/data/pop2020/<br/>static census JSON")]
  H & O & C & S --> R["Area report<br/>sections fill in as each source answers"]
  X["HDX census XLSX"] -.->|npm run data| S
```

- **Progressive, independent loading.** Each report section is its own request (`src/lib/report.ts`); one slow or failing source never blocks the rest, and each failure is shown in place.
- **Read only what the point needs.** Hazards and OSM features come from single vector tiles fetched by HTTP range request, not whole datasets or rate-limited query APIs.
- **One join key.** Boundaries, census files and directory URLs all use 10-digit PSGC codes. The only name-based join (CrimeWatch population) is labelled as such and flags suspect matches.

## Data sources and integrity

| Source | Publisher | Used for | Level | Licence |
|---|---|---|---|---|
| [Project NOAH hazard maps](https://huggingface.co/datasets/bettergovph/project-noah-hazard-maps) | UP NOAH Center, mirrored by BetterGov.PH | Flood (5, 25, 100-year), landslide, debris flow, storm surge | Point | ODbL |
| [OpenStreetMap HOT exports](https://huggingface.co/datasets/bettergovph/ph-osm-pmtiles) | OSM contributors, tiled by BetterGov.PH | Transport, amenities, schools, noise inputs | Point, 1 km | ODbL |
| [PSGC boundaries](https://github.com/faeldon/philippines-json-maps) | NAMRIA and PSA via OCHA | Locating the point, directory | Region to barangay | CC BY-IGO |
| [2020 Census of Population and Housing](https://data.humdata.org/dataset/popn-single-year-age-sex-and-barangay-census-2020) | PSA, via HDX | Population, age, sex | Barangay | CC BY |
| [CrimeWatch open data](https://crimewatch.bettergov.ph/data/) | BetterGov.PH, from PNP, PSA and SWS | Crime indicators, 2024 city population | Region; city | CC BY 4.0 |
| [Small Area Poverty Estimates](https://psa.gov.ph/statistics/poverty-sae/stat-tables) | PSA | Affluence (poverty incidence, 2018 to 2023) | City/municipality | PSA terms |
| [Residential Property Price Index](https://www.bsp.gov.ph/Media_And_Research/RPPI/RPPI-Report-2026-Q1.pdf) | Bangko Sentral ng Pilipinas | Housing (median prices, Q1 2026) | Five BSP areas | BSP terms |
| [Critical facilities](https://huggingface.co/datasets/bettergovph/critical-facilities) | UP WebGIS, via BetterGov.PH | Hospitals and health facilities per city | Point, city | Licence to confirm |
| [Accredited YAKAP clinics](https://www.philhealth.gov.ph/partners/providers/facilities/accredited/YAKAP.pdf) | PhilHealth | YAKAP (primary care) clinics per city/municipality | City/municipality (no coordinates) | Public list; no licence stated |
| [GeoNames postal codes](https://www.geonames.org/postal-codes/) | GeoNames, following the PHLPost ZIP code list | ZIP codes on place pages, ZIP search | City/municipality; post office area in Metro Manila and a few cities | CC BY 4.0 |
| [BIR zonal values](https://www.bir.gov.ph/zonal-values) | Bureau of Internal Revenue (Department Orders per RDO); PSGC codes added in the zonal-values site-build handover; raw files and Parquet tables mirrored by BetterGov.PH on [Hugging Face](https://huggingface.co/datasets/bettergovph/bir-zonal-values) | Zonal values map | Street or zone within a barangay; averaged to barangay, town, province | BIR terms (public schedules) |
| [World Air Quality Index](https://aqicn.org/api/) (optional, live) | WAQI Project, from monitoring networks | Air quality right now at the nearest station | Station within 25 km | WAQI API terms (live only, attribution) |
| [Philippine Cities Air Quality Index Data](https://www.kaggle.com/datasets/bwandowando/philippine-cities-air-quality-index-data-2026) | OpenWeather Air Pollution API, collected by BwandoWando on Kaggle | Air quality (last 12 months, hourly) | About 140 modelled points | ODbL (© OpenWeather); Kaggle copy CC0 |

Rules the code follows:

- **Level honesty.** Crime is published only to the region, so the report titles it “Regional context” and says no local figures exist. Hazards reading “None mapped” mean no NOAH polygon covers the point, not that it is safe.
- **Code vintages reconciled.** The 2020 census predates the 2026 PSGC: Negros Occidental, Negros Oriental and Siquijor are moved to the Negros Island Region (18), Sulu to Region IX (09), and Manila’s sub-municipalities rolled up to the city. Covered by unit tests.
- **Suspect data flagged, not shown as fact.** CrimeWatch’s population table repeats one set of figures for some same-named municipalities; those are marked.
- **Points placed by coordinates, not names.** 16 of the air quality dataset's points were geocoded to a same-named place elsewhere (its "Antipolo" is in Nueva Ecija, "Dagupan" in Cagayan). Each point is named after the city or municipality its coordinates fall in, and a report says when it is showing a point in another town and how far away.
- **ZIP codes matched carefully, not guessed.** GeoNames' old PSGC codes don't match today's, so each ZIP is matched to a town by name within its province, then by where its point falls, but only for GeoNames' better-placed points; its estimated points often sit in the next town. Renamed towns and institutions with a known town are fixed by hand in `data/manual/postal-overrides.json` with a reason for each. The handful that stay ambiguous (a zone split between two towns) are left out rather than guessed. Post office area names are as GeoNames lists them, and some are dated (Fort Bonifacio is still under Makati there).
- **YAKAP clinics placed by town, not guessed to a point.** PhilHealth's PDF gives a street and municipality but no coordinates, so each clinic is matched to a city or municipality by its province heading and MUNICIPALITY column (exact name, then the name in brackets, then a one- or two-letter spelling difference); former, abbreviated and misfiled names are fixed by hand in `data/manual/yakap-overrides.json` with a reason for each. Wrapped cells are given to the row they are centred on, and the build stops if the PDF's columns move.
- **Estimates labelled.** Noise is a proximity heuristic (major roads, rail, airports, nightlife) and carries an *Estimate* tag.

## Accessibility, privacy and security

| | |
|---|---|
| **Accessibility** | WCAG 2.2 AA is the target, not yet an audited claim. Keyboard-operable search suggestions (ARIA combobox) and sortable tables; hazard levels in words as well as colour; everything on the map also listed in text; no sideways scrolling at 375 px. |
| **Privacy** | No accounts. Visits are counted with Google Analytics through Google Tag Manager (GTM-W54ZRWQS in `index.html`, never on localhost), and only after the visitor accepts in the consent bar (`src/components/ConsentBar.tsx`; choice kept in localStorage, “Cookie settings” in the footer reopens it). Declining later clears the `_ga` cookies and reloads without the tag. In-app page views are sent without the searched address. Search text goes to Google or Nominatim; map tiles and data load directly from their hosts. A report’s address is in its URL so it can be shared. |
| **Security** | Static output only. The Google key is a browser key and ships in the bundle: restrict it by HTTP referrer and to the Maps JavaScript API and Places API (New). |

## Getting started

**Requirements:** Node.js 22 or newer and npm.

```bash
npm install
cp .env.example .env   # optional: add VITE_MAP_API_KEY for Google search and maps
npm run dev            # http://localhost:5173
```

Without a Google key the site works fully on Nominatim and OpenStreetMap.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Type-check, build the static site into `dist/`, then prerender every page with its metadata (`scripts/build-seo.mjs`) |
| `npm run preview` | Serve `dist/` |
| `npm run data` | Convert every hosted dataset from cached downloads in `data/raw/` (downloads only what's missing) |
| `npm run data -- census` | Census only: `public/data/pop2020/{psgc}.json` and `index.json` |
| `npm run data -- index` | Rebuild only the census city index from existing files |
| `npm run data -- poverty` | PSA small area poverty estimates from the workbooks in `data/raw/` (names containing "sae"), matched to current PSGC codes: `public/data/poverty/sae.json` |
| `npm run data -- housing` | BSP property prices from `data/manual/bsp-rppi.json` (transcribed from the quarterly PDF), with every city mapped to its BSP area: `public/data/housing/rppi.json` |
| `npm run data -- places` | Region, province and city/municipality names and PSGC codes for place search: `public/data/places/index.json` |
| `npm run data -- postal` | ZIP codes: downloads GeoNames' Philippine postal file (`PH.zip`) into `data/raw/` and matches each ZIP to a city or municipality, by name first, then by the town its point falls in, with hand-checked fixes in `data/manual/postal-overrides.json`: `public/data/postal/zip.json`. Institutional ZIPs (camps, agencies, PO boxes) are left out and unmatched rows are listed in the manifest. Part of plain `npm run data`; `--force` downloads a fresh copy. |
| `npm run data -- air` | Air quality: downloads each month's files from the Kaggle datasets into `data/raw/air/` (about 9 MB a month, only new or changed files), summarises the last 12 complete months per point and places each point in its city/municipality: `public/data/air/aqi.json`. Not part of the default run. Works without a Kaggle account; set `KAGGLE_API_TOKEN`, or `KAGGLE_USERNAME` and `KAGGLE_KEY`, or keep `~/.kaggle/kaggle.json`, if anonymous downloads get rate-limited. Run it monthly. |
| `npm run data -- health` | Health facilities for the report's Hospitals and clinics section: downloads BetterGov's critical-facilities file (UP WebGIS, about 9 MB) into `data/raw/` and splits it into 0.2° cells, `public/data/health/cells/{x}_{y}.json` plus `index.json`, so a report reads only the few cells around its point. Also part of plain `npm run data`; skips the rebuild when the source hasn't changed (`--force` downloads a fresh copy). Licence still being confirmed with BetterGov.PH, so these files aren't offered as an Open data download. |
| `npm run data -- zonal` | BIR zonal values from the zonal-values site-build handover (`zonal_values_site_build_*.zip` in `data/raw/`, or `--zonal=<path>`; BIR doesn't publish it as one file, and the 2026-12-07 handover is under `raw/` in [bettergovph/bir-zonal-values](https://huggingface.co/datasets/bettergovph/bir-zonal-values)). Keeps each town's schedule in force (the newest worksheet per RDO), reads the current value from each row, ties uncoded rows and zones to a town or barangay by name only when exactly one fits, drops old worksheets the handover tied to the wrong town, and writes `public/data/zonal/index.json` (averages and the map's colour cuts, nationwide and per region) plus `public/data/zonal/towns/{psgc}.json` and the slim `public/data/zonal/summary/{psgc}.json` that area reports, city pages and the MCP server read. `npm run data -- zonal-summary` rewrites just the summaries from the town files, for when the handover ZIP isn't at hand. Not part of the default run or the monthly refresh; rerun it when a new handover arrives (`--force` rebuilds an unchanged one). |
| `npm run data -- yakap` | PhilHealth's accredited YAKAP clinics: downloads the monthly PDF into `data/raw/`, reads every row (about 4,300) and matches each to a city or municipality, with hand-checked fixes in `data/manual/yakap-overrides.json`: `public/data/yakap/clinics.json` (every clinic) and `public/data/yakap/towns/{psgc}.json` (one town's clinics, for area reports). Part of plain `npm run data` and the monthly refresh; `--force` downloads a fresh copy. |
| `npm run build:vercel` | `npm run build`, then bundle the MCP server and write Vercel's Build Output API folder (`.vercel/output`) |
| `npm run mcp:dev` | MCP server over Streamable HTTP at `http://localhost:8787/mcp` |
| `npm run mcp:stdio` | MCP server over stdio, for desktop clients |
| `npm run typecheck` | `tsc -b` |
| `npm run lint` | oxlint |

## Testing

| Command | Suite |
|---|---|
| `npm test` | Vitest: MCP place search, PSGC lookup, response shaping and the HTTP endpoint (`mcp/__tests__`); geometry (point in polygon, interior points, tile maths), name normalisation and coordinate parsing, OSM layer mapping, the noise heuristic, Google place-type precision, census code remapping, median age and grouping |

Browser checks are currently manual: reports for Lapu-Lapu, Marikina, Davao, Baguio, Dumaguete (NIR), Manila and Quezon City, and every page at desktop and phone width.

## Project structure

```text
mcp/
  server.ts             MCP tools on top of src/lib
  places.ts             place search and PSGC lookup
  summaries.ts          report data -> compact JSON with sources and caveats
  geocoder.ts           coordinates, Google Places (server key) or Nominatim
  http.ts, vercel.ts    stateless Streamable HTTP endpoint and the Vercel entry
  dev.ts, stdio.ts      local servers
scripts/
  build-data.mjs        npm run data: download, convert, write public/data
  build-vercel.mjs      npm run build:vercel: site + bundled MCP server as Vercel build output
  lib/census.mjs        census rows → per-city JSON (PSGC remaps, median age)
  lib/poverty.mjs       PSA small area estimates (parser pending the source file)
  lib/zonal.mjs         BIR zonal handover: CSV stream, revision choice, name matching, colour cuts
public/
  data/pop2020/         generated census JSON (one file per city, plus index.json)
  data/zonal/           generated BIR zonal values (index.json, towns/{psgc}.json, summary/{psgc}.json)
  logo.svg, logo-white.svg, favicon.svg
src/
  App.tsx               routes
  components/
    Shell.tsx           strip, masthead, navigation, footer
    Report.tsx          the area report and its sections
    SearchBox.tsx       address search with Google suggestions
    GoogleMapView.tsx   Google report map
    MapView.tsx         MapLibre report map
    ui.tsx              section, stat, chip, note and hero building blocks
  pages/
    Home.tsx            home, search results and report routes
    Places.tsx          directory, region, province and city pages
    TextPages.tsx       methodology, sources, open data, about, privacy, accessibility
  lib/
    geocode.ts, google.ts      address search
    boundaries.ts, directory.ts PSGC hierarchy
    hazards.ts, osm.ts         vector-tile reads and summaries
    crimewatch.ts, census.ts   area statistics
    report.ts                  progressive report loading
    router.tsx, urls.ts        routing and URL builders
```

## Configuration and deployment

| Setting | Where | Notes |
|---|---|---|
| `VITE_MAP_API_KEY` | `.env` (gitignored) | Optional Google Maps Platform browser key. Needs the Maps JavaScript API and Places API (New). |
| `VITE_WAQI_TOKEN` (site), `WAQI_TOKEN` (MCP server) | `.env` / Vercel env | Optional [WAQI](https://aqicn.org/api/) token for the live "Right now" air quality block (nearest monitoring station within 25 km). Fetched live per report, never cached or stored, as WAQI's terms require. Non-profit public use needs a prior email to the WAQI team. |
| `KAGGLE_API_TOKEN`, or `KAGGLE_USERNAME` + `KAGGLE_KEY` | Shell env | Optional, for `npm run data -- air` only. Public Kaggle files download without them. |
| `KAGGLE_API_TOKEN`, `HF_TOKEN` | GitHub repository secrets | Optional, for the monthly data refresh workflow, if anonymous Kaggle or Hugging Face downloads get rate-limited. |
| `SITE_URL` | `.env` or build env | Public origin, default `https://placecheck.bettergov.ph`. Used for canonical links, `og:url`, absolute share images and `sitemap.xml`. |
| SPA fallback | Host config | Fixed pages and the whole directory are prerendered, so only report links (`/?lat=…`) rely on it. Serve `index.html` for `/` with any query string, and `404.html` for unknown paths. |
| Base path | `vite.config.ts` | `base: '/'`; the site expects to be served from a domain root. |

`npm run build` produces a static `dist/` that any static host can serve.

### Monthly data refresh

The Vercel build does not run `npm run data`; the site serves whatever is committed under `public/data`. The [Monthly data refresh](.github/workflows/data-refresh.yml) workflow runs on the 3rd of each month (Philippine time), or on demand from the Actions tab. It runs `npm run data` plus the `facilities` and `air` steps, runs the tests, and opens or updates a pull request from `data/monthly-refresh` into `main` only when the published files changed. Merging it deploys the new figures. A step that fails keeps last month's files, is flagged in the pull request, and fails the run so GitHub emails you. PSA poverty workbooks and BSP housing figures still need a manual update (psa.gov.ph blocks scripts; BSP publishes a PDF).

### Search, AI answer engines and link previews

Crawlers and link previews mostly don't run JavaScript, so the build writes a real HTML file for each fixed page and for every region, province, city and municipality (about 1,750 pages). Each one carries its own title, description, canonical link, Open Graph and Twitter card (`public/og.png`), JSON-LD (WebSite with SearchAction, BreadcrumbList, AdministrativeArea, and a Dataset on `/data/`) and the page's content. The app replaces that content when it loads. The build also writes `sitemap.xml`, `robots.txt` (all crawlers welcome, AI crawlers included), `llms.txt` and `404.html`.

Page titles and descriptions live in `src/lib/seo.ts`, which drives both the prerender and the `<head>` updates during in-app navigation. Place names are cached in `data/raw/places-hierarchy.json`, so builds work offline after the first one.

## MCP server

PlaceCheck is also a [Model Context Protocol](https://modelcontextprotocol.io) server, so AI assistants can answer “what is it like to live here?” from the same data and code as the site. It runs as one Vercel function at `/mcp` (Streamable HTTP, stateless, no sign-in), next to the static site.

| Tool | What it returns |
|---|---|
| `get_area_report` | For an address or `lat`/`lon`: schools, amenities and transport within 1 km, hospitals, clinics and health centres within 2 km (`healthCare`, with the nearest hospital up to 10 km), a noise estimate, the barangay's 2020 census, city poverty, BSP housing prices, city facility counts, NOAH hazards at the point and regional crime. Sections that fail are listed under `unavailable`. |
| `geocode_address` | Candidates for an address, landmark or pasted coordinates, with precision (exact, street, area) |
| `search_places` | Regions, provinces, cities, municipalities and barangays by name, with PSGC codes. `"San Isidro, Nueva Ecija"` narrows by province; `"Lahug, Cebu City"` finds a barangay. |
| `get_place_profile` | Area-wide figures for any PSGC code, region down to barangay |
| `lookup_zip_code` | The city or municipality for a 4-digit ZIP code (with the post office area where a city has several), or every ZIP code of a city by PSGC code. `search_places` also accepts a ZIP, and `get_place_profile` and `get_area_report` include the town's `zipCodes`. |
| `list_barangays` | Every barangay in a city or municipality with population and median age |
| `list_sources` | Sources, licences and limits |

Every tool is read-only. Responses are compact JSON with the year, unit, source and caveats beside each figure; no geometry.

### Use it

The public server is **`https://placecheck.bettergov.ph/mcp`**: free, no account or key, read-only. A step-by-step guide for non-developers is on the site at [placecheck.bettergov.ph/ai/](https://placecheck.bettergov.ph/ai/).

| Client | How to connect |
|---|---|
| Claude (web, desktop, mobile) | Settings → Connectors → *Add custom connector*, then paste the URL |
| Claude Code | `claude mcp add --transport http placecheck https://placecheck.bettergov.ph/mcp` |
| ChatGPT | Add a custom connector with the URL (plans that allow connectors) |
| Cursor, VS Code, other editors | Add `{ "mcpServers": { "placecheck": { "url": "https://placecheck.bettergov.ph/mcp" } } }` to the editor's MCP config |
| MCP Inspector | `npx @modelcontextprotocol/inspector`, then connect to the URL with the Streamable HTTP transport |

Then ask things like “We're thinking of renting near Ayala Center Cebu: what schools and transport are nearby, and does it flood?” or “Compare Marikina and Pasig for a young family.” A plain `GET /mcp` returns a short JSON description of the server.

For a local server, `npm run mcp:dev` serves Streamable HTTP at `http://localhost:8787/mcp`, and `npm run mcp:stdio` runs it over stdio for desktop clients (run from the repo root).

**How it is built.** `mcp/server.ts` registers the tools on top of `src/lib` (the site's own boundary, hazard, OSM, census, poverty, housing and CrimeWatch code). `mcp/data.ts` points the shared fetch helper at a copy of `public/data` on disk, so the function never fetches its own site. `scripts/build-vercel.mjs` bundles the server with esbuild into `.vercel/output/functions/mcp.func` and copies `dist/` to `.vercel/output/static`; Vercel deploys that folder as is (Build Output API v3). Bundling is deliberate: Vercel compiles `api/*.ts` file by file, and the extensionless ESM imports in `src/lib` don't resolve under Node at runtime.

**Geocoding.** Pasted coordinates skip the geocoder. Otherwise the server uses Google Places (New) Text Search when `GOOGLE_MAPS_SERVER_KEY` is set (a server key, sent as a header, never in URLs or logs; the site's browser key is referrer-locked and won't work), and the public Nominatim server when it isn't: one request every 1.1 s per instance with an identifying User-Agent, answers cached for a day, and a short queue that refuses rather than waits. Under real load, use a hosted geocoder or the Google key.

| Setting | Notes |
|---|---|
| `GOOGLE_MAPS_SERVER_KEY` | Optional. Google Maps Platform key with Places API (New), restricted to that API. |
| `SITE_URL` | Optional. Origin for the `placecheckUrl` links in responses; defaults to `https://placecheck.bettergov.ph`, like the site build. |

### Deploying to Vercel

1. Import the repository in Vercel. `vercel.json` sets the install and build commands; leave the framework as Other.
2. Optionally set `SITE_URL` and `GOOGLE_MAPS_SERVER_KEY` under Project → Settings → Environment Variables.
3. Deploy. The site is served from `/` and the MCP server from `/mcp`.

To check a build locally: `npm run build:vercel`, or `npm run mcp:dev` for the server alone.

## Open data

The converted census is served as plain files under `/data/`, keyed by 10-digit PSGC code:

| Path | Contents |
|---|---|
| `/data/pop2020/index.json` | `{ psgc: { name, total, medianAge, barangays } }` for every city and municipality |
| `/data/pop2020/{municityPsgc}.json` | City totals and every barangay: total, male, female, ages 0–14, 15–64, 65+, median age |

Credit the PSA as the source and PlaceCheck for the conversion (CC BY).

`/data/air/aqi.json` holds air quality per sampled point (city/municipality PSGC, share of hours at each OpenWeather index level, mean pollutant concentrations, PM2.5 by month). It is derived from OpenWeather data: credit "Air quality data © OpenWeather" and PlaceCheck, and share it under the ODbL.

## Known limitations

- Crime figures stop at the region; the PNP publishes nothing lower as open data.
- OpenStreetMap coverage is thorough in large cities and patchy elsewhere, so a short list can mean unmapped, not absent.
- Dense Metro Manila OSM tiles are 2 to 6 MB each. Precomputed per-barangay summaries would make phone reports much lighter.
- Census figures are from May 2020. Poverty estimates are for 2023 in most places but 2018 for highly urbanised cities, and housing prices cover five BSP areas, not individual cities.
- Simplified boundaries can place a point near a border in the neighbouring barangay.
- Air quality is modelled by OpenWeather (tens of kilometres per cell), for about 140 points, mostly cities. Places more than 25 km from a point show none, and there are no ground monitor readings yet.

## Languages

The site is in English, Filipino (`/fil/`) and Cebuano (`/ceb/`), switched with EN | FIL | CEB at the top of every page. The Filipino and Cebuano text is a first draft awaiting review by native speakers; see [Translations](CONTRIBUTING.md#translations).

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first: it covers the data and editorial rules, setup, and the checks to run. In short: cite the publisher for every new figure, show it at the level it is published, label anything modelled, and add a unit test for any parsing or matching logic.

## Licences and acknowledgements

Code is released under the [MIT licence](LICENSE). Data keeps its publishers’ licences: OpenStreetMap and Project NOAH data under ODbL, boundaries CC BY-IGO (NAMRIA, PSA via OCHA), census CC BY (PSA via HDX), and CrimeWatch-derived figures CC BY 4.0.

Thanks to BetterGov.PH for the NOAH and OpenStreetMap tile archives, the CrimeWatch open data and the design system; to [faeldon/philippines-json-maps](https://github.com/faeldon/philippines-json-maps) for the PSGC boundaries; and to the OpenStreetMap community.
