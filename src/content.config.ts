import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';
import { slugify, INDEX_TITLE } from './lib/vault.mjs';

const notes = defineCollection({
  loader: glob({
    pattern: ['*.md', 'Runbooks/*.md'],
    base: './content',
    generateId: ({ entry, data }) => {
      const title = String(data.title || entry.split('/').pop()!.replace(/\.md$/, ''));
      return title === INDEX_TITLE ? 'index' : slugify(title);
    },
  }),
  schema: z
    .object({
      title: z.string().optional(),
      parent: z.string().nullish(),
      order: z.number().optional(),
      status: z.string().optional(),
      aliases: z.array(z.coerce.string()).nullish(),
      tags: z.array(z.coerce.string()).nullish(),
    })
    .passthrough(),
});

export const collections = { notes };
