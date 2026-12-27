import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { captureConsole, useSiteCwd, writeFiles } from '@nera-static/test-utils'
import * as plugin from '../index.js'

const pageData = (href, extra = {}) => ({ content: '', meta: { layout: 'pages/default.pug', href, ...extra } })

let warnings
let cwd

beforeEach(() => {
    warnings = captureConsole('warn')
    cwd = useSiteCwd()
})

describe('plugin hooks', () => {
    it('exports the hooks and nothing else', () => {
        expect(Object.keys(plugin).sort()).toEqual(['getAppData', 'getAssets'])
    })

    it('exports the synchronous hooks core calls', () => {
        expect(typeof plugin.getAppData).toBe('function')
        expect(typeof plugin.getAssets).toBe('function')
        expect(plugin.getAppData.constructor.name).toBe('Function')
        expect(plugin.getAssets.constructor.name).toBe('Function')
    })

    it('getAppData returns the app object unchanged on a current core', () => {
        const app = { lang: 'en', origin: 'https://example.com' }
        expect(plugin.getAppData({ app, pagesData: [] })).toBe(app)
    })

    it('getAppData throws when the site runs a core without getAssets', () => {
        writeFiles(cwd, {
            'package.json': '{}',
            'node_modules/@nera-static/core/package.json': '{"name":"@nera-static/core","version":"4.12.0"}',
        })
        expect(() => plugin.getAppData({ app: {}, pagesData: [] })).toThrow(
            /^plugin-sitemap: @nera-static\/core 4\.12\.0 is too old; it needs >= 4\.13\.0 \(the getAssets hook\)/,
        )
    })

    it('getAppData passes on the first core with getAssets', () => {
        writeFiles(cwd, {
            'package.json': '{}',
            'node_modules/@nera-static/core/package.json': '{"name":"@nera-static/core","version":"4.13.0"}',
        })
        const app = { lang: 'en' }
        expect(plugin.getAppData({ app })).toBe(app)
    })
})

describe('getAssets', () => {
    it('writes the sitemap and robots.txt to the cache and returns their entries for public/', () => {
        const result = plugin.getAssets({
            app: { origin: 'https://example.com/' },
            pagesData: [pageData('/b.html'), pageData('/a.html', { date: '2026-10-01' }), { meta: { href: '/nolayout.html' } }],
        })
        const from = path.join(cwd, '.nera-cache/sitemap/sitemap.xml')
        const robots = path.join(cwd, '.nera-cache/sitemap/robots.txt')
        expect(result).toEqual([{ from, to: 'sitemap.xml' }, { from: robots, to: 'robots.txt' }])
        expect(fs.readFileSync(robots, 'utf-8')).toContain('Sitemap: https://example.com/sitemap.xml\n')
        expect(fs.readFileSync(from, 'utf-8')).toBe([
            '<?xml version="1.0" encoding="UTF-8"?>',
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
            '    <url>',
            '        <loc>https://example.com/a.html</loc>',
            '        <lastmod>2026-10-01</lastmod>',
            '    </url>',
            '    <url>',
            '        <loc>https://example.com/b.html</loc>',
            '    </url>',
            '</urlset>',
            '',
        ].join('\n'))
        expect(warnings()).toEqual([])
    })

    describe('with lastmod_from_git', () => {
        const git = (args, date) => execFileSync(
            'git',
            ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args],
            { cwd, stdio: 'ignore', env: { ...process.env, GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: date } },
        )
        const sitePages = () => [
            pageData('/edited.html', { date: '2021-01-19' }),
            pageData('/authored.html', { date: '2021-01-19', updated: '2026-12-25' }),
            pageData('/imprint.html'),
            pageData('/tags/nera.html'),
            pageData('/tags/dated.html', { date: '2026-10-01' }),
        ]
        const lastmods = () => Object.fromEntries(
            [...fs.readFileSync(path.join(cwd, '.nera-cache/sitemap/sitemap.xml'), 'utf-8')
                .matchAll(/<loc>https:\/\/example\.com(.*?)<\/loc>(?:\s*<lastmod>(.*?)<\/lastmod>)?/g)]
                .map(([, href, lastmod]) => [href, lastmod ?? null]),
        )
        const commitPages = (folder = 'pages') => {
            writeFiles(cwd, {
                [`${folder}/edited.md`]: 'a',
                [`${folder}/authored.md`]: 'b',
                [`${folder}/imprint.md`]: 'c',
            })
            git(['init', '-q', '-b', 'main'], '2026-10-09T00:00:00Z')
            git(['add', '-A'], '2026-10-09T00:00:00Z')
            git(['commit', '-q', '-m', 'one'], '2026-10-09T00:00:00Z')
            writeFiles(cwd, { [`${folder}/edited.md`]: 'a2' })
            git(['commit', '-q', '-am', 'two'], '2026-12-24T08:15:00Z')
        }

        it('puts the last commit between the authored change date and the publication date', () => {
            writeFiles(cwd, { 'config/sitemap.yaml': 'lastmod_from_git: true\n' })
            commitPages()

            plugin.getAssets({ app: { origin: 'https://example.com' }, pagesData: sitePages() })

            expect(lastmods()).toEqual({
                '/authored.html': '2026-12-25',
                '/edited.html': '2026-12-24T08:15:00Z',
                '/imprint.html': '2026-10-09',
                '/tags/dated.html': '2026-10-01',
                '/tags/nera.html': null,
            })
            expect(warnings()).toEqual([])
        })

        it('reads the folder folders.pages names', () => {
            writeFiles(cwd, { 'config/sitemap.yaml': 'lastmod_from_git: true\n' })
            commitPages('content')

            plugin.getAssets({ app: { origin: 'https://example.com', folders: { pages: './content' } }, pagesData: sitePages() })

            expect(lastmods()['/edited.html']).toBe('2026-12-24T08:15:00Z')
            expect(warnings()).toEqual([])
        })

        it('does not ask git without the key: the same sitemap in a repository as outside one', () => {
            plugin.getAssets({ app: { origin: 'https://example.com' }, pagesData: sitePages() })
            const outside = lastmods()
            commitPages()

            plugin.getAssets({ app: { origin: 'https://example.com' }, pagesData: sitePages() })

            expect(lastmods()).toEqual(outside)
            expect(outside).toEqual({
                '/authored.html': '2026-12-25',
                '/edited.html': '2021-01-19',
                '/imprint.html': null,
                '/tags/dated.html': '2026-10-01',
                '/tags/nera.html': null,
            })
            expect(warnings()).toEqual([])
        })

        it('warns once and keeps the frontmatter dates where git has no history', () => {
            writeFiles(cwd, { 'config/sitemap.yaml': 'lastmod_from_git: true\n', 'pages/edited.md': 'a' })
            const ceiling = process.env.GIT_CEILING_DIRECTORIES
            process.env.GIT_CEILING_DIRECTORIES = path.dirname(cwd)
            try {
                plugin.getAssets({ app: { origin: 'https://example.com' }, pagesData: sitePages() })
            } finally {
                if (ceiling === undefined) delete process.env.GIT_CEILING_DIRECTORIES
                else process.env.GIT_CEILING_DIRECTORIES = ceiling
            }

            expect(lastmods()['/edited.html']).toBe('2021-01-19')
            expect(warnings()).toHaveLength(1)
            expect(warnings()[0]).toMatch(/^⚠️ plugin-sitemap: lastmod_from_git: git gave no history for pages/)
        })

        it('warns about an invalid value and uses the default', () => {
            writeFiles(cwd, { 'config/sitemap.yaml': 'lastmod_from_git: "yes"\n' })
            commitPages()

            plugin.getAssets({ app: { origin: 'https://example.com' }, pagesData: sitePages() })

            expect(lastmods()['/edited.html']).toBe('2021-01-19')
            expect(warnings()).toEqual(['⚠️ plugin-sitemap: config/sitemap.yaml: invalid lastmod_from_git "yes", using false'])
        })
    })

    it('works without any config file (all defaults)', () => {
        const [entry, robots] = plugin.getAssets({ app: { origin: 'https://example.com' }, pagesData: [pageData('/index.html')] })
        expect(entry.to).toBe('sitemap.xml')
        expect(robots.to).toBe('robots.txt')
        expect(fs.readFileSync(entry.from, 'utf-8')).toContain('<loc>https://example.com/index.html</loc>')
    })

    it('applies basePath, app.robots, exclude and output from the config', () => {
        writeFiles(cwd, { 'config/sitemap.yaml': 'output: seo/map.xml\nexclude: [/drafts/*]\n' })
        const [entry, robots] = plugin.getAssets({
            app: { origin: 'https://example.com', basePath: '/sub', robots: 'index, follow' },
            pagesData: [pageData('/index.html'), pageData('/drafts/x.html'), pageData('/hidden.html', { robots: 'noindex' })],
        })
        expect(fs.readFileSync(robots.from, 'utf-8')).toContain('Sitemap: https://example.com/sub/seo/map.xml\n')
        expect(entry).toEqual({ from: path.join(cwd, '.nera-cache/sitemap/seo/map.xml'), to: 'seo/map.xml' })
        const xml = fs.readFileSync(entry.from, 'utf-8')
        expect(xml).toContain('<loc>https://example.com/sub/index.html</loc>')
        expect(xml).not.toContain('drafts')
        expect(xml).not.toContain('hidden')
    })

    it('writes hreflang alternates with app.lang as the default and honours the alternates config', () => {
        const pagesData = [pageData('/index.html', { key: 'home' }), pageData('/de/index.html', { lang: 'de', key: 'home' })]
        const app = { origin: 'https://example.com', lang: 'en' }
        writeFiles(cwd, { 'config/sitemap.yaml': 'alternates_identifier: key\n' })
        const [entry] = plugin.getAssets({ app, pagesData })
        expect(fs.readFileSync(entry.from, 'utf-8'))
            .toContain('<xhtml:link rel="alternate" hreflang="en" href="https://example.com/index.html"/>')

        writeFiles(cwd, { 'config/sitemap.yaml': 'alternates_identifier: key\nalternates: false\n' })
        plugin.getAssets({ app, pagesData })
        expect(fs.readFileSync(entry.from, 'utf-8')).not.toContain('xhtml')
    })

    it('takes the origin from config/canonical-links.yaml when app.yaml has none', () => {
        writeFiles(cwd, { 'config/canonical-links.yaml': 'app_origin: https://example.org/\n' })
        const [entry] = plugin.getAssets({ app: {}, pagesData: [pageData('/index.html')] })
        expect(fs.readFileSync(entry.from, 'utf-8')).toContain('<loc>https://example.org/index.html</loc>')
    })

    it('never writes outside the cache when output tries to escape public/', () => {
        writeFiles(cwd, { 'config/sitemap.yaml': 'output: ../../evil.xml\n' })
        const [entry] = plugin.getAssets({ app: { origin: 'https://example.com' }, pagesData: [] })
        expect(entry).toEqual({ from: path.join(cwd, '.nera-cache/sitemap/sitemap.xml'), to: 'sitemap.xml' })
        // `.nera-cache/sitemap/../../evil.xml` would land in the site root.
        expect(fs.existsSync(path.join(cwd, 'evil.xml'))).toBe(false)
        expect(warnings()).toHaveLength(1)
    })

    it('warns once and returns [] without an origin, writing nothing', () => {
        expect(plugin.getAssets({ app: {}, pagesData: [pageData('/index.html')] })).toEqual([])
        expect(warnings()).toHaveLength(1)
        expect(warnings()[0])
            .toMatch(/plugin-sitemap: no site origin.*config\/app\.yaml.*canonical-links\.yaml/)
        expect(fs.existsSync(path.join(cwd, '.nera-cache'))).toBe(false)
    })

    it('returns no robots.txt entry with robots: false in the config', () => {
        writeFiles(cwd, { 'config/sitemap.yaml': 'robots: false\n' })
        const entries = plugin.getAssets({ app: { origin: 'https://example.com' }, pagesData: [pageData('/index.html')] })
        expect(entries.map((entry) => entry.to)).toEqual(['sitemap.xml'])
        expect(fs.existsSync(path.join(cwd, '.nera-cache/sitemap/robots.txt'))).toBe(false)
    })

    it('leaves the site\'s own robots.txt alone and warns when it lacks a Sitemap line', () => {
        writeFiles(cwd, { 'theme/assets/robots.txt': 'User-agent: *\nDisallow: /private/\n' })
        const entries = plugin.getAssets({
            app: { origin: 'https://example.com', basePath: '/sub', folders: { assets: './theme/assets' } },
            pagesData: [pageData('/index.html')],
        })
        expect(entries.map((entry) => entry.to)).toEqual(['sitemap.xml'])
        expect(warnings()).toHaveLength(1)
        expect(warnings()[0]).toMatch(/theme\/assets\/robots\.txt has no Sitemap line/)
        expect(warnings()[0]).toMatch(/Add: Sitemap: https:\/\/example\.com\/sub\/sitemap\.xml$/)
    })

    it('writes no robots.txt without an origin', () => {
        expect(plugin.getAssets({ app: {}, pagesData: [pageData('/index.html')] })).toEqual([])
        expect(fs.existsSync(path.join(cwd, '.nera-cache/sitemap/robots.txt'))).toBe(false)
    })

    it('returns an array when called without arguments', () => {
        expect(plugin.getAssets()).toEqual([])
    })

    it('gives byte-identical output for the same site', () => {
        const args = { app: { origin: 'https://example.com' }, pagesData: [pageData('/b.html'), pageData('/a.html')] }
        const [first] = plugin.getAssets(args)
        const once = fs.readFileSync(first.from, 'utf-8')
        plugin.getAssets({ ...args, pagesData: [...args.pagesData].reverse() })
        expect(fs.readFileSync(first.from, 'utf-8')).toBe(once)
    })

    it('warns above the protocol cap and still writes one sitemap', () => {
        const pagesData = Array.from({ length: 50001 }, (_, index) => pageData(`/p${index}.html`))
        const [entry] = plugin.getAssets({ app: { origin: 'https://example.com' }, pagesData })
        expect(warnings()).toHaveLength(1)
        expect(warnings()[0]).toMatch(/plugin-sitemap: the sitemap has 50001 URLs \(limit 50000\)/)
        expect(entry.to).toBe('sitemap.xml')
        expect(fs.existsSync(entry.from)).toBe(true)
    })
})
