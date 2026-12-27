# @nera-static/plugin-sitemap

[![Test](https://github.com/seebaermichi/nera-plugin-sitemap/actions/workflows/test.yml/badge.svg)](https://github.com/seebaermichi/nera-plugin-sitemap/actions/workflows/test.yml)
[![npm version](https://img.shields.io/npm/v/@nera-static/plugin-sitemap)](https://www.npmjs.com/package/@nera-static/plugin-sitemap)

A plugin for the [Nera](https://github.com/seebaermichi/nera) static site generator that writes a [sitemaps.org](https://www.sitemaps.org/protocol.html) `sitemap.xml` for every rendered page at build time, plus a `robots.txt` that points crawlers at it.

📖 **Documentation:** [nera.js.org](https://nera.js.org)

> Requires `@nera-static/core` **4.13.0 or later** (see [Compatibility](#-compatibility)).

## ✨ Features

- One `sitemap.xml` built from the final page list, including pages other plugins generate (e.g. tag overview pages)
- Absolute, percent-encoded and XML-escaped URLs that honour `base_path`
- `<lastmod>` from the page's frontmatter (its last change, else its publication date), never from file dates; on request from the last git commit that changed the page
- Pages leave the sitemap with `sitemap: false`, a `noindex` robots value, or an `exclude` pattern
- `hreflang` alternates for every page that exists in more than one language
- A `robots.txt` pointer to the sitemap, unless your site or its theme ships its own `robots.txt`
- Byte-identical output for the same site, no configuration needed

## 🚀 Installation

```bash
nera add sitemap
```

`nera add` installs the package and copies `config/sitemap.yaml` into your site. By hand:

```bash
npm install @nera-static/plugin-sitemap
```

Nera detects the plugin and writes the sitemap during `nera build`.

## 🧩 Usage

A sitemap needs absolute URLs, so set your site's origin in `config/app.yaml`:

```yaml
origin: https://example.com
```

A site that already uses `@nera-static/plugin-canonical-links` can keep its origin there instead: without `origin` in `config/app.yaml` the plugin reads `app_origin` from `config/canonical-links.yaml`. With neither set, the build prints a warning and writes no sitemap and no `robots.txt`.

Every rendered page is listed. Give a page a date, and the sitemap tells crawlers when it last changed:

```markdown
---
layout: pages/default.pug
title: Hello
date: 2026-10-01
---
```

`nera build` then writes `public/sitemap.xml` and `public/robots.txt` (see [Generated Output](#-generated-output)).

## ⚙️ Configuration

Every key is optional, and `config/sitemap.yaml` itself is optional. The package ships the file with its defaults (`node_modules/@nera-static/plugin-sitemap/config/sitemap.yaml`); copy it into your site's `config/` folder to change them:

```yaml
# Where the sitemap lands, relative to public/. Must stay inside public/
# (no leading "/", no "..").
output: sitemap.xml

# Logical hrefs (without base_path) to leave out. "*" matches any characters.
exclude: []
#   - /drafts/*
#   - /404.html

# Generate public/robots.txt pointing at the sitemap, unless the site or its
# theme ships its own robots.txt.
robots: true

# hreflang alternates (xhtml:link) for every page that exists in more than one
# language: "auto" writes them when a page has translations, false never.
alternates: auto

# The frontmatter key that pairs translations when
# @nera-static/plugin-canonical-links has not paired them already.
alternates_identifier: slug

# <lastmod> from the last git commit that changed a page, ahead of its
# publication date. Needs the full git history where the site is built.
lastmod_from_git: false
```

| Key | Type | Default | Invalid value |
| --- | --- | --- | --- |
| `output` | string | `sitemap.xml` | not a string, empty, absolute, a directory, outside `public/`, or `robots.txt` → warning, default used |
| `exclude` | list of strings | `[]` | a single string is treated as a one-item list; entries that are not non-empty strings are dropped with a warning; any other type → warning, default used |
| `robots` | boolean | `true` | anything but `false` counts as `true` |
| `alternates` | `auto` or `false` | `auto` | `true` counts as `auto`; any other value → warning, default used |
| `alternates_identifier` | string | `slug` | not a non-empty string → warning, default used |
| `lastmod_from_git` | boolean | `false` | anything but `true` or `false` → warning, default used; see [`lastmod` from git](#lastmod-from-git) |

An unknown key prints a warning and is ignored.

`exclude` patterns are matched against the page's path **without** `base_path`, from start to end: `*` matches any characters, including `/`. `/drafts/*` leaves out everything under `pages/drafts/`, `*/print.html` every `print.html` in any folder, and `/404.html` just that page.

## Which pages are listed

Every page Nera renders, which means every page with a `layout` in its frontmatter, sorted by its URL. A page is left out when:

- its frontmatter sets `sitemap: false`;
- its `robots` value contains `noindex` (case-insensitive, e.g. `robots: noindex, follow`). Without `robots` in the frontmatter, `robots` from `config/app.yaml` counts, the same value the default layout writes into `<meta name="robots">`;
- its URL matches an `exclude` pattern in `config/sitemap.yaml`.

Every language of a multilingual site is in the same sitemap, each page under its own URL (`/de/…` pages are just pages).

## Multilingual sites: `hreflang` alternates

A page that exists in more than one language gets an `hreflang` alternate for each of them, itself included:

```xml
<url>
    <loc>https://example.com/about.html</loc>
    <xhtml:link rel="alternate" hreflang="de" href="https://example.com/de/about.html"/>
    <xhtml:link rel="alternate" hreflang="en" href="https://example.com/about.html"/>
</url>
```

A page's language is its frontmatter `lang`, else `lang` from `config/app.yaml`; surrounding spaces are ignored, and a blank value counts as none. Translations are found like this:

- with `@nera-static/plugin-canonical-links` installed and configured with `available_languages`, the sitemap uses the same pairs it writes into each page's HTML;
- otherwise pages with the same `slug` in their frontmatter are translations of each other (`alternates_identifier` picks another key).

Two pages with the same `slug` in the same language cannot both be that language's translation: the build prints a warning naming both, and the first one in path order is used.

Only listed pages appear as alternates, so a translation that is excluded or `noindex` is never linked. A page without a translation, and so a single-language site, gets no alternates. Set `alternates: false` to turn them off.

## Short URLs for index pages

URLs are `origin` + `base_path` + the page's path: `pages/index.md` is listed as `https://example.com/index.html`. To list index pages under their folder instead, set the site-wide key in `config/app.yaml` (not in `config/sitemap.yaml`):

```yaml
short_index_urls: true
```

| Page | Default | `short_index_urls: true` |
| --- | --- | --- |
| `pages/index.md` | `https://example.com/index.html` | `https://example.com/` |
| `pages/de/index.md` | `https://example.com/de/index.html` | `https://example.com/de/` |
| `pages/blog/post.md` | `https://example.com/blog/post.html` | unchanged |

It applies to `<loc>` and to the `hreflang` alternates. Only `true` turns it on. The files in `public/`, the links in your pages and the order of the sitemap entries do not change, and `exclude` patterns still match the page's path with `/index.html`.

`@nera-static/plugin-canonical-links` reads the same key from 2.4.0 on. An older one keeps `/index.html` in its canonical links while the sitemap says `/`; update it. The sitemap's alternates are complete either way.

## `lastmod`

`<lastmod>` is the page's last change, else its publication date, from the first of these frontmatter keys that holds a valid date:

1. last change: `updated`, `updatedAt`, `lastmod`, `dateModified`;
2. publication: `date`, `datePublished`, `published`.

So a page with both `updated` and `date` is listed with `updated`, and so is a page with both `updated` and `lastmod`. The lists are the shared date keys of `@nera-static/plugin-utils`.

```markdown
---
layout: pages/default.pug
title: Hello
date: 2026-10-01
updated: 2026-10-08T09:30:00Z
---
```

- A date is an unquoted YAML date (`2026-10-01`, `2026-10-08T09:30:00Z`) or a string `YYYY-MM-DD`, optionally followed by `T` or a space and `hh:mm[:ss]`, optionally with `Z` or an offset `±hh:mm`. A time without `Z` or offset is read as UTC.
- A date at UTC midnight is written as `2026-10-01`.
- Any other date is written in UTC with seconds: `'2026-10-08T11:30+02:00'` becomes `2026-10-08T09:30:00Z`, the same instant.
- A value that is no date, such as a day that does not exist (`'2026-02-30'`), a partial date (`'2026-10'`, `2026`) or `1.10.2026`, prints a warning naming the page and the key, and the next key is tried. When no key holds a date, the page is listed without `<lastmod>`.

YAML itself turns an unquoted impossible day into the next valid one (`2026-02-30` is read as 2 March) before the plugin sees it; quote a date to have it checked.

`createdAt` is **never** used: Nera fills it from the file's creation time when the frontmatter has none, and on CI every file is created at the same moment. A page that only sets `createdAt:` gets no `<lastmod>`; add `date:` or `updated:`.

### `lastmod` from git

If you do not keep `updated:` by hand, the plugin can take the last change from git. It is off by default; turn it on in `config/sitemap.yaml`:

```yaml
lastmod_from_git: true
```

The order is then:

1. an authored last change: `updated`, `updatedAt`, `lastmod`, `dateModified`;
2. the date of the last commit that changed the page's source file (`pages/blog/hello.md` for `/blog/hello.html`);
3. an authored publication date: `date`, `datePublished`, `published`;
4. none.

Git comes before the publication date on purpose: a post from 2021 that you edited last week is listed with last week's date, and a page without any date in its frontmatter, such as an imprint, gets one. `updated:` still wins, so you can set a date by hand.

- **The build needs the full git history.** Most CI systems fetch only the last commit, and then every page would get that commit's date. The plugin notices such a shallow clone, prints one warning and uses no git date. With GitHub Actions, fetch everything:

    ```yaml
    - uses: actions/checkout@v7
      with:
          fetch-depth: 0
    ```

- Only the page's own file counts. A home page that is put together from other files (teasers, stacks) keeps the date of its own `index.md`; set `updated:` on it when that matters.
- A page without a source file, such as a tag page another plugin generates, and a page that was never committed get no git date. An edit you have not committed yet does not count either.
- Without git, or when the site is in no repository, the plugin prints one warning and goes on with the frontmatter dates. The build never fails because of git.
- The date is the commit's (the committer date), in UTC: `2026-12-24T08:15:00Z`.
- A site in a subfolder of its repository and a `folders.pages` of your own both work. Git is called once per build, not once per page.

There is no `<changefreq>` and no `<priority>`. Both are optional in the protocol, and Google ignores them.

## `robots.txt`

When a sitemap is written, the plugin also writes `public/robots.txt` (see [Generated Output](#-generated-output)), unless:

- `robots: false` is set in `config/sitemap.yaml`, or
- your site has its own `robots.txt` in its assets folder (`assets/robots.txt`, or `folders.assets` from `config/app.yaml`) and your `.neraignore` does not exclude it. Your file is never replaced. If it has no `Sitemap:` line, the build prints a warning with the exact line to add.
- your theme ships `assets/robots.txt` (a theme package or a local `./…` theme). The theme's file is kept too; without a `Sitemap:` line the build asks you to copy it into your assets folder and add the line. Your own file wins over the theme's.

Crawlers only read `robots.txt` at the root of a host. On a site deployed under a `base_path` (e.g. `https://example.com/docs/`), the generated `public/robots.txt` ends up at `/docs/robots.txt`, where crawlers do not look. It does no harm there; add the `Sitemap:` line to the host's own `robots.txt` instead, or submit the sitemap in Google Search Console and Bing Webmaster Tools.

## 📊 Generated Output

`public/sitemap.xml`, one `<url>` per listed page, sorted by URL:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
    <url>
        <loc>https://example.com/blog/hello.html</loc>
        <lastmod>2026-10-01</lastmod>
    </url>
    <url>
        <loc>https://example.com/index.html</loc>
    </url>
</urlset>
```

On a multilingual site `<urlset>` also declares `xmlns:xhtml="http://www.w3.org/1999/xhtml"`, and each translated page carries its `xhtml:link` alternates after `<lastmod>` (see [Multilingual sites](#multilingual-sites-hreflang-alternates)).

`public/robots.txt`, unless the site or its theme ships its own:

```text
User-agent: *
Allow: /

Sitemap: https://example.com/sitemap.xml
```

The plugin writes both files to `.nera-cache/sitemap/` in your site (ignored by git in sites created with `nera new`) and lets Nera copy them into `public/`. It adds nothing to `app` or `meta`, and has no templates.

## ⚠️ Warnings

A bad config value keeps its default, a page date that is no date is skipped, and the build goes on; each case prints one line:

```text
⚠️ plugin-sitemap: config/sitemap.yaml: ignoring unknown key "exlude"
⚠️ plugin-sitemap: /blog/hello.html: ignoring updated "2026-02-30", expected a date like 2026-10-01 or 2026-10-01T09:30:00Z
⚠️ plugin-sitemap: no site origin, so no sitemap was written. Set `origin` in config/app.yaml (or `app_origin` in config/canonical-links.yaml).
```

## Known limitations

- One sitemap file. The protocol allows at most 50,000 URLs or 50 MB per file. Above either limit the build prints a warning and still writes one file; a sitemap index for larger sites is not written yet.
- On a `base_path` site, `@nera-static/plugin-canonical-links` before 2.2.3 leaves `base_path` out of its canonical URLs, so they disagree with the sitemap, whose URLs are the deployed ones. Update it to 2.2.3 or later; the sitemap's alternates work with either version.

## 🧩 Compatibility

- **`@nera-static/core` 4.13.0 or later** (the `getAssets` hook, through which the files reach `public/`). On an older core the build stops with a message naming the required version, rather than exiting cleanly without a sitemap.
- Node.js 22.12.0 or later, like `@nera-static/core`.

## 🧪 Development

```bash
npm install
npx vitest run
npm run lint
```

`npm run test:watch` runs Vitest in watch mode. `npm run lint` runs [`nera-stan`](https://www.npmjs.com/package/@nera-static/stan), the Nera style check. The integration tests build throwaway sites with the real `@nera-static/core` in a temp directory.

## 🤝 Contributing

See the [Nera contributing guide](https://github.com/seebaermichi/nera/blob/main/CONTRIBUTING.md) and the [style guide](https://nera.js.org/docs/style-guide/).

## 📦 License

MIT, see [LICENSE](LICENSE).
