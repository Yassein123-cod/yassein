import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ARTICLES } from '../src/seo/articles.js';
import { getPageMetadata, publicPath, SEO_ROUTES, SITE_URL, softwareSchema } from '../src/seo/metadata.js';

test('public routes have canonical metadata and sitemap entries for available languages', async () => {
  const sitemap = await readFile(new URL('../public/sitemap.xml', import.meta.url), 'utf8');
  for (const route of SEO_ROUTES) {
    const metadata = getPageMetadata(route, 'ar');
    assert.ok(metadata.title && metadata.description);
    for (const language of metadata.bilingual ? ['ar', 'en'] : ['ar']) {
      const localized = getPageMetadata(route, language);
      assert.equal(localized.canonical, SITE_URL + publicPath(route, language));
      assert.ok(sitemap.includes(`<loc>${localized.canonical}</loc>`));
      assert.ok(localized.title && localized.description);
    }
  }
  for (const article of ARTICLES) assert.ok(SEO_ROUTES.includes(article.path));
});

test('software offers match the selected market and describe the time-limited trial', () => {
  for (const [market, currency, individual, business] of [['SA', 'SAR', 49, 149], ['EG', 'EGP', 499, 1499]]) {
    const schema = softwareSchema(market);
    assert.equal(schema['@type'], 'SoftwareApplication');
    assert.equal(schema.offers[0].price, 0);
    assert.match(schema.offers[0].description, /15 days/);
    assert.deepEqual(schema.offers.slice(1).map((offer) => [offer.priceCurrency, offer.price, offer.priceSpecification.unitCode]), [
      [currency, individual, 'MON'], [currency, business, 'MON']
    ]);
  }
});
