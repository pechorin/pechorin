function projectGroups(repositories, display) {
  const groups = new Map(Object.entries(display.sections).map(([id, title]) =>
    [id, { id, title, projects: [], repoCount: 0, demoCount: 0 }]
  ))
  const demos = display.demos.map(project => ({ ...project, demo: true, lang: 'ru' }))

  for (const project of [...repositories, ...demos]) {
    const group = groups.get(display.groups[project.name]) || groups.get('projects')
    group.projects.push({
      ...project,
      note: project.note ?? display.notes[project.name],
      idea: project.idea ?? display.idea,
      promoted: project.name === display.promoted,
      url: project.url?.replace(/^http:\/\/github\.com\//, 'https://github.com/'),
    })
    if (project.demo) group.demoCount++
    else group.repoCount++
  }
  return [...groups.values()]
}

// Generate the CSS star fields at build time. Each surface keeps its own sky
// across rebuilds, including when a neighbouring project is added or reordered.
const starsPerLayer = { hero: [228, 96, 46, 26], card: [13, 6], footer: [58, 22] }
const shades = ['var(--star-faint)', 'var(--star-soft)', 'var(--star-soft)', 'currentColor']

function starLayers(surface, seed) {
  let state = 2166136261
  for (const char of String(seed)) state = Math.imul(state ^ char.charCodeAt(0), 16777619)
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
  const between = (min, max) => min + random() * (max - min)

  return starsPerLayer[surface].map((count, depth) => {
    const clusters = Array.from({ length: 3 }, () => [between(0, 100), between(12, 88)])
    const stars = Array.from({ length: count }, (_, index) => {
      let x = between(0, 100), y = between(-12, 112)
      if (depth < 2 && random() < 0.22) {
        const [cx, cy] = clusters[Math.floor(random() * clusters.length)]
        x = (cx + between(-6, 6) + 100) % 100
        y = cy + between(-10, 10)
      }
      const shade = depth === 3 && index % 3 === 0
        ? 'var(--flight-glint)' : shades[Math.floor(random() * shades.length)]
      const spread = between(-0.25, 0.48).toFixed(2)
      return `${x.toFixed(2)}cqw ${y.toFixed(2)}cqh 0 ${spread}px ${shade}`
    })
    return stars.join(',')
  })
}

module.exports = { projectGroups, starLayers }
