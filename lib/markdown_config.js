// Customize Markdown settings:

const markdownIt = require('markdown-it')
const markdownItAnchor = require('markdown-it-anchor')
const markdownItAttrs = require('markdown-it-attrs')
const markdownItFootnotes = require('markdown-it-footnote')
const markdownItPlantuml = require('markdown-it-plantuml')

module.exports = (eleventyConfig) =>
  markdownIt({
    html: true,
    breaks: false,
    linkify: true,
  })
    .use(markdownItAnchor, {
      permalink: markdownItAnchor.permalink.ariaHidden({
        placement: 'after',
        class: 'direct-link',
        symbol: '#',
        level: [1, 2, 3, 4, 5],
      }),
      slugify: eleventyConfig.getFilter('slug'),
    })
    .use(markdownItAttrs, {})
    .use(markdownItFootnotes, {})
    .use(markdownItPlantuml, {
      openMarker: '```plantuml',
      closeMarker: '```',
      render: (tokens, idx) => {
        const imageUrl = tokens[idx].attrGet('src')
        return `<div class="uml-wrapper"><img class="uml" src="${imageUrl}"></img></div>`
      },
    })
