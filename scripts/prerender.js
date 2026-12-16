import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { getPageMetadata, publicPath, SEO_ROUTES, SITE_URL, softwareSchema } from '../src/seo/metadata.js';

const escapeHtml = (value) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const template = await readFile('dist/index.html', 'utf8');
const server = await createServer({ configFile: false, plugins: [react()], server: { middlewareMode: true }, appType: 'custom' });

try {
  const { Prerender } = await server.ssrLoadModule('/src/seo/Prerender.jsx');
  for (const route of SEO_ROUTES) {
    const languages = getPageMetadata(route, 'ar').bilingual ? ['ar', 'en'] : ['ar'];
    for (const language of languages) {
      const meta = getPageMetadata(route, language);
      const alternate = meta.bilingual ? ['ar', 'en'].map((locale) => `<link rel="alternate" hreflang="${locale}" href="${SITE_URL + publicPath(route, locale)}" data-namat-alternate="true">`).join('\n') : '';
      const schema = route === '/' || route === '/pricing' ? `<script type="application/ld+json" data-namat-schema="true">${JSON.stringify(softwareSchema('SA')).replace(/</g, '\\u003c')}</script>` : '';
      const markup = renderToStaticMarkup(React.createElement(Prerender, { path: route, language }));
      const html = template
        .replace('<html lang="ar" dir="rtl">', `<html lang="${language}" dir="${language === 'ar' ? 'rtl' : 'ltr'}">`)
        .replace(/<title>.*?<\/title>/, `<title>${escapeHtml(meta.title)}</title>`)
        .replace(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${escapeHtml(meta.description)}" />`)
        .replace(/<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${meta.canonical}" />\n${alternate}\n${schema}`)
        .replace(/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${escapeHtml(meta.title)}" />`)
        .replace(/<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${escapeHtml(meta.description)}" />`)
        .replace(/<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${meta.canonical}" />`)
        .replace('<!--app-->', () => markup);
      const path = publicPath(route, language);
      const output = path === '/' ? 'dist/index.html' : join('dist', path.slice(1), 'index.html');
      await mkdir(dirname(output), { recursive: true });
      await writeFile(output, html);
      if (path !== '/' && !path.endsWith('/')) {
        await writeFile(join('dist', `${path.slice(1)}.html`), html);
      }
    }
  }
} finally {
  await server.close();
}
