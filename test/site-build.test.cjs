const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { projectGroups } = require('../lib/console')

test('cards use their own settings and inherit catalog defaults', () => {
  const repository = Object.freeze({ name: 'new', url: 'http://github.com/example/new', stars: 0 })
  const demo = {
    name: 'prototype',
    group: 'research',
    demo: true,
    promoted: true,
    note: 'заметка',
    idea: 'своя идея',
  }
  const [group, research] = projectGroups({
    sections: { projects: 'Проекты', research: 'Research' },
    items: [repository, demo],
    defaultIdea: 'идея',
  })
  assert.equal(group.repoCount, 1)
  assert.equal(group.demoCount, 0)
  assert.deepEqual(group.projects[0], {
    ...repository,
    url: 'https://github.com/example/new',
    lang: 'en',
    idea: 'идея',
  })
  assert.equal(research.repoCount, 0)
  assert.equal(research.demoCount, 1)
  assert.deepEqual(research.projects[0], { ...demo, lang: 'ru', url: undefined })
})

test('a project can leave its idea blank even when the catalog has a default', () => {
  const [group] = projectGroups({
    sections: { projects: 'Проекты' },
    defaultIdea: 'общая идея',
    items: [{}, { idea: '' }, { idea: '  ' }, { idea: null }, { idea: '  свой текст  ' }],
  })
  assert.deepEqual(
    group.projects.map((project) => project.idea),
    ['общая идея', '', '', '', 'свой текст'],
  )
})

test('Eleventy builds a standalone console homepage at a path prefix', (t) => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 'pechorin-site-'))
  t.after(() => fs.rmSync(output, { recursive: true, force: true }))
  execFileSync(process.execPath, [require.resolve('@11ty/eleventy/cmd.js'), '--output', output], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PATH_PREFIX: '/preview/' },
  })
  const html = fs.readFileSync(path.join(output, 'index.html'), 'utf8')
  assert.match(html, /data-edition="console-frames"/)
  const catalog = require('../site/data/projects.json')
  const ideas = projectGroups(catalog).flatMap((group) => group.projects.filter((project) => project.idea))
  assert.equal((html.match(/<dl class="project-idea">/g) || []).length, ideas.length)
  assert.equal((html.match(/<dt>идея:<\/dt>/g) || []).length, ideas.length)
  const linkedCount = catalog.items.filter((project) => project.url).length
  assert.equal((html.match(/<a class="project-row" href="[^"]+"/g) || []).length, linkedCount)
  assert.equal((html.match(/<div class="project-row">/g) || []).length, catalog.items.length - linkedCount)
  for (const asset of [
    'console-frames.css',
    'themes.css',
    'console-life.js',
    'console-palette.js',
    'console-flight.js',
  ]) {
    assert.ok(html.includes(`"/preview/assets/console/${asset}"`), asset)
    assert.ok(fs.statSync(path.join(output, 'assets/console', asset)).size > 0, asset)
  }
})
