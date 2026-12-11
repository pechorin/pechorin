const fileEnv = {}
require('dotenv').config({ processEnv: fileEnv })

module.exports = {
  pathPrefix: process.env.PATH_PREFIX ?? fileEnv.PATH_PREFIX,
}
