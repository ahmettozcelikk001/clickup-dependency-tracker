const { URL } = require('url');
const { handleApiRequest } = require('../lib/clickup-handler');

module.exports = async function handler(req, res) {
  const parsed = new URL(req.url, `https://${req.headers.host || 'localhost'}`);
  await handleApiRequest(req, res, parsed.pathname, parsed.searchParams);
};
