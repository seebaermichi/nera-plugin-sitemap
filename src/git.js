// The opt-in `lastmod_from_git`: the date of the last commit that touched a
// page's source file. One `git log` over the pages folder per build, never
// one per page. Git is only ever asked, never trusted to be there: without
// git, outside a repository or in a shallow clone the result is empty, with
// one warning, and the build goes on.
import { execFileSync } from 'node:child_process'
import path from 'node:path'

// Marks the start of a commit in the log; no file name can hold it under `-z`
// together with the date that follows.
const COMMIT = '\u0001'

// `log.showSignature` would put signature lines into the output.
const GIT_OPTIONS = ['-c', 'log.showSignature=false']

// A site with tens of thousands of pages and a long history stays below this.
const MAX_BUFFER = 512 * 1024 * 1024

const SHALLOW_WARNING =
    'lastmod_from_git: this is a shallow clone, where every page would get the date of the ' +
    'last commit, so no <lastmod> comes from git. Fetch the full history ' +
    '(actions/checkout with `fetch-depth: 0`).'

const NO_HISTORY_WARNING = (folder) =>
    `lastmod_from_git: git gave no history for ${folder} (git is missing, or the site is not ` +
    'in a repository), so no <lastmod> comes from git.'

/**
 * The key a source file is found under: its path below the pages folder with
 * `/` separators, in Unicode NFC, so a name git stores decomposed matches the
 * `href` core built from the file system.
 *
 * @param {string} file e.g. `'de/über uns.md'`
 * @returns {string}
 */
const fileKey = (file) => file.split(path.sep).join('/').normalize('NFC')

/**
 * The commit dates of `git log --format=%x01%cI --name-only -z` output: for
 * every file the date of the newest commit that lists it (the log is newest
 * first, so the first date seen wins).
 *
 * @param {string} log
 * @returns {Map<string, Date>} file key → committer date
 */
export function parseLog(log) {
    const dates = new Map()
    for (const commit of log.split(COMMIT).slice(1)) {
        const [stamp, ...files] = commit.split('\0')
        const date = new Date(stamp.trim())
        if (Number.isNaN(date.getTime())) continue
        for (const file of files) {
            const key = fileKey(file.replace(/^\n/, ''))
            if (key !== '' && !dates.has(key)) dates.set(key, date)
        }
    }
    return dates
}

/**
 * The date of the last commit that touched each file below `pagesDir`, read
 * with one `git log`. Empty, with one warning, when git is missing, the
 * folder is in no repository or the repository is a shallow clone (where the
 * one fetched commit would date every page). A file that was never committed
 * is simply not in the map. Never throws.
 *
 * @param {{ pagesDir: string, warn?: (message: string) => void,
 *   exec?: typeof execFileSync }} options `pagesDir` absolute; `exec` is
 *   `execFileSync`, replaceable in tests
 * @returns {Map<string, Date>} path below `pagesDir` (`de/about.md`) → date
 */
export function readGitDates({ pagesDir, warn = () => {}, exec = execFileSync }) {
    const git = (args) => exec('git', [...GIT_OPTIONS, ...args], {
        cwd: pagesDir,
        encoding: 'utf8',
        maxBuffer: MAX_BUFFER,
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
    })
    try {
        if (git(['rev-parse', '--is-shallow-repository']).trim() === 'true') {
            warn(SHALLOW_WARNING)
            return new Map()
        }
        return parseLog(git(['log', `--format=${COMMIT}%cI`, '--name-only', '-z', '--relative', '--', '.']))
    } catch {
        warn(NO_HISTORY_WARNING(path.basename(pagesDir)))
        return new Map()
    }
}

/**
 * The git date of a page: the entry of its source file, which follows from
 * `meta.href` (`/de/about.html` → `de/about.md`). A page without a source
 * file (a tag page a plugin generated) or with an uncommitted one has none.
 *
 * @param {object} meta the page's `meta`
 * @param {Map<string, Date>} [dates] from `readGitDates`
 * @returns {Date | undefined}
 */
export function gitDateOf(meta, dates) {
    if (!dates || typeof meta?.href !== 'string') return undefined
    return dates.get(fileKey(meta.href.replace(/^\/+/, '').replace(/\.html$/, '.md')))
}
