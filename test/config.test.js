import { describe, it, expect, beforeEach } from 'vitest'
import { createLogger } from '@nera-static/plugin-utils/log'
import { captureConsole, tempDir, writeFiles } from '@nera-static/test-utils'
import { defaults, loadConfig, normalizeConfig, safeOutput } from '../src/config.js'

// The plugin's own logger, so the warnings read exactly as a build prints them.
const { warn } = createLogger('plugin-sitemap')
const normalize = (raw) => normalizeConfig(raw, { warn })

let warnings

beforeEach(() => {
    warnings = captureConsole('warn')
})

describe('normalizeConfig', () => {
    it('returns the defaults for an empty or missing config', () => {
        expect(normalize({})).toEqual(defaults())
        expect(normalize(null)).toEqual(defaults())
        expect(normalize(undefined)).toEqual(defaults())
        expect(warnings()).toEqual([])
    })

    it('defaults match the ROADMAP configuration', () => {
        expect(defaults()).toEqual({
            output: 'sitemap.xml',
            exclude: [],
            robots: true,
            alternates: 'auto',
            alternates_identifier: 'slug',
            lastmod_from_git: false,
        })
    })

    it('reads lastmod_from_git as true or false and warns about anything else', () => {
        expect(normalize({ lastmod_from_git: true }).lastmod_from_git).toBe(true)
        expect(normalize({ lastmod_from_git: false }).lastmod_from_git).toBe(false)
        expect(warnings()).toEqual([])
        for (const value of ['true', 'yes', 1, ['x']]) {
            expect(normalize({ lastmod_from_git: value }).lastmod_from_git).toBe(false)
        }
        expect(warnings()).toHaveLength(4)
        expect(warnings()[0]).toBe('⚠️ plugin-sitemap: config/sitemap.yaml: invalid lastmod_from_git "true", using false')
    })

    it('accepts valid values', () => {
        expect(normalize({
            output: 'seo/map.xml',
            exclude: ['/drafts/*', '/404.html'],
            robots: false,
            alternates: false,
            alternates_identifier: 'translation_key',
            lastmod_from_git: true,
        })).toEqual({
            output: 'seo/map.xml',
            exclude: ['/drafts/*', '/404.html'],
            robots: false,
            alternates: false,
            alternates_identifier: 'translation_key',
            lastmod_from_git: true,
        })
        expect(warnings()).toEqual([])
    })

    it('treats a key present but empty like an absent key', () => {
        expect(normalize({
            output: null,
            exclude: null,
            robots: null,
            alternates: null,
            alternates_identifier: null,
        })).toEqual(defaults())
    })

    it('falls back to the default output when it would escape public/', () => {
        for (const output of ['../sitemap.xml', 'a/../../x.xml', '/sitemap.xml', 'C:\\x.xml', '..\\x.xml', '', '  ', '.', 'dir/', 42]) {
            expect(normalize({ output }).output).toBe('sitemap.xml')
        }
        expect(warnings()).toContain(
            '⚠️ plugin-sitemap: config/sitemap.yaml: invalid output "../sitemap.xml", using "sitemap.xml"',
        )
    })

    it('falls back to the default output when it would collide with robots.txt', () => {
        for (const output of ['robots.txt', './robots.txt', 'a/../robots.txt']) {
            expect(normalize({ output }).output).toBe('sitemap.xml')
        }
        expect(warnings()).toContain(
            '⚠️ plugin-sitemap: config/sitemap.yaml: invalid output "robots.txt", using "sitemap.xml"',
        )
        expect(normalize({ output: 'seo/robots.txt' }).output).toBe('seo/robots.txt')
    })

    it('treats a single exclude string as a one-item list and drops non-strings', () => {
        expect(normalize({ exclude: '/drafts/*' }).exclude).toEqual(['/drafts/*'])
        expect(warnings()).toEqual([])
        expect(normalize({ exclude: ['/a', 3, '', null, '/b'] }).exclude).toEqual(['/a', '/b'])
        expect(warnings()).toContain(
            '⚠️ plugin-sitemap: config/sitemap.yaml: ignoring exclude entries that are not non-empty strings',
        )
    })

    it('falls back to [] for an exclude that is neither a string nor a list', () => {
        expect(normalize({ exclude: { a: 1 } }).exclude).toEqual([])
        expect(warnings()).toHaveLength(1)
    })

    it('counts anything but false as robots: true', () => {
        expect(normalize({ robots: false }).robots).toBe(false)
        expect(normalize({ robots: 'no' }).robots).toBe(true)
        expect(normalize({ robots: 0 }).robots).toBe(true)
        expect(normalize({ robots: true }).robots).toBe(true)
    })

    it('reads alternates: true as auto and warns for any other value', () => {
        expect(normalize({ alternates: true }).alternates).toBe('auto')
        expect(warnings()).toEqual([])
        expect(normalize({ alternates: 'always' }).alternates).toBe('auto')
        expect(warnings()).toContainEqual(expect.stringContaining('invalid alternates "always"'))
    })

    it('falls back to slug for an alternates_identifier that is not a non-empty string', () => {
        expect(normalize({ alternates_identifier: ' key ' }).alternates_identifier).toBe('key')
        for (const value of ['', '  ', 3, ['slug']]) {
            expect(normalize({ alternates_identifier: value }).alternates_identifier).toBe('slug')
        }
        expect(warnings()).toHaveLength(4)
    })

    it('warns about unknown keys and a non-mapping top level', () => {
        expect(normalize({ changefreq: 'daily' })).toEqual(defaults())
        expect(warnings()).toContain(
            '⚠️ plugin-sitemap: config/sitemap.yaml: ignoring unknown key "changefreq"',
        )
        expect(normalize(['x'])).toEqual(defaults())
        expect(normalize('x')).toEqual(defaults())
        expect(warnings()).toHaveLength(3)
    })

    it('warns about keys every object inherits, such as constructor, as unknown', () => {
        expect(normalize({ constructor: 'x', toString: 'y' })).toEqual(defaults())
        expect(warnings()).toEqual([
            '⚠️ plugin-sitemap: config/sitemap.yaml: ignoring unknown key "constructor"',
            '⚠️ plugin-sitemap: config/sitemap.yaml: ignoring unknown key "toString"',
        ])
    })

    it('hands out a fresh default config on every call', () => {
        defaults().exclude.push('/x')
        expect(defaults().exclude).toEqual([])
        expect(normalize({}).exclude).toEqual([])
    })
})

describe('safeOutput', () => {
    it('normalizes a relative path inside public/', () => {
        expect(safeOutput('sitemap.xml')).toBe('sitemap.xml')
        expect(safeOutput(' ./seo//map.xml ')).toBe('seo/map.xml')
        expect(safeOutput('a/../map.xml')).toBe('map.xml')
        expect(safeOutput('seo\\map.xml')).toBe('seo/map.xml')
    })

    it('rejects anything that leaves public/ or names no file', () => {
        expect(safeOutput('..')).toBeNull()
        expect(safeOutput('../x.xml')).toBeNull()
        expect(safeOutput('/x.xml')).toBeNull()
        expect(safeOutput('d:/x.xml')).toBeNull()
        expect(safeOutput('./')).toBeNull()
        expect(safeOutput(undefined)).toBeNull()
    })
})

describe('loadConfig', () => {
    it('yields the defaults when the site has no config file', () => {
        expect(loadConfig({ cwd: tempDir('nera-sitemap-'), warn })).toEqual(defaults())
        expect(warnings()).toEqual([])
    })

    it('reads config/sitemap.yaml from the site root', () => {
        const cwd = tempDir('nera-sitemap-')
        writeFiles(cwd, { 'config/sitemap.yaml': 'robots: false\nexclude: /drafts/*\n' })
        expect(loadConfig({ cwd, warn })).toEqual({ ...defaults(), exclude: ['/drafts/*'], robots: false })
    })

    it('honours app.folders.config', () => {
        const cwd = tempDir('nera-sitemap-')
        writeFiles(cwd, { 'settings/sitemap.yaml': 'output: map.xml\n' })
        expect(loadConfig({ cwd, app: { folders: { config: 'settings' } }, warn }).output).toBe('map.xml')
    })
})
