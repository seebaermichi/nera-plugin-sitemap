import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, beforeAll } from 'vitest'
import { buildSite, makeSite, readPublic } from '@nera-static/test-utils'

// End to end through core's real pipeline (ROADMAP slice 6): a throwaway
// site in a temp dir loads this repo's index.js as a local plugin from its
// `plugins/` folder, and `run()` builds it — core's frontmatter parsing,
// every plugin hook, and the `getAssets` copy into public/.

const pluginEntry = path.resolve(import.meta.dirname, '../index.js')

const markdown = (frontmatter, body = 'Text.') => `---\n${frontmatter}\n---\n${body}\n`

/**
 * A bilingual site (en at the root, de under /de) with one page for each
 * D3/D4 case, on top of `makeSite`'s package.json, app.yaml (origin
 * https://example.com/) and layout. `files` adds or overrides site files by
 * relative path.
 *
 * @param {Record<string, string>} [files] relative path -> content
 * @returns {string} the site root
 */
function makeSitemapSite(files = {}) {
    return makeSite({
        plugins: { sitemap: pluginEntry },
        files: {
            'pages/index.md': markdown('title: Home\nlayout: layout.pug\ndate: 2026-10-01'),
            'pages/q&a.md': markdown('title: Q and A\nlayout: layout.pug\nlastmod: 2026-10-05T12:30:00Z'),
            'pages/de/index.md': markdown('title: Start\nlayout: layout.pug\nlang: de\nupdatedAt: 2026-09-15'),
            'pages/de/impressum.md': markdown('title: Impressum\nlayout: layout.pug\nlang: de'),
            'pages/fragment.md': markdown('title: No layout, never rendered'),
            'pages/hidden.md': markdown('title: Hidden\nlayout: layout.pug\nsitemap: false'),
            'pages/private.md': markdown('title: Private\nlayout: layout.pug\nrobots: noindex, follow'),
            ...files,
        },
    })
}

const exists = (root, rel) => fs.existsSync(path.join(root, 'public', rel))

const SITEMAP = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    '    <url>',
    '        <loc>https://example.com/de/impressum.html</loc>',
    '    </url>',
    '    <url>',
    '        <loc>https://example.com/de/index.html</loc>',
    '        <lastmod>2026-09-15</lastmod>',
    '    </url>',
    '    <url>',
    '        <loc>https://example.com/index.html</loc>',
    '        <lastmod>2026-10-01</lastmod>',
    '    </url>',
    '    <url>',
    '        <loc>https://example.com/q&amp;a.html</loc>',
    '        <lastmod>2026-10-05T12:30:00Z</lastmod>',
    '    </url>',
    '</urlset>',
    '',
].join('\n')

const ROBOTS = 'User-agent: *\nAllow: /\n\nSitemap: https://example.com/sitemap.xml\n'

describe('a bilingual site without config/sitemap.yaml', () => {
    let root
    let warnings

    beforeAll(async () => {
        root = makeSitemapSite()
        warnings = (await buildSite(root)).warnings
    }, 60_000)

    it('builds without warnings', () => {
        expect(warnings).toEqual([])
    })

    it('writes public/sitemap.xml with every rendered, indexable page of both languages', () => {
        expect(readPublic(root, 'sitemap.xml')).toBe(SITEMAP)
    })

    it('writes the robots.txt pointer (D6)', () => {
        expect(readPublic(root, 'robots.txt')).toBe(ROBOTS)
    })

    it('renders the excluded pages, so they are missing only from the sitemap', () => {
        expect(exists(root, 'hidden.html')).toBe(true)
        expect(exists(root, 'private.html')).toBe(true)
        expect(exists(root, 'fragment.html')).toBe(false)
    })

    it('writes a byte-identical sitemap and robots.txt on a second build', async () => {
        const first = [readPublic(root, 'sitemap.xml'), readPublic(root, 'robots.txt')]
        expect((await buildSite(root)).warnings).toEqual([])
        expect([readPublic(root, 'sitemap.xml'), readPublic(root, 'robots.txt')]).toEqual(first)
    }, 60_000)
})

describe('a site deployed under base_path', () => {
    let root
    let warnings

    beforeAll(async () => {
        root = makeSitemapSite({
            'config/app.yaml': 'name: Demo\nlang: en\nbase_path: /sub/\n',
            'config/canonical-links.yaml': 'app_origin: https://example.org\n',
            'config/sitemap.yaml': 'output: seo/map.xml\nexclude:\n    - /de/*\n',
        })
        warnings = (await buildSite(root)).warnings
    }, 60_000)

    it('builds without warnings', () => {
        expect(warnings).toEqual([])
    })

    it('prefixes every URL with base_path exactly once, origin from canonical-links', () => {
        const xml = readPublic(root, 'seo/map.xml')
        expect([...xml.matchAll(/<loc>(.*)<\/loc>/g)].map((match) => match[1])).toEqual([
            'https://example.org/sub/index.html',
            'https://example.org/sub/q&amp;a.html',
        ])
    })

    it('points robots.txt at the configured output under base_path', () => {
        expect(readPublic(root, 'robots.txt')).toBe(
            'User-agent: *\nAllow: /\n\nSitemap: https://example.org/sub/seo/map.xml\n',
        )
        expect(exists(root, 'sitemap.xml')).toBe(false)
    })
})

describe('a base_path site with short_index_urls: true', () => {
    let root
    let warnings

    beforeAll(async () => {
        root = makeSitemapSite({
            'config/app.yaml': 'name: Demo\nlang: en\norigin: https://example.org\nbase_path: /sub/\nshort_index_urls: true\n',
            'pages/index.md': markdown('title: Home\nlayout: layout.pug\nslug: home'),
            'pages/de/index.md': markdown('title: Start\nlayout: layout.pug\nlang: de\nslug: home'),
        })
        warnings = (await buildSite(root)).warnings
    }, 60_000)

    it('builds without warnings', () => {
        expect(warnings).toEqual([])
    })

    it('lists the index pages and their alternates under the folder URL', () => {
        const xml = readPublic(root, 'sitemap.xml')
        expect([...xml.matchAll(/<loc>(.*)<\/loc>/g)].map((match) => match[1])).toEqual([
            'https://example.org/sub/de/impressum.html',
            'https://example.org/sub/de/',
            'https://example.org/sub/',
            'https://example.org/sub/q&amp;a.html',
        ])
        expect(xml).toContain('hreflang="de" href="https://example.org/sub/de/"/>')
        expect(xml).toContain('hreflang="en" href="https://example.org/sub/"/>')
        expect(xml).not.toContain('index.html')
    })

    it('keeps the full sitemap URL in robots.txt and the files in public/', () => {
        expect(readPublic(root, 'robots.txt')).toBe(
            'User-agent: *\nAllow: /\n\nSitemap: https://example.org/sub/sitemap.xml\n',
        )
        expect(exists(root, 'de/index.html')).toBe(true)
    })
})

describe('a site with its own robots.txt', () => {
    let root
    let warnings

    beforeAll(async () => {
        root = makeSitemapSite({ 'assets/robots.txt': 'User-agent: *\nDisallow: /private.html\n' })
        warnings = (await buildSite(root)).warnings
    }, 60_000)

    it('keeps the site file and warns with the line to add', () => {
        expect(readPublic(root, 'robots.txt')).toBe('User-agent: *\nDisallow: /private.html\n')
        expect(warnings).toEqual([
            '⚠️ plugin-sitemap: assets/robots.txt has no Sitemap line, so crawlers ' +
                'reading it will not find the sitemap. Add: Sitemap: https://example.com/sitemap.xml',
        ])
    })

    it('still writes the sitemap', () => {
        expect(readPublic(root, 'sitemap.xml')).toBe(SITEMAP)
    })
})

describe('a site whose .neraignore excludes its own robots.txt', () => {
    let root
    let warnings

    beforeAll(async () => {
        root = makeSitemapSite({
            'assets/robots.txt': 'User-agent: *\nDisallow: /private.html\n',
            '.neraignore': 'robots.txt\n',
        })
        warnings = (await buildSite(root)).warnings
    }, 60_000)

    it('writes the generated pointer instead, without a missing-Sitemap warning', () => {
        expect(readPublic(root, 'robots.txt')).toBe(ROBOTS)
        expect(warnings).toEqual([])
    })
})

describe('a bilingual site with two pages sharing a slug in one language', () => {
    let root
    let warnings

    beforeAll(async () => {
        root = makeSitemapSite({
            'pages/about.md': markdown('title: About\nlayout: layout.pug\nslug: about'),
            'pages/about-old.md': markdown('title: About (old)\nlayout: layout.pug\nslug: about'),
            'pages/de/about.md': markdown('title: Über\nlayout: layout.pug\nlang: de\nslug: about'),
        })
        warnings = (await buildSite(root)).warnings
    }, 60_000)

    it('warns once, naming the slug, the language and both pages', () => {
        expect(warnings).toEqual([
            '⚠️ plugin-sitemap: 2 pages share slug "about" in language "en": ' +
                '/about-old.html, /about.html. The hreflang alternates use /about-old.html ' +
                'for "en"; give the others their own slug.',
        ])
    })

    it('still lists both pages, the first in href order as the alternate', () => {
        const xml = readPublic(root, 'sitemap.xml')
        expect(xml).toContain('<loc>https://example.com/about.html</loc>')
        expect(xml).toContain('hreflang="en" href="https://example.com/about-old.html"')
        expect(xml).not.toContain('hreflang="en" href="https://example.com/about.html"')
    })
})

describe('a site in a git repository with lastmod_from_git: true', () => {
    let root
    let warnings

    beforeAll(async () => {
        root = makeSitemapSite({ 'config/sitemap.yaml': 'lastmod_from_git: true\n' })
        const git = (args, date) => execFileSync(
            'git',
            ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args],
            { cwd: root, stdio: 'ignore', env: { ...process.env, GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: date } },
        )
        git(['init', '-q', '-b', 'main'], '2026-11-02T00:00:00Z')
        git(['add', '-A'], '2026-11-02T00:00:00Z')
        git(['commit', '-q', '-m', 'site'], '2026-11-02T00:00:00Z')
        warnings = (await buildSite(root)).warnings
    }, 60_000)

    it('dates a page without an updated date by its last commit, ahead of its publication date', () => {
        expect(warnings).toEqual([])
        expect(readPublic(root, 'sitemap.xml')).toBe(
            SITEMAP
                .replace('impressum.html</loc>', 'impressum.html</loc>\n        <lastmod>2026-11-02</lastmod>')
                .replace('<lastmod>2026-10-01</lastmod>', '<lastmod>2026-11-02</lastmod>'),
        )
    })
})

describe('a site without an origin', () => {
    let root
    let warnings

    beforeAll(async () => {
        root = makeSitemapSite({ 'config/app.yaml': 'name: Demo\nlang: en\n' })
        warnings = (await buildSite(root)).warnings
    }, 60_000)

    it('warns once and writes neither sitemap nor robots.txt (D2)', () => {
        expect(warnings).toHaveLength(1)
        expect(warnings[0]).toMatch(/^⚠️ plugin-sitemap: no site origin/)
        expect(exists(root, 'sitemap.xml')).toBe(false)
        expect(exists(root, 'robots.txt')).toBe(false)
        expect(exists(root, 'index.html')).toBe(true)
    })
})
