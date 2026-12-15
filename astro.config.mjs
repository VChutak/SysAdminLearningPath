// @ts-check
import { defineConfig } from 'astro/config';
import vercel from '@astrojs/vercel';
import sitemap from '@astrojs/sitemap';
import { unified } from '@astrojs/markdown-remark';
import remarkVault from './src/lib/remark-vault.mjs';

const site =
  process.env.SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:4321');

export default defineConfig({
  site,
  trailingSlash: 'ignore',
  adapter: vercel(),
  integrations: [sitemap({ filter: (page) => !/\/(api|search|explain|404)(\/|$)/.test(new URL(page).pathname) })],
  markdown: {
    processor: unified({ remarkPlugins: [remarkVault], smartypants: false }),
    shikiConfig: {
      themes: { light: 'material-theme-lighter', dark: 'material-theme-ocean' },
      defaultColor: false,
      wrap: false,
      langAlias: {
        conf: 'ini',
        cron: 'shell',
        sudoers: 'ini',
        sshdconfig: 'ssh-config',
        sshconfig: 'ssh-config',
        nanorc: 'shell',
        haproxy: 'ini',
        nft: 'shell',
        promql: 'text',
        logql: 'text',
        vrl: 'text',
        jinja2: 'jinja',
      },
    },
  },
});
