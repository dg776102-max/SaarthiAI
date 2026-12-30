'use strict';

const SITE_ORIGIN = 'https://saarthi-ai-aa0w.onrender.com';
const SITEMAP_PATH = '/sitemap.xml';

function robotsTxt() {
  return [
    'User-agent: *',
    'Allow: /',
    'Sitemap: ' + SITE_ORIGIN + SITEMAP_PATH,
    ''
  ].join('\n');
}

function sitemapXml() {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    '  <url><loc>' + SITE_ORIGIN + '/</loc></url>',
    '</urlset>',
    ''
  ].join('\n');
}

module.exports = { SITE_ORIGIN, SITEMAP_PATH, robotsTxt, sitemapXml };
