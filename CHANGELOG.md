# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.4.0] - 2026-12-27

### Added

-   `lastmod_from_git: true` in `config/sitemap.yaml` takes `<lastmod>` from the last git commit that changed the page's source file, for a page without an authored last change. The order is `updated` (and `updatedAt`, `lastmod`, `dateModified`), then git, then the publication date, so a post edited later is no longer listed with the day it was published, and a page without any date gets one. It needs the full git history where the site is built (`fetch-depth: 0` with `actions/checkout`): in a shallow clone, without git or outside a repository the plugin prints one warning and uses no git date, and the build goes on. Off by default; without the key the sitemap is unchanged and git is not called.

## [1.3.0] - 2026-12-27

### Added

-   `short_index_urls: true` in `config/app.yaml` lists every index page under its folder URL: `https://example.com/` instead of `https://example.com/index.html`, `/de/` instead of `/de/index.html`, in `<loc>` and in the `hreflang` alternates. Without the key, or with any value but `true`, the URLs stay as they are. `exclude` patterns still match `/index.html`.

### Changed

-   Requires `@nera-static/plugin-utils` `^1.18.0` (was `^1.8.0`).

### Fixed

-   hreflang alternates to pages with a non-ASCII character or a space in their path are no longer lost on a site that uses `@nera-static/plugin-canonical-links` 2.3.0 or later, which percent-encodes its URLs: `/about.html` and `/de/über.html` now link each other. The unencoded URLs of older versions still work.

## [1.2.0] - 2026-12-01

### Changed

-   Requires Node.js 22.12.0 or later (was `^20.19.0 || >=22.0.0`), the floor `@nera-static/core` already documents.
-   `<lastmod>` reads more frontmatter keys, in a new order: the last change from `updated`, `updatedAt`, `lastmod`, `dateModified`, else the publication date from `date`, `datePublished`, `published` (was `lastmod`, `updatedAt`, `updated`, `date`). A page with both `lastmod` and `updated` is now listed with `updated`. `createdAt` is still never read.
-   A date with a time is written in UTC with seconds: a string with an offset such as `'2026-10-08T11:30+02:00'`, passed through as is before, is now written as `2026-10-08T09:30:00Z`, the same instant. A string without `Z` or offset is read as UTC.
-   A partial date (`'2026'`, `'2026-10'`), written as is before, is no date any more: the build prints a warning naming the page and the key, the next key is tried, and without one the page is listed without `<lastmod>`.
-   Dates, URLs, XML escaping, page selection, languages, config and warnings come from `@nera-static/plugin-utils` (`^1.8.0`), the helpers every Nera plugin shares.
-   `CACHE_DIR` is no longer exported from the package entry, which now exports only the hooks (`getAppData`, `getAssets`). Core never read it; the cache folder is still `.nera-cache/sitemap/`.

### Fixed

-   A day that does not exist in a quoted date (`'2026-02-30'`) is dropped with a warning instead of being written as `<lastmod>`; the next key is tried.
-   A value that is not a date (`1.10.2026`, a number) now prints a warning naming the page and the key instead of being skipped silently.
-   Characters XML 1.0 forbids even escaped (control characters except tab, line feed and carriage return) are dropped from the sitemap, so every page yields a well-formed file.
-   A `lang` with surrounding spaces (`lang: ' de '`, in the page or in `config/app.yaml`) is trimmed, so the page pairs with its translations; a blank `lang` counts as none.
-   `constructor:` (or another key every JavaScript object inherits) in `config/sitemap.yaml` now warns as an unknown key like any other.

## [1.1.1] - 2026-10-25

### Fixed

-   README: drop the pointer to `ROADMAP.md`, which is no longer part of the repository.

## [1.1.0] - 2026-10-15

### Added

-   `<lastmod>` also reads the frontmatter key `updated`, after `lastmod` and `updatedAt` and before `date`. It is the key `@nera-static/theme-blog` and `@nera-static/plugin-feed` use for a post's last change, so a post with `date` and `updated` was listed with its publication date.

## [1.0.1] - 2026-10-11

### Fixed

-   `repository.url` in `package.json` uses the `git+https://….git` form, so `npm publish` no longer warns that it auto-corrected it.

## [1.0.0] - 2026-10-11

### Added

-   First release. Requires `@nera-static/core` 4.13.0 or later (the `getAssets` hook); on an older core the build stops with a message naming the required version.
-   `public/sitemap.xml` in the [sitemaps.org](https://www.sitemaps.org/protocol.html) format, built from the final page list in `getAssets`, so pages other plugins generate are included. Written to `.nera-cache/sitemap/` and copied into `public/` by core.
-   Absolute `<loc>` URLs: `origin` from `config/app.yaml`, else `app_origin` from `config/canonical-links.yaml`, plus `base_path`, plus the page's `href`. Paths are percent-encoded (`about us.html` → `about%20us.html`, non-ASCII as UTF-8 escapes; an existing `%XX` escape is kept, never encoded twice), then XML-escaped. Without an origin the build warns and writes neither file.
-   A build warning when the sitemap exceeds the protocol's limit of 50,000 URLs or 50 MB for one file; the sitemap is still written as one file.
-   Only rendered pages (with `layout`) are listed, sorted by `href`, duplicates dropped. Frontmatter `sitemap: false`, a `robots` value containing `noindex` (frontmatter, else `robots` in `config/app.yaml`) and `exclude` patterns leave a page out.
-   `<lastmod>` from frontmatter `lastmod`, `updatedAt` or `date` (a YAML date or a W3C Datetime string); `createdAt` is never used, because core may fill it from the file's creation time.
-   `public/robots.txt` pointing at the sitemap, unless the site ships its own `robots.txt` in its assets folder (not excluded by its `.neraignore`) or its theme ships one in `assets/`; a file without a `Sitemap:` line gets a warning with the line to add.
-   `hreflang` alternates (`xhtml:link`) for every page that exists in more than one language, itself included: paired like `@nera-static/plugin-canonical-links` pairs them when it ran, else by the frontmatter `slug`. Alternates only point at listed pages; a single-language site gets none. Two translated pages sharing a `slug` in one language warn, naming both; the first in `href` order is used.
-   `config/sitemap.yaml` with `output` (default `sitemap.xml`), `exclude` (default `[]`), `robots` (default `true`), `alternates` (default `auto`, `false` turns them off) and `alternates_identifier` (default `slug`); an invalid `output`, `exclude`, `alternates` or `alternates_identifier` and unknown keys warn and fall back to the default; any `robots` value but `false` counts as `true`.
