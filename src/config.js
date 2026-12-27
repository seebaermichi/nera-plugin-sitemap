// The plugin's config: config/sitemap.yaml in the site, every key optional, and
// where the plugin keeps the files it hands to core. The readers of
// @nera-static/plugin-utils/config merge the file over defaults() key by key and
// warn about an unknown key or a bad value, which then keeps its default rather
// than failing the build.
import path from 'node:path'
import { createConfigReader, loadPluginConfig } from '@nera-static/plugin-utils/config'
import { isText } from '@nera-static/plugin-utils/values'
import { ROBOTS_FILE } from './robots.js'

/** The config file's name in the site's config folder, without `.yaml`. */
export const CONFIG_NAME = 'sitemap'

/** The config file as the site owner knows it, the prefix of every config warning. */
export const CONFIG_FILE = `config/${CONFIG_NAME}.yaml`

/**
 * The plugin's cache folder, relative to the site root: the sitemap and the
 * generated `robots.txt` are written here, and core copies them into `public/`
 * through `getAssets` (a plugin runs before core empties `public/`).
 */
export const CACHE_DIR = path.join('.nera-cache', 'sitemap')

const DEFAULTS = Object.freeze({
    output: 'sitemap.xml',
    exclude: [],
    robots: true,
    alternates: 'auto',
    alternates_identifier: 'slug',
    lastmod_from_git: false,
})

/**
 * `output` as a normalized POSIX path inside `public/`, or null when it is
 * not a non-empty relative file path that stays there (absolute, a drive
 * letter, `..` climbing out, or a directory such as `.` or `foo/`).
 */
export function safeOutput(value) {
    if (typeof value !== 'string') return null
    const slashed = value.trim().replace(/\\/g, '/')
    if (slashed === '' || slashed.endsWith('/')) return null
    if (slashed.startsWith('/') || /^[A-Za-z]:/.test(slashed)) return null
    const normalized = path.posix.normalize(slashed)
    if (normalized === '.' || normalized === '..' || normalized.startsWith('../')) return null
    return normalized
}

// A single string is a one-item list; entries that are not non-empty strings
// are dropped with one warning.
function readExclude(value, current, reader) {
    const list = typeof value === 'string' ? [value] : value
    if (!Array.isArray(list)) return reader.bad('exclude', value, current)
    const patterns = list.filter((pattern) => typeof pattern === 'string' && pattern !== '')
    if (patterns.length !== list.length) {
        reader.warn('ignoring exclude entries that are not non-empty strings')
    }
    return patterns
}

// `robots.txt` is the pointer's own path; a sitemap there would collide with
// it in the cache and in `public/`.
function readOutput(value, current, reader) {
    const output = safeOutput(value)
    return output && output !== ROBOTS_FILE ? output : reader.bad('output', value, current)
}

// `auto` (or `true`) writes hreflang alternates for translated pages, `false`
// turns them off; anything else warns.
function readAlternates(value, current, reader) {
    if (value === false) return false
    if (value === 'auto' || value === true) return 'auto'
    return reader.bad('alternates', value, current)
}

const readIdentifier = (value, current, reader) =>
    isText(value) ? value.trim() : reader.bad('alternates_identifier', value, current)

const READERS = {
    output: readOutput,
    exclude: readExclude,
    // Anything but `false` keeps the robots.txt pointer on.
    robots: (value) => value !== false,
    alternates: readAlternates,
    alternates_identifier: readIdentifier,
    // Opt-in: only `true` or `false`; anything else warns and git stays out.
    lastmod_from_git: (value, current, reader) =>
        (typeof value === 'boolean' ? value : reader.bad('lastmod_from_git', value, current)),
}

/** The full default config, a fresh copy on every call. */
export function defaults() {
    return structuredClone(DEFAULTS)
}

/**
 * The config from a parsed config/sitemap.yaml: defaults() with every valid key
 * of `raw` over it. Pure apart from warnings; `normalizeConfig({})` is the full
 * default config.
 * @param {unknown} raw the parsed file (`{}` when it is missing)
 * @param {{ warn?: (message: string) => void }} [options] where warnings go
 * @returns {{ output: string, exclude: string[], robots: boolean,
 *   alternates: 'auto' | false, alternates_identifier: string, lastmod_from_git: boolean }}
 */
export function normalizeConfig(raw, { warn } = {}) {
    return createConfigReader({ file: CONFIG_FILE, defaults: DEFAULTS, readers: READERS, warn }).normalize(raw)
}

/**
 * The site's config: config/sitemap.yaml below `cwd`, in `app.folders.config`
 * when the site moved its config folder. Called inside the hook, not at module
 * scope, so each build (and each test) sees the current file.
 * @param {{ cwd?: string, app?: object, warn?: (message: string) => void }} [options]
 * @returns {ReturnType<typeof normalizeConfig>}
 */
export function loadConfig({ cwd = process.cwd(), app, warn } = {}) {
    return normalizeConfig(loadPluginConfig(CONFIG_NAME, { cwd, app }), { warn })
}
