'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crawler = require('../crawler');

test('robots.txt advertises the active canonical sitemap URL', () => {
  const robots = crawler.robotsTxt();
  assert.equal(robots, 'User-agent: *\nAllow: /\nSitemap: https://saarthi-ai-aa0w.onrender.com/sitemap.xml\n');
  assert.ok(!robots.includes('saarthi-ai.onrender.com'));
});

test('sitemap is valid XML structure and contains only the canonical homepage', () => {
  const xml = crawler.sitemapXml();
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n/);
  assert.match(xml, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.match(xml, /<url><loc>https:\/\/saarthi-ai-aa0w\.onrender\.com\/<\/loc><\/url>/);
  assert.ok(!xml.includes('saarthi-ai.onrender.com'));
  assert.ok(!xml.includes('undefined'));
});
