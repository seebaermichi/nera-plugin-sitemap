import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { tempDir, writeFiles } from '@nera-static/test-utils'
import { gitDateOf, parseLog, readGitDates } from '../src/git.js'
import { pickLastmod } from '../src/sitemap.js'

// Git for the throwaway repositories, independent of the machine's own
// config: an identity, no signing, `main` as the first branch.
const git = (cwd, args, date) => execFileSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args],
    {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: date ? { ...process.env, GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: date } : process.env,
    },
)

/** A repository in a temp dir; `commit(files, date)` writes and commits them. */
function makeRepo() {
    const root = tempDir('nera-sitemap-git-')
    git(root, ['init', '-q', '-b', 'main'])
    const commit = (files, date) => {
        writeFiles(root, files)
        git(root, ['add', '-A'])
        git(root, ['commit', '-q', '-m', 'change'], date)
    }
    return { root, commit }
}

const iso = (dates) => Object.fromEntries([...dates].map(([file, date]) => [file, date.toISOString()]))

describe('parseLog', () => {
    it('keeps the newest date per file and reads offsets', () => {
        const log = '\u00012026-03-04T00:00:00Z\0\nindex.md\0' +
            '\u00012026-01-02T10:00:00+01:00\0\nde/über uns.md\0index.md\0'
        expect(iso(parseLog(log))).toEqual({
            'index.md': '2026-03-04T00:00:00.000Z',
            'de/über uns.md': '2026-01-02T09:00:00.000Z',
        })
    })

    it('reads a commit without files, an unreadable date and an empty log as nothing', () => {
        expect(parseLog('')).toEqual(new Map())
        expect(parseLog('\u00012026-03-04T00:00:00Z\0')).toEqual(new Map())
        expect(parseLog('\u0001yesterday\0\nindex.md\0')).toEqual(new Map())
    })

    it('finds a file name git stores decomposed under its composed form', () => {
        expect([...parseLog('\u00012026-03-04T00:00:00Z\0\nu\u0308ber.md\0').keys()]).toEqual(['\u00FCber.md'])
    })
})

describe('readGitDates', () => {
    it('gives every committed page the date of the last commit that touched it', () => {
        const { root, commit } = makeRepo()
        commit({
            'pages/index.md': 'a',
            'pages/de/über uns.md': 'b',
            'pages/blog/first post.md': 'c',
            'README.md': 'not a page',
        }, '2026-01-02T10:00:00+01:00')
        commit({ 'pages/index.md': 'a2' }, '2026-03-04T12:00:00Z')
        writeFiles(root, { 'pages/draft.md': 'never committed', 'pages/blog/first post.md': 'edited, not committed' })
        const warnings = []

        const dates = readGitDates({ pagesDir: path.join(root, 'pages'), warn: (message) => warnings.push(message) })

        expect(iso(dates)).toEqual({
            'index.md': '2026-03-04T12:00:00.000Z',
            'de/über uns.md': '2026-01-02T09:00:00.000Z',
            'blog/first post.md': '2026-01-02T09:00:00.000Z',
        })
        expect(warnings).toEqual([])
    })

    it('works for a site in a subfolder of its repository with its own pages folder', () => {
        const { root, commit } = makeRepo()
        commit({ 'sites/demo/content/index.md': 'a', 'sites/other/content/index.md': 'b' }, '2026-01-02T00:00:00Z')
        commit({ 'sites/other/content/index.md': 'b2' }, '2026-05-06T00:00:00Z')

        const dates = readGitDates({ pagesDir: path.join(root, 'sites/demo/content') })

        expect(iso(dates)).toEqual({ 'index.md': '2026-01-02T00:00:00.000Z' })
    })

    it('uses no date from a shallow clone and says so once', () => {
        const { root, commit } = makeRepo()
        commit({ 'pages/index.md': 'a' }, '2026-01-02T00:00:00Z')
        commit({ 'pages/about.md': 'b' }, '2026-03-04T00:00:00Z')
        const clone = tempDir('nera-sitemap-shallow-')
        git(clone, ['clone', '-q', '--depth', '1', pathToFileURL(root).href, '.'])
        const warnings = []

        const dates = readGitDates({ pagesDir: path.join(clone, 'pages'), warn: (message) => warnings.push(message) })

        expect(dates).toEqual(new Map())
        expect(warnings).toHaveLength(1)
        expect(warnings[0]).toMatch(/^lastmod_from_git: this is a shallow clone/)
        expect(warnings[0]).toContain('fetch-depth: 0')
    })

    it('uses no date outside a repository and says so once', () => {
        const root = writeFiles(tempDir('nera-sitemap-norepo-'), { 'pages/index.md': 'a' })
        const warnings = []

        const dates = readGitDates({
            pagesDir: path.join(root, 'pages'),
            warn: (message) => warnings.push(message),
            // Git must not find a repository above the temp dir either.
            exec: (file, args, options) => execFileSync(file, args, {
                ...options,
                env: { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(root) },
            }),
        })

        expect(dates).toEqual(new Map())
        expect(warnings).toEqual([
            'lastmod_from_git: git gave no history for pages (git is missing, or the site is not in a repository), ' +
                'so no <lastmod> comes from git.',
        ])
    })

    it('uses no date when git is not installed or the pages folder is missing, and never throws', () => {
        const missing = () => {
            throw Object.assign(new Error('spawnSync git ENOENT'), { code: 'ENOENT' })
        }
        const warnings = []

        expect(readGitDates({ pagesDir: '/nowhere/pages', warn: (message) => warnings.push(message), exec: missing }))
            .toEqual(new Map())
        expect(readGitDates({ pagesDir: path.join(tempDir(), 'no-such-folder') })).toEqual(new Map())
        expect(warnings).toHaveLength(1)
    })

    it('calls git with an argument list, `--` before the path, and once for the log', () => {
        const calls = []
        const exec = (file, args, options) => {
            calls.push({ file, args, cwd: options.cwd })
            return args.includes('rev-parse') ? 'false\n' : ''
        }

        readGitDates({ pagesDir: '/site/pages', exec })

        expect(calls.map(({ file, cwd }) => [file, cwd])).toEqual([['git', '/site/pages'], ['git', '/site/pages']])
        expect(calls[0].args.slice(-2)).toEqual(['rev-parse', '--is-shallow-repository'])
        expect(calls[1].args.slice(-2)).toEqual(['--', '.'])
        expect(calls[1].args).toContain('log')
    })
})

describe('gitDateOf', () => {
    const date = new Date('2026-03-04T12:00:00Z')
    const dates = new Map([['index.md', date], ['de/über uns.md', date], ['notes.html.md', date]])

    it('finds a page by the source file its href comes from', () => {
        expect(gitDateOf({ href: '/index.html' }, dates)).toBe(date)
        expect(gitDateOf({ href: '/de/über uns.html' }, dates)).toBe(date)
        expect(gitDateOf({ href: '/de/u\u0308ber uns.html' }, dates)).toBe(date)
        expect(gitDateOf({ href: '/notes.html.html' }, dates)).toBe(date)
    })

    it('has no date for a generated page, an uncommitted page or without git dates', () => {
        expect(gitDateOf({ href: '/tags/nera.html' }, dates)).toBeUndefined()
        expect(gitDateOf({ href: '/index.html' }, new Map())).toBeUndefined()
        expect(gitDateOf({ href: '/index.html' })).toBeUndefined()
        expect(gitDateOf({}, dates)).toBeUndefined()
    })
})

describe('pickLastmod with git dates', () => {
    const gitDates = new Map([['post.md', new Date('2026-12-24T08:15:00Z')]])
    const post = (extra) => ({ href: '/post.html', ...extra })

    it('takes an authored change date first', () => {
        expect(pickLastmod(post({ updated: '2026-12-25', date: '2021-01-19' }), { gitDates })).toBe('2026-12-25')
        expect(pickLastmod(post({ dateModified: '2026-11-01' }), { gitDates })).toBe('2026-11-01')
    })

    it('takes the last commit ahead of the publication date', () => {
        expect(pickLastmod(post({ date: '2021-01-19' }), { gitDates })).toBe('2026-12-24T08:15:00Z')
        expect(pickLastmod(post({}), { gitDates })).toBe('2026-12-24T08:15:00Z')
    })

    it('falls back to the publication date, then to none, for a page git does not know', () => {
        expect(pickLastmod({ href: '/tags/nera.html', date: '2021-01-19' }, { gitDates })).toBe('2021-01-19')
        expect(pickLastmod({ href: '/tags/nera.html' }, { gitDates })).toBeNull()
    })

    it('ignores git without the dates, as before', () => {
        expect(pickLastmod(post({ date: '2021-01-19' }))).toBe('2021-01-19')
        expect(pickLastmod(post({}))).toBeNull()
    })
})
