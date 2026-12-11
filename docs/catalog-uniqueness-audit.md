# Catalog uniqueness audit

Audit date: 2026-09-02. Canonical source: deterministic seed generator. Hosted catalog: linked Supabase project `wjjdenzndxbtfdzbddco`.

## Before enrichment

| Metric | Actual value |
|---|---:|
| Products | 318 |
| Unique product names | 318 |
| Unique primary image assignments | 4 |
| Unique primary image hashes | 4 |
| Duplicate image groups | 4 |
| Products in duplicate image groups | 318 |
| Largest duplicate image group | 90 |
| Missing/broken images | 0 |
| Products intentionally using generic fallback images | 318 |
| Exact duplicate long-description groups | 26 |
| Products with an exact duplicate long description | 52 |
| Near-duplicate description pairs at 80% token similarity | 416 |
| Exact duplicate specification groups | 26 |
| Products using the generic three-spec/template pattern | 318 |

Image reuse was `/images/gloves.png` for 90 products, `/images/jacket.png` for 84, `/images/helmet.png` for 72, and `/images/boots.png` for 72.

## Content enrichment result

All 318 generated records now receive a category-aware fictional model name, varied short and long copy, category-specific specification keys, safer protection wording without unsupported certification claims, and additional material/weather/feature tags. Stable IDs, SKUs, slugs, prices, variants and inventory algorithms were not changed.

| Metric | After content enrichment |
|---|---:|
| Unique product names | 318 |
| Exact duplicate long descriptions | 0 |
| Near-duplicate description pairs at 80% similarity | 20 |
| Exact duplicate specification groups | 0 |
| Products using the former generic pattern | 0 |

The hosted catalog-only synchronization preserved 318 products, 1,255 variants, 1,255 inventory rows and 636 reviews before and after.

## Image enrichment result

| Metric | Final value |
|---|---:|
| Products | 318 |
| Unique primary image assignments | 318 |
| Unique optimized image hashes | 318 |
| Duplicate image groups | 0 |
| Products in duplicate image groups | 0 |
| Largest duplicate group | 0 |
| Missing images | 0 |
| Broken images | 0 |
| Fallback products | 0 |
| Provenance manifest entries | 318 |
| Optimized image bytes | 15,486,862 |

All primary images are local 900×900 WebP files under `public/products`, divided into category folders. The average optimized file is about 49 KB. The hosted catalog validation matched all 318 Supabase primary-image rows to the deterministic manifest while preserving 1,255 variants, 1,255 inventory rows and 636 reviews.

## Image research and provenance decision

Wikimedia Commons was researched first using product/subcategory searches and its ImageInfo metadata API. Commons is suitable for some individual helmets and historical/documentary gear, but the search pool was not sufficient for 318 clean, category-exact e-commerce photographs. Unfiltered results included fashion garments, people, motorcycles, museum objects and unrelated accessories. Those results were rejected rather than assigned misleadingly.

No Commons search result was retained in the production catalog because the available set could not provide consistent category-exact coverage. The final source set contains 318 original, unbranded product-mockup renders created with OpenAI's built-in image generation. Every accepted render was copied locally, converted to 900×900 WebP, hashed, and recorded in `data/product-image-manifest.json` with generation provenance and a deterministic prompt reference. Every entry states `exactModelMatch: false`. Storefront product details also disclose that imagery is representative of a fictionalized configuration.

Generated-image coverage is reported by `pnpm validate:images`. The command is strict by default; use `--allow-partial` only during an unfinished import.

```bash
pnpm validate:images
```

That command fails unless at least 95% of products have unique hashes, all 318 manifest entries exist, no image is missing/broken, and no generic fallback remains. The final run passed at 100% unique hashes. Image paths were synchronized to hosted Supabase only after this gate passed.

The validator also reports 23 low-distance perceptual-hash candidates. Manual review of the lowest-distance examples confirmed that these are false positives caused by centered silhouettes on plain backgrounds: the products, designs, colors, and source files are visibly distinct. Exact SHA-256 duplication remains zero.

The optional Commons discovery utility writes only to `public/research-candidates` and `data/commons-image-candidates.json`; it cannot overwrite the production images or manifest.

## Reproducibility

`data/product-enrichment.ts` is the canonical deterministic content transformation. `data/product-image-manifest.json` is the canonical image mapping, and `scripts/build-image-prompts.ts` recreates the full product-specific prompt set. `scripts/seed.ts` consumes the generated products, so a reseed restores enriched content and completed image mappings. `scripts/enrich-catalog.ts` updates only catalog content/specifications and, after the full image gate, primary image paths; it does not reset the database or recreate product identities.

## Source notes

Commons files have per-file licenses and attribution requirements; image reusers must verify and retain them. The research pipeline stores creator, license, file page and retrieval metadata for accepted Commons entries. Original generated renders have their complete prompt and generation provenance instead. See the [Wikimedia Commons reuse guide](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia/en) and [MediaWiki ImageInfo API](https://www.mediawiki.org/wiki/API:Imageinfo).
