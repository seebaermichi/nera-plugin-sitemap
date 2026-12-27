// The pure sitemap builder: page data in, sitemaps.org XML out. No file
// system, no config — the hooks pass the resolved origin, basePath, robots
// default, site language and exclude patterns.

import { formatW3C, pageDate } from '@nera-static/plugin-utils/dates'
import { matchesAny } from '@nera-static/plugin-utils/glob'
import { escapeXml } from '@nera-static/plugin-utils/html'
import { pageLang } from '@nera-static/plugin-utils/lang'
import { isNoindex, isRenderedPage } from '@nera-static/plugin-utils/pages'
import { byString } from '@nera-static/plugin-utils/sort'
import { joinUrl, publicHref } from '@nera-static/plugin-utils/urls'
import { isText, textOr } from '@nera-static/plugin-utils/values'
import { gitDateOf } from './git.js'

const NAMESPACE = 'http://www.sitemaps.org/schemas/sitemap/0.9'
const XHTML_NAMESPACE = 'http://www.w3.org/1999/xhtml'

/** The protocol's cap for one sitemap file: 50,000 URLs. */
export const MAX_URLS = 50000

/** The protocol's cap for one uncompressed sitemap file: 50 MB. */
export const MAX_BYTES = 50 * 1024 * 1024

// The absolute URL a page is announced under. Only for URLs that are written
// or matched against canonical-links' ones: `meta.href` stays the page's
// identity for lookup, sorting, deduplication and `exclude`.
const pageUrl = (href, { origin, basePath, shortIndexUrls }) =>
    joinUrl(origin, basePath, publicHref(href, { short_index_urls: shortIndexUrls }))

/**
 * A page's `<lastmod>` in W3C Datetime form (UTC), or null: its updated
 * date (`updated`, `updatedAt`, `lastmod`, `dateModified`), else, with
 * `gitDates` (the opt-in `lastmod_from_git`), the date of the last commit
 * that touched its source file, else its published date (`date`,
 * `datePublished`, `published`). Git comes before the published date: a post
 * edited later would otherwise keep its publication date. `createdAt` is
 * never read: core fills it from the file's birth time, which CI stamps the
 * same for every file. A value that is not a real date (`2026-02-30`,
 * `soon`) is skipped with a warning and the next key is tried.
 *
 * @param {object} meta the page's `meta`
 * @param {{ warn?: (message: string) => void, gitDates?: Map<string, Date> }} [options]
 *   `gitDates` from `readGitDates`; without it git plays no part
 * @returns {string | null} e.g. `'2026-10-01'` or `'2026-10-01T07:30:00Z'`
 */
export function pickLastmod(meta, { warn = () => {}, gitDates } = {}) {
    const date = pageDate(meta, 'updated', { warn })
        ?? gitDateOf(meta, gitDates)
        ?? pageDate(meta, 'published', { warn })
    return formatW3C(date)
}

/**
 * Whether a page belongs in the sitemap: core renders it (a `layout` and an
 * `href`), and it is not opted out via `sitemap: false`, a `noindex`
 * robots value (frontmatter, else the site default) or an `exclude`
 * pattern.
 */
export function isListed(meta, { robots, exclude = [] } = {}) {
    if (!isRenderedPage(meta)) return false
    if (meta.sitemap === false) return false
    if (isNoindex(meta, { robots })) return false
    return !matchesAny(meta.href, exclude)
}

// Translations paired by a frontmatter key (the way canonical-links
// pairs them by its `page_identifier`): every listed page with a language
// and the same identifier value is one group. Within a group the first page
// per language in href order wins, so a duplicate cannot make the output
// depend on input order. A duplicate in a group that has translations is
// reported through `onWarning`, once per identifier value and language; in
// a one-language group it changes nothing, so a monolingual site never
// hears about it.
function pairByIdentifier(listed, identifier, langOf, onWarning) {
    const groups = new Map()
    const keyOf = new Map()
    for (const [href, meta] of listed) {
        const value = meta[identifier]
        const lang = langOf(meta)
        if (!lang || !(isText(value) || Number.isFinite(value))) continue
        const key = String(value)
        if (!groups.has(key)) groups.set(key, new Map())
        const group = groups.get(key)
        if (!group.has(lang)) group.set(lang, [])
        group.get(lang).push(href)
        keyOf.set(href, key)
    }
    for (const [key, group] of groups) {
        if (group.size < 2) continue
        for (const [lang, hrefs] of group) {
            if (hrefs.length < 2) continue
            onWarning(
                `${hrefs.length} pages share ${identifier} "${key}" in language "${lang}": ` +
                    `${hrefs.join(', ')}. The hreflang alternates use ${hrefs[0]} for ` +
                    `"${lang}"; give the others their own ${identifier}.`,
            )
        }
    }
    const firsts = new Map()
    for (const [key, group] of groups) {
        firsts.set(key, new Map([...group].map(([lang, hrefs]) => [lang, hrefs[0]])))
    }
    const translations = new Map()
    for (const [href, key] of keyOf) translations.set(href, firsts.get(key))
    return translations
}

// Translations taken from plugin-canonical-links' `meta.alternateLinks`.
// Its `href` is `origin + basePath + meta.href`, percent-encoded since
// canonical-links 2.3.0 and unencoded before it, and `origin + meta.href`
// before 2.2.3. With `shortIndexUrls` the encoded short form (`/de/` for
// `/de/index.html`) is known too, for a canonical-links that follows
// `short_index_urls`. Every form is resolved back to a listed page (set
// oldest first, so the current one wins if they collide) and the URL is
// rebuilt from that page's `href`; a link to an unlisted page (excluded,
// no layout) or to a page in another language than its `hreflang` is
// dropped.
function pairByAlternateLinks(listed, { origin, basePath, shortIndexUrls }, langOf) {
    const byUrl = new Map()
    for (const href of listed.keys()) byUrl.set(`${origin}${href}`, href)
    for (const href of listed.keys()) byUrl.set(`${origin}${basePath}${href}`, href)
    for (const href of listed.keys()) byUrl.set(joinUrl(origin, basePath, href), href)
    for (const href of listed.keys()) byUrl.set(pageUrl(href, { origin, basePath, shortIndexUrls }), href)

    const translations = new Map()
    for (const [href, meta] of listed) {
        const lang = langOf(meta)
        if (!lang) continue
        const group = new Map([[lang, href]])
        for (const link of Array.isArray(meta.alternateLinks) ? meta.alternateLinks : []) {
            const hreflang = textOr(link?.hreflang)
            if (!hreflang || group.has(hreflang)) continue
            const target = byUrl.get(link.href)
            if (target && langOf(listed.get(target)) === hreflang) group.set(hreflang, target)
        }
        translations.set(href, group)
    }
    return translations
}

/**
 * The hreflang alternates of every listed page: href → `[{ hreflang,
 * href }]` sorted by hreflang, the page itself included. Only pages with at
 * least two languages get an entry, so a monolingual site gets none.
 *
 * Translations come from `meta.alternateLinks` when plugin-canonical-links
 * filled it for any listed page, else from pairing pages by the frontmatter
 * key `identifier`. A page's language is `meta.lang`, else the site's `lang`,
 * both trimmed; a page with neither is never paired.
 * Two translated pages sharing an identifier and a language are reported
 * through `onWarning`; the first in href order is kept.
 *
 * @param {Map<string, object>} listed listed pages, href → meta, in href order
 * @param {{ origin: string, basePath?: string, shortIndexUrls?: unknown, lang?: string,
 *   identifier?: string, onWarning?: (message: string) => void }} options
 *   `shortIndexUrls` the site's `short_index_urls`: with `true`, short
 *   canonical-links URLs are resolved as well
 * @returns {Map<string, Array<{ hreflang: string, href: string }>>}
 */
export function collectAlternates(listed, {
    origin,
    basePath = '',
    shortIndexUrls,
    lang,
    identifier = 'slug',
    onWarning = () => {},
}) {
    const langOf = (meta) => pageLang(meta, { lang }, '')
    const fromLinks = [...listed.values()]
        .some((meta) => Array.isArray(meta.alternateLinks) && meta.alternateLinks.length > 0)
    const translations = fromLinks
        ? pairByAlternateLinks(listed, { origin, basePath: basePath || '', shortIndexUrls }, langOf)
        : pairByIdentifier(listed, identifier, langOf, onWarning)

    const alternates = new Map()
    for (const [href, group] of translations) {
        if (group.size < 2) continue
        alternates.set(href, [...group]
            .sort(([a], [b]) => byString(a, b))
            .map(([hreflang, target]) => ({ hreflang, href: target })))
    }
    return alternates
}

/**
 * The sitemap XML for `pagesData`. Listed pages are deduplicated and
 * sorted by `href` (plain string order), so the same site always yields
 * a byte-identical file. With `alternates: 'auto'` every page that has
 * translations gets `xhtml:link` alternates, and only then does
 * `<urlset>` declare the `xhtml` namespace.
 *
 * @param {Array<{ meta: object }>} pagesData core's page data
 * @param {{ origin: string, basePath?: string, shortIndexUrls?: unknown, robots?: string,
 *   exclude?: string[], lang?: string, alternates?: 'auto' | false, identifier?: string,
 *   gitDates?: Map<string, Date>,
 *   onWarning?: (message: string) => void }} options
 *   `origin` already trimmed (`resolveOrigin`), `shortIndexUrls` the site's
 *   `short_index_urls` (only `true` writes `/` for `/index.html`), `robots` and `lang` the
 *   site-wide `app.robots`/`app.lang` defaults, `identifier` the frontmatter
 *   key pairing translations, `onWarning` told about duplicate translations
 *   and about frontmatter dates that are not real dates
 * @returns {string}
 */
export function buildSitemap(pagesData, {
    origin,
    basePath = '',
    shortIndexUrls,
    robots,
    exclude = [],
    lang,
    alternates = 'auto',
    identifier = 'slug',
    gitDates,
    onWarning = () => {},
}) {
    const byHref = new Map()
    for (const page of pagesData || []) {
        const meta = page && page.meta
        if (!isListed(meta, { robots, exclude })) continue
        if (!byHref.has(meta.href)) byHref.set(meta.href, meta)
    }

    const listed = new Map([...byHref].sort(([a], [b]) => byString(a, b)))
    const alternatesOf = alternates === false
        ? new Map()
        : collectAlternates(listed, { origin, basePath, shortIndexUrls, lang, identifier, onWarning })
    const url = (href) => escapeXml(pageUrl(href, { origin, basePath, shortIndexUrls }))

    const body = []
    for (const [href, meta] of listed) {
        body.push('    <url>')
        body.push(`        <loc>${url(href)}</loc>`)
        const lastmod = pickLastmod(meta, { warn: onWarning, gitDates })
        if (lastmod) body.push(`        <lastmod>${lastmod}</lastmod>`)
        for (const alternate of alternatesOf.get(href) || []) {
            body.push(
                '        <xhtml:link rel="alternate" ' +
                    `hreflang="${escapeXml(alternate.hreflang)}" href="${url(alternate.href)}"/>`,
            )
        }
        body.push('    </url>')
    }
    const xhtml = alternatesOf.size > 0 ? ` xmlns:xhtml="${XHTML_NAMESPACE}"` : ''
    const lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        `<urlset xmlns="${NAMESPACE}"${xhtml}>`,
        ...body,
        '</urlset>',
    ]
    return `${lines.join('\n')}\n`
}

/**
 * A warning naming every protocol cap the sitemap `xml` exceeds, or null
 * when it is within both. The file is still written as one; this
 * only tells the site owner that search engines may ignore it.
 */
export function protocolLimitWarning(xml) {
    // `<url>` cannot occur inside a <loc>: joinUrl percent-encodes `<`.
    const urls = (xml.match(/<url>/g) || []).length
    const bytes = Buffer.byteLength(xml)
    const exceeded = []
    if (urls > MAX_URLS) exceeded.push(`${urls} URLs (limit ${MAX_URLS})`)
    if (bytes > MAX_BYTES) exceeded.push(`${bytes} bytes (limit ${MAX_BYTES})`)
    if (exceeded.length === 0) return null
    return `the sitemap has ${exceeded.join(' and ')}, above the sitemaps.org ` +
        'limit for one file, so search engines may ignore it. It was written ' +
        'as one file anyway; a sitemap index is not supported yet.'
}
