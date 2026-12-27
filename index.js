// @nera-static/plugin-sitemap — a sitemap.xml for every rendered page.
//
// `getAppData` guards the core version: core < 4.13.0 never calls `getAssets`,
// so the build would exit 0 without a sitemap. `getAssets` sees the final
// pagesData, writes the sitemap (and, unless the site or its theme ships one, a
// `robots.txt` pointing at it) to `.nera-cache/sitemap/` and hands both to core
// to copy into `public/`.
import fs from 'node:fs'
import path from 'node:path'
import { assertCoreVersion } from '@nera-static/plugin-utils/guard'
import { createLogger } from '@nera-static/plugin-utils/log'
import { joinUrl, resolveOrigin } from '@nera-static/plugin-utils/urls'
import { textOr } from '@nera-static/plugin-utils/values'
import { CACHE_DIR, loadConfig } from './src/config.js'
import { readGitDates } from './src/git.js'
import { robotsAssets } from './src/robots.js'
import { buildSitemap, protocolLimitWarning } from './src/sitemap.js'

const log = createLogger('plugin-sitemap')

export function getAppData({ app = {} } = {}) {
    assertCoreVersion({ plugin: 'plugin-sitemap', from: import.meta.url })
    return app
}

export function getAssets({ app = {}, pagesData = [] } = {}) {
    const cwd = process.cwd()
    const config = loadConfig({ cwd, app, warn: log.warn })
    const origin = resolveOrigin({ cwd, app })
    if (!origin) {
        log.warn(
            'no site origin, so no sitemap was written. Set `origin` in ' +
                'config/app.yaml (or `app_origin` in config/canonical-links.yaml).',
        )
        return []
    }

    // Git is asked only with the opt-in key, once for the whole pages folder.
    const gitDates = config.lastmod_from_git
        ? readGitDates({ pagesDir: path.resolve(cwd, textOr(app.folders?.pages, 'pages')), warn: log.warn })
        : undefined
    const xml = buildSitemap(pagesData, {
        origin,
        basePath: app.basePath,
        shortIndexUrls: app.short_index_urls,
        robots: app.robots,
        exclude: config.exclude,
        lang: app.lang,
        alternates: config.alternates,
        identifier: config.alternates_identifier,
        gitDates,
        onWarning: log.warn,
    })
    const limitWarning = protocolLimitWarning(xml)
    if (limitWarning) log.warn(limitWarning)
    const cacheDir = path.resolve(cwd, CACHE_DIR)
    const from = path.resolve(cacheDir, config.output)
    fs.mkdirSync(path.dirname(from), { recursive: true })
    fs.writeFileSync(from, xml)
    const entries = [{ from, to: config.output }]
    if (!config.robots) return entries

    const sitemapUrl = joinUrl(origin, app.basePath, `/${config.output}`)
    return [...entries, ...robotsAssets({ cwd, app, sitemapUrl, cacheDir, warn: log.warn })]
}
