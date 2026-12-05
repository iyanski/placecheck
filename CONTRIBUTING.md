# Contributing

Thank you for helping people in the Philippines see what an area is like before they move there. PlaceCheck is only useful if people can trust it, so a few rules keep every figure honest.

## Data rules (non-negotiable)

1. **Open, named sources only.** Every figure must come from a named publisher with a stable URL and a licence that allows reuse. Add the source to `src/lib/sources.ts`, show it on the page with `SourceLine`, and list it in the README's data sources table. Data we host is built by `npm run data`, which records the source URL, retrieval time and SHA-256 in `public/data/manifest.json`.
2. **Never invent or fill in figures.** Derived numbers (rates per 10,000, population-weighted averages) are allowed only from published counts. Write down the formula in code comments and on the methodology page. Anything modelled, such as the noise heuristic, carries the *Estimate* tag.
3. **Show figures at the level they are published.** If a figure only exists for the city or region, tag it *Wider area* and name that level in the heading. Crime stops at the region; never present it as a barangay or city figure.
4. **Missing is not zero, and unmapped is not absent.** A gap in the data says so in words: "No figure", "None mapped", "Not yet available". It is never drawn as 0, and it never reads as "safe".
5. **Key everything by PSGC.** Join datasets on 10-digit PSGC codes, not names. When a source uses an older code vintage, map it to the current PSGC in `scripts/lib/` and add a unit test, as the census does for the Negros Island Region, Sulu and Manila's districts.
6. **Hand-check new figures.** When you add or refresh a dataset, add at least three values read straight from the source to its test in `src/lib/__tests__/` or `mcp/__tests__/`.
7. **Privacy.** Figures describe areas, not people. Never publish names, addresses of individuals or incident locations. The addresses people search for must not reach analytics or logs. See `src/lib/analytics.ts` and the privacy page.

## Editorial rules

- **Plain, friendly language** for people deciding where to live. Lead with the positives people look for (schools, amenities, transport) before risks (flood, crime).
- **No labels like "dangerous", "unsafe", "crime-ridden", "safest" or "best" for a place**, and no rankings that pass judgement on one. Present each figure with its comparison (province, Philippines) and let readers decide.
- **No commentary that credits or blames any official, administration or party.**
- **Call PlaceCheck an independent, open-source civic-tech project.** It is not a government website and not a prototype.
- **Follow the [BetterGov.PH design guidelines](https://bettergov.ph/design).** Use the `ed-*` colour tokens in `src/index.css` and the shared components in `src/components/ui.tsx`; don't add one-off colours. Map scales live in `src/components/ExploreMap.tsx`.
- **Accessibility.** WCAG 2.2 AA is the target. Everything on a map is also listed in text, colour is never the only signal, controls work with a keyboard, and no page scrolls sideways at 375 px.

## Translations

PlaceCheck is in English, Filipino (`/fil/`) and Cebuano (`/ceb/`). English pages live at the root; the same page in another language has the language code in front of its path, so `/places/` is `/fil/places/` in Filipino.

- **Interface text goes through `t()`** from `src/i18n`. The English sentence is the key: `t('Schools nearby')`, with placeholders for values, `t('within {d}', { d })`. For a sentence that holds a link or bold text, use `tr()` from `src/i18n/rich.tsx`. Never build a sentence by joining translated fragments, because word order differs between languages.
- **Catalogs** are `src/i18n/fil.ts` and `src/i18n/ceb.ts`. A missing entry falls back to English, never to a blank. `src/lib/__tests__/i18n.test.ts` fails if a `t()` string has no translation, if a translation drops or adds a placeholder, or if a catalog entry is no longer used.
- **Write internal links in English** (`<Link href="/places/">`). `Link` and `navigate` add the current language. Files such as `/data/pop2020/index.json` are left alone.
- **Don't translate** place names, agency and dataset names (PSA, PSGC, Project NOAH, CrimeWatch), or figures.
- **Native review.** The current Filipino and Cebuano text is a machine-assisted first draft. Corrections from native speakers are very welcome: open a pull request against the catalog, one language per pull request, and say which variety you write (for example, Cebuano as spoken in Cebu or Davao). The editorial rules above apply in every language.
- The long reading pages (Methodology, Data sources, Open data, AI assistants, About, Privacy, Accessibility) translate their headings only for now, with a note that the rest is in English. The MCP server answers in English.
- `npm run build` prerenders every page in all three languages, with `hreflang` links between them and every address in `sitemap.xml`.

## Getting set up

```sh
git clone https://github.com/iyanski/placecheck.git
cd placecheck
npm ci
cp .env.example .env   # optional
npm run dev            # http://localhost:5173
```

- `.env` is optional. Without `VITE_MAP_API_KEY` the site uses Nominatim and OpenStreetMap, which is all you need for most work. If you add a Google key, keep it in `.env` (gitignored). Never commit it, paste it into an issue, or print it in logs.
- Node 22 or newer.
- Hosted datasets are committed under `public/data/`, so you don't need to rebuild data to work on the site. To rebuild, run `npm run data`, or `npm run data -- census` (or `poverty`, `housing`, `map`, `places`, `postal`, `facilities`) for one dataset. Source downloads go to `data/raw/` and are never committed.
- `data/manual/` holds values transcribed by hand from PDFs (BSP property prices). Each entry cites its page; keep it that way when you update it.
- The MCP server for AI assistants lives in `mcp/`. Run it locally with `npm run mcp:dev` (`http://localhost:8787/mcp`) or `npm run mcp:stdio`. Its tools are read-only and reuse `src/lib`; a change to a report section usually needs a matching change in `mcp/summaries.ts`.

## Workflow

1. **Open an issue first** describing the change. For data, link the publisher's page and the licence.
2. **Branch, make the change, then run the checks:**

   ```sh
   npm test && npm run typecheck && npm run lint && npm run build
   ```

   `npm run build` also prerenders every page; it must finish without warnings about missing data. For changes to pages or components, check them in the browser at desktop and 375 px phone width, using the README's list of test places (Lapu-Lapu, Marikina, Davao, Baguio, Dumaguete, Manila, Quezon City).
3. **Open a pull request** with screenshots for visible changes. Data and methodology changes need a second reviewer.

Keep commits focused, and don't commit `data/raw/`, `dist/`, `.vercel/`, `og-preview/` or `.env`.

## Reporting a wrong figure

Open an issue with the page address, the figure shown, and a link to the publisher's page showing the correct value. If the publisher's own data is wrong, say so and we'll flag it on the page rather than silently change it.

## Changing what leaves the browser

The privacy page lists every service the site talks to. If your change sends anything new to a third party (a new data host, tiles, fonts, analytics), update `/privacy/` in `src/pages/TextPages.tsx` in the same pull request. Analytics must stay behind the consent bar: Google Tag Manager loads only after a visitor clicks Accept (`index.html`, `src/lib/consent.ts`).

## Licence

By contributing you agree that your code is released under the [MIT licence](LICENSE). Data keeps its publishers' licences, listed in the README.
