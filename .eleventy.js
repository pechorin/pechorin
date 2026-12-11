const fs = require('node:fs')

const pluginRss = require('@11ty/eleventy-plugin-rss')
const pluginNavigation = require('@11ty/eleventy-navigation')
const pluginIcons = require('eleventy-plugin-icons')

const config = require('./lib/config')
const markdownLibrary = require('./lib/markdown_config')
const filters = require('./lib/filters')
const { projectGroups, starLayers } = require('./lib/console')

module.exports = (eleventyConfig) => {
  eleventyConfig.addPlugin(pluginRss)
  eleventyConfig.addPlugin(pluginNavigation)
  eleventyConfig.setLibrary('md', markdownLibrary(eleventyConfig))

  eleventyConfig.addPlugin(pluginIcons, {
    sources: [{ name: 'custom', path: 'node_modules/simple-icons/icons' }],
  })

  eleventyConfig.setDataDeepMerge(true) // https://www.11ty.dev/docs/data-deep-merge/

  eleventyConfig.addLayoutAlias('post', 'post.njk')
  eleventyConfig.addLayoutAlias('application', 'application.njk')

  eleventyConfig.addCollection('posts', (collectionApi) => collectionApi.getFilteredByGlob('site/posts/*.md'))

  eleventyConfig.addWatchTarget('./assets/')

  eleventyConfig.addPassthroughCopy('site/assets/console')
  eleventyConfig.addPassthroughCopy('site/resume.pdf')
  eleventyConfig.addFilter('projectGroups', projectGroups)
  eleventyConfig.addFilter('starLayers', starLayers)

  eleventyConfig.addFilter('readableDate', filters.readableDate)
  eleventyConfig.addFilter('htmlDateString', filters.htmlDateString)
  eleventyConfig.addFilter('min', filters.min)
  eleventyConfig.addFilter('head', filters.head)
  eleventyConfig.addFilter('withoutBlacklistedTags', filters.withoutBlacklistedTags)

  // Create an array of all tags
  eleventyConfig.addCollection('tags', (collection) => {
    const tagSet = new Set()
    for (const item of collection.getAll()) {
      for (const tag of item.data.tags || []) tagSet.add(tag)
    }

    return filters.withoutBlacklistedTags([...tagSet])
  })

  // Override Browsersync defaults (used only with --serve)
  eleventyConfig.setBrowserSyncConfig({
    callbacks: {
      ready: (_err, browserSync) => {
        const content_404 = fs.readFileSync('build/404.html')

        browserSync.addMiddleware('*', (_req, res) => {
          // Provides the 404 content without redirect.
          res.writeHead(404, { 'Content-Type': 'text/html charset=UTF-8' })
          res.write(content_404)
          res.end()
        })
      },
    },
    ui: false,
    ghostMode: false,
  })

  eleventyConfig.addGlobalData('path_prefix', config.pathPrefix)

  return {
    templateFormats: ['md', 'njk', 'html'],

    markdownTemplateEngine: 'njk',
    htmlTemplateEngine: 'njk',
    dataTemplateEngine: false,

    pathPrefix: config.pathPrefix,

    // passthroughFileCopy: true,

    dir: {
      input: './site/',
      output: './build/',
      includes: 'includes',
      layouts: 'layouts',
      data: 'data',
    },
  }
}
