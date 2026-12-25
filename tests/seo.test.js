import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { ARTICLES } from '../src/seo/articles.js';
import { annualPrice, getPageMetadata, publicAuthMode, publicPath, SEO_ROUTES, SITE_URL, softwareSchema } from '../src/seo/metadata.js';
import { FAQ_TRANSLATIONS, pricingFaqAnswer } from '../src/i18n/translations.js';

test('login URLs choose login without depending on navigation state', () => {
  assert.equal(publicAuthMode('/login'), 'login');
  assert.equal(publicAuthMode('/en/login', '?auth=signup'), 'login');
  assert.equal(publicAuthMode('/', '?auth=signup'), 'signup');
  assert.equal(publicAuthMode('/'), null);
});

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
  for (const [market, currency, prices] of [['SA', 'SAR', [49, 99, 149]], ['EG', 'EGP', [499, 999, 1499]]]) {
    const schema = softwareSchema(market);
    assert.equal(schema['@type'], 'SoftwareApplication');
    assert.equal(schema.offers[0].price, 0);
    assert.match(schema.offers[0].description, /15 days/);
    assert.deepEqual(schema.offers.slice(1).filter((offer) => offer.priceSpecification.unitCode === 'MON').map((offer) => [offer.priceCurrency, offer.price, offer.priceSpecification.unitCode]),
      prices.map((price) => [currency, price, 'MON']));
    assert.deepEqual(schema.offers.slice(1).filter((offer) => offer.priceSpecification.unitCode === 'ANN').map((offer) => [offer.priceCurrency, offer.price, offer.priceSpecification.unitCode]),
      prices.map((price) => [currency, annualPrice(price), 'ANN']));
    for (const language of ['ar', 'en']) {
      const answer = pricingFaqAnswer(language, market);
      for (const price of prices) {
        assert.ok(answer.includes(price.toLocaleString('en-US')));
        assert.ok(answer.includes(annualPrice(price).toLocaleString('en-US')));
      }
      assert.match(answer, /10%/);
      assert.match(answer, /15/);
      if (market === 'SA') {
        for (const text of language === 'ar'
          ? ['1 فرع فقط', 'حتى 5 فروع', 'حتى 15 فرعاً (قابلة للزيادة)']
          : ['1 branch only', 'Up to 5 branches', 'Up to 15 branches (expandable)']) {
          assert.ok(answer.includes(text), text);
        }
      }
    }
    if (market === 'SA') {
      const monthlyOffers = schema.offers.slice(1).filter((offer) => offer.priceSpecification.unitCode === 'MON');
      assert.match(monthlyOffers[0].description, /1 branch only.*Phase 1 \(QR\)/);
      assert.match(monthlyOffers[1].description, /Up to 5 branches.*Phase 1 & 2 \(integration planned\)/);
      assert.match(monthlyOffers[2].description, /Up to 15 branches \(expandable\).*Phase 1 & 2 \(integration planned\)/);
    }
  }
});

test('pricing cards and comparison reflect each market in both languages', async () => {
  const server = await createServer({ configFile: false, plugins: [react()], server: { middlewareMode: true }, appType: 'custom' });
  try {
    const { PricingSection } = await server.ssrLoadModule('/src/components/LandingPage.jsx');
    const { LanguageProvider } = await server.ssrLoadModule('/src/i18n/LanguageContext.jsx');
    const { MarketProvider } = await server.ssrLoadModule('/src/i18n/MarketContext.jsx');
    const render = (language, market) => renderToStaticMarkup(
      React.createElement(LanguageProvider, { initialLanguage: language },
        React.createElement(MarketProvider, { initialMarket: market }, React.createElement(PricingSection)))
    );

    for (const language of ['ar', 'en']) {
      const sa = render(language, 'SA');
      assert.equal((sa.match(/class="landing-plan-card/g) || []).length, 4);
      assert.equal((sa.match(/class="landing-plan-trial-note"/g) || []).length, 3);
      for (const price of [49, 99, 149]) assert.match(sa, new RegExp(`${price} (?:ريال|SAR)`));
      const saCards = [...sa.matchAll(/<article class="landing-plan-card.*?<\/article>/g)].map((match) => match[0]);
      assert.doesNotMatch(saCards[0], /landing-plan-annual/);
      for (const [index, name, discounted, original] of [[1, language === 'ar' ? 'الفردية' : 'Individual', '529', '588'], [2, language === 'ar' ? 'الاحترافية' : 'Professional', '1,069', '1,188'], [3, language === 'ar' ? 'الأعمال' : 'Business', '1,609', '1,788']]) {
        assert.ok(saCards[index].includes(name));
        assert.ok(saCards[index].includes(discounted));
        assert.match(saCards[index], new RegExp(`<del[^>]*><bdi>${original}`));
        assert.ok(saCards[index].includes(language === 'ar' ? 'وفّر 10% مع الدفع السنوي' : 'Save 10% with annual billing'));
      }
      for (const text of language === 'ar'
        ? ['1 فرع فقط', 'حتى 5 فروع', 'حتى 15 فرعاً (قابلة للزيادة)', 'الأكثر مبيعاً', 'الربط مخطط له', 'مخطط لها', 'الربط المباشر معهما والمدفوعات عبر الإنترنت غير متاحين حالياً', 'اشترك الآن']
        : ['1 branch only', 'Up to 5 branches', 'Up to 15 branches (expandable)', 'Most Popular', 'integration planned', 'Planned', 'direct integrations and online payments are not currently available', 'Subscribe now']) {
        assert.ok(sa.includes(text), text);
      }
      assert.doesNotMatch(sa, /POS terminals?|نقطة بيع فقط|حد مخطط؛ غير مطبّق حالياً|Planned limit; not enforced yet/);
      assert.ok(saCards[1].includes(language === 'ar' ? 'المرحلة الأولى (QR)' : 'Phase 1 (QR)'));
      assert.doesNotMatch(saCards[1], /Phase 1 &amp; 2|المرحلة الأولى والثانية/);
      for (const card of saCards.slice(2)) {
        assert.ok(card.includes(language === 'ar' ? 'المرحلة الأولى والثانية (الربط مخطط له)' : 'Phase 1 &amp; 2 (integration planned)'));
      }
      const rows = [...sa.matchAll(/<tr><th scope="row">.*?<\/tr>/g)].map((match) => match[0]);
      assert.equal(rows.length, 7);
      assert.deepEqual(rows.slice(2).map((row) => [(row.match(/>✓</g) || []).length, (row.match(/>×</g) || []).length]),
        [[3, 0], [3, 0], [2, 1], [2, 1], [2, 1]]);

      const eg = render(language, 'EG');
      assert.equal((eg.match(/class="landing-plan-card/g) || []).length, 4);
      assert.match(eg, /499/);
      assert.match(eg, /999/);
      assert.match(eg, /1499/);
      const egCards = [...eg.matchAll(/<article class="landing-plan-card.*?<\/article>/g)].map((match) => match[0]);
      for (const [index, discounted, original] of [[1, '5,389', '5,988'], [2, '10,789', '11,988'], [3, '16,189', '17,988']]) {
        assert.ok(egCards[index].includes(discounted));
        assert.match(egCards[index], new RegExp(`<del[^>]*><bdi>${original}`));
      }
      assert.ok(egCards[2].includes(language === 'ar' ? 'الاحترافية' : 'Professional'));
      assert.doesNotMatch(eg, /landing-comparison-scroll/);
    }
  } finally {
    await server.close();
  }
});

test('landing page omits the interactive tour while retaining its other sections', async () => {
  const server = await createServer({ configFile: false, plugins: [react()], server: { middlewareMode: true }, appType: 'custom' });
  try {
    const { default: LandingPage } = await server.ssrLoadModule('/src/components/LandingPage.jsx');
    const { LanguageProvider } = await server.ssrLoadModule('/src/i18n/LanguageContext.jsx');
    const { MarketProvider } = await server.ssrLoadModule('/src/i18n/MarketContext.jsx');
    for (const language of ['ar', 'en']) {
      for (const market of ['SA', 'EG']) {
        const html = renderToStaticMarkup(
          React.createElement(LanguageProvider, { initialLanguage: language },
            React.createElement(MarketProvider, { initialMarket: market }, React.createElement(LandingPage)))
        );
        assert.doesNotMatch(html, /product-tour|interactive-guide/);
        for (const section of ['home', 'features', 'industries', 'pricing', 'faq', 'contact']) {
          assert.ok(html.includes(`id="${section}"`), section);
        }
        assert.match(html, /public-whatsapp-float/);
        assert.ok(html.includes(language === 'ar' ? 'استكشف النسخة التجريبية' : 'Live Demo'));
        if (market === 'SA') assert.match(html, /ZATCA/);
      }
    }
  } finally {
    await server.close();
  }
});

test('support FAQ promises official business hours, not a response deadline', () => {
  assert.match(FAQ_TRANSLATIONS.ar.questions[2].answer, /دعم فني خلال ساعات العمل الرسمية/);
  assert.match(FAQ_TRANSLATIONS.en.questions[2].answer, /Support during official business hours/);
});
