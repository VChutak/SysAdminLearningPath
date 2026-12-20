import { PATHS } from './icons';
// Remark plugin that makes Obsidian notes render properly:
//  - [[wikilinks]] / [[target|alias]] / [[target#heading]] / ![[embeds]]
//  - > [!type]± Title  callouts (collapsible ones become <details>)
//  - stray <placeholder> "tags" in prose are shown as text
//  - every top-level block is stamped with its source line, so the
//    "add page here" button knows where to insert the new link.
import GithubSlugger from 'github-slugger';
import { resolveTitle, urlFor, INDEX_TITLE, TRACKS } from './vault.mjs';
import { lineHash } from './linehash.mjs';
import { parseYouTube, youtubeHast, embedUrl, watchUrl } from './youtube.mjs';
import { diagramNode } from './diagrams.mjs';

const WIKI = /(!?)\[\[([^\]\n]+?)\]\]/g;

const HTML_OK = new Set(
  'a abbr b br code del details div em hr i img kbd mark p pre s small span strong sub summary sup table tbody td th thead tr u ul ol li blockquote'.split(' '),
);

function wikiNode(embed, inner) {
  inner = inner.replace(/\\\|/g, '|');
  const [targetPart, ...aliasParts] = inner.split('|');
  const alias = aliasParts.join('|').trim();
  const [rawTarget, heading] = targetPart.split('#');
  const target = rawTarget.trim();
  const label = alias || (target ? target.replace(/\.canvas$/i, '') : '') + (heading ? (target ? ' › ' : '') + heading : '');

  let url;
  let cls = ['wikilink'];
  const props = {};
  if (!target && heading) {
    url = '#' + new GithubSlugger().slug(heading);
  } else {
    const title = resolveTitle(target);
    if (title === '__CANVAS__') {
      // each track's canvas is drawn at the bottom of the home page
      const tr = TRACKS.find((t) => t.canvas.toLowerCase() === String(target).trim().toLowerCase());
      url = `/#roadmap-${tr ? tr.id : 'linux'}`;
    } else if (title) {
      url = urlFor(title) + (heading ? '#' + new GithubSlugger().slug(heading.trim()) : '');
    } else {
      url = '#';
      cls.push('missing');
      props.dataMissing = target;
      props.title = `"${target}" doesn't exist yet`;
    }
  }
  if (embed) cls.push('embed');
  return {
    type: 'link',
    url,
    title: null,
    data: { hProperties: { className: cls, ...props } },
    children: [{ type: 'text', value: (embed ? '↳ ' : '') + label }],
  };
}

function transformText(node, index, parent) {
  const value = node.value;
  if (!value.includes('[[')) return;
  const out = [];
  let last = 0;
  for (const m of value.matchAll(WIKI)) {
    if (m.index > last) out.push({ type: 'text', value: value.slice(last, m.index) });
    out.push(wikiNode(m[1] === '!', m[2]));
    last = m.index + m[0].length;
  }
  if (!out.length) return;
  if (last < value.length) out.push({ type: 'text', value: value.slice(last) });
  parent.children.splice(index, 1, ...out);
  return index + out.length;
}

// ✓ and ✗ in prose become Material Symbols icons (code blocks keep the characters)
const SYM = { '✓': ['check', 'yes'], '✗': ['close', 'no'] };
function symbolIcons(node, index, parent) {
  if (!/[✓✗]/.test(node.value)) return;
  const out = [];
  for (const part of node.value.split(/([✓✗])/)) {
    if (!part) continue;
    const sym = SYM[part];
    if (!sym) { out.push({ type: 'text', value: part }); continue; }
    out.push({ type: 'symIcon', data: { hName: 'svg', hProperties: { className: ['ico', 'ico-' + sym[0]], viewBox: '0 -960 960 960', role: 'img', ariaLabel: sym[1] }, hChildren: [{ type: 'element', tagName: 'path', properties: { d: PATHS[sym[0]] }, children: [] }] } });
  }
  parent.children.splice(index, 1, ...out);
  return index + out.length;
}

function walk(node, fn, parent = null, inLink = false) {
  if (!node.children) return;
  for (let i = 0; i < node.children.length; ) {
    const child = node.children[i];
    if (child.type === 'text' && !inLink) {
      const next = fn(child, i, node);
      i = typeof next === 'number' ? next : i + 1;
      continue;
    }
    if (child.type === 'html') {
      const m = child.value.match(/^<\/?([a-zA-Z][\w-]*)/);
      if (m && !HTML_OK.has(m[1].toLowerCase()) && !child.value.startsWith('<!--')) {
        node.children[i] = { type: 'text', value: child.value };
        continue; // re-run as text (may contain links)
      }
    }
    if (child.type !== 'code' && child.type !== 'inlineCode') {
      walk(child, fn, node, inLink || child.type === 'link' || child.type === 'linkReference');
    }
    i++;
  }
}

function addProps(node, props) {
  node.data = node.data || {};
  node.data.hProperties = { ...(node.data.hProperties || {}), ...props };
}

function calloutify(tree) {
  const visit = (node) => {
    if (!node.children) return;
    for (const child of node.children) {
      if (child.type === 'blockquote') makeCallout(child);
      visit(child);
    }
  };
  visit(tree);
}

function makeCallout(bq) {
  const first = bq.children[0];
  if (!first || first.type !== 'paragraph') return;
  const t = first.children[0];
  if (!t || t.type !== 'text') return;
  const m = t.value.match(/^\[!([\w-]+)\]([+-]?)[ \t]*/);
  if (!m) return;
  const type = m[1].toLowerCase();
  const fold = m[2];
  t.value = t.value.slice(m[0].length);

  // Title = everything up to the first newline in the first paragraph.
  const titleKids = [];
  const restKids = [];
  let inTitle = true;
  for (const c of first.children) {
    if (!inTitle) {
      restKids.push(c);
      continue;
    }
    if (c.type === 'text' && c.value.includes('\n')) {
      const i = c.value.indexOf('\n');
      if (i > 0) titleKids.push({ type: 'text', value: c.value.slice(0, i) });
      const rest = c.value.slice(i + 1);
      if (rest) restKids.push({ type: 'text', value: rest });
      inTitle = false;
    } else if (c.type === 'break') {
      inTitle = false;
    } else {
      titleKids.push(c);
    }
  }
  if (!titleKids.length || titleKids.every((k) => k.type === 'text' && !k.value.trim())) {
    titleKids.length = 0;
    titleKids.push({ type: 'text', value: type.charAt(0).toUpperCase() + type.slice(1) });
  }
  const body = [];
  if (restKids.length) body.push({ type: 'paragraph', children: restKids });
  body.push(...bq.children.slice(1));

  // [!output]: an "read this output" exercise. The first code block stays visible,
  // everything after it folds away under "What it means". Becomes a flashcard too.
  if (type === 'output') {
    const ci = body.findIndex((n) => n.type === 'code');
    const shown = ci >= 0 ? body.slice(0, ci + 1) : [];
    const hidden = ci >= 0 ? body.slice(ci + 1) : body;
    bq.children = [
      {
        type: 'calloutTitle',
        data: { hName: 'div', hProperties: { className: ['callout-title'] } },
        children: [{ type: 'calloutTitleInner', data: { hName: 'span' }, children: titleKids }],
      },
      {
        type: 'calloutBody',
        data: { hName: 'div', hProperties: { className: ['callout-content'] } },
        children: [
          ...shown,
          {
            type: 'outputAnswer',
            data: { hName: 'details', hProperties: { className: ['output-answer'] } },
            children: [
              { type: 'outputSummary', data: { hName: 'summary' }, children: [{ type: 'text', value: 'What it means' }] },
              { type: 'outputBody', data: { hName: 'div', hProperties: { className: ['output-answer-body'] } }, children: hidden },
            ],
          },
        ],
      },
    ];
    bq.data = bq.data || {};
    bq.data.hName = 'div';
    addProps(bq, { className: ['callout'], dataCallout: type });
    return;
  }

  const collapsible = fold === '-' || fold === '+';
  bq.children = [
    {
      type: 'calloutTitle',
      data: { hName: collapsible ? 'summary' : 'div', hProperties: { className: ['callout-title'] } },
      children: [{ type: 'calloutTitleInner', data: { hName: 'span' }, children: titleKids }],
    },
    {
      type: 'calloutBody',
      data: { hName: 'div', hProperties: { className: ['callout-content'] } },
      children: body,
    },
  ];
  bq.data = bq.data || {};
  bq.data.hName = collapsible ? 'details' : 'div';
  addProps(bq, {
    className: ['callout'],
    dataCallout: type,
    ...(fold === '+' ? { open: true } : {}),
    // [!lab] Lab `id`: ... gets the anchor #lab-id (the Practice page links to it)
    ...(type === 'lab' && titleKids.find((k) => k.type === 'inlineCode') ? { id: `lab-${titleKids.find((k) => k.type === 'inlineCode').value}` } : {}),
  });
}

// ---------- YouTube ----------
// Embeds: ![caption](youtube-url)  (Obsidian syntax)  or a bare YouTube URL on its own line.
function ytOf(node) {
  if (node.type === 'image') {
    const yt = parseYouTube(node.url);
    return yt ? { yt, caption: (node.alt || '').trim() } : null;
  }
  if (node.type === 'link' && node.children.length === 1 && node.children[0].type === 'text') {
    const text = node.children[0].value.trim();
    if (!/^(https?:\/\/|www\.)/i.test(text)) return null; // [label](url) stays a normal link
    const yt = parseYouTube(node.url);
    return yt ? { yt, caption: '' } : null;
  }
  if (node.type === 'text') {
    const yt = parseYouTube(node.value);
    return yt ? { yt, caption: '' } : null;
  }
  return null;
}

function figure(yt, caption) {
  return {
    type: 'element',
    tagName: 'figure',
    properties: { className: ['yt'], dataYtEmbed: embedUrl(yt) },
    children: youtubeHast(yt, caption),
  };
}

function youtubeify(node) {
  if (!node.children) return;
  for (const child of node.children) {
    if (child.type === 'code' || child.type === 'inlineCode') continue;
    if (child.type === 'paragraph') {
      const items = child.children.filter((c) => !(c.type === 'break' || (c.type === 'text' && !c.value.trim())));
      const vids = items.map(ytOf);
      if (vids.length && vids.every(Boolean)) {
        child.data = child.data || {};
        const props = child.data.hProperties || {};
        if (vids.length === 1) {
          const f = figure(vids[0].yt, vids[0].caption);
          child.data.hName = 'figure';
          child.data.hProperties = { ...props, ...f.properties };
          child.data.hChildren = f.children;
        } else {
          child.data.hName = 'div';
          child.data.hProperties = { ...props, className: ['yt-group'] };
          child.data.hChildren = vids.map((v) => figure(v.yt, v.caption));
        }
        continue;
      }
      // a video image mixed into text: show it as a link
      child.children = child.children.map((c) => {
        const v = c.type === 'image' && ytOf(c);
        return v ? { type: 'link', url: watchUrl(v.yt), children: [{ type: 'text', value: `Video: ${v.caption || 'YouTube'}` }] } : c;
      });
    }
    youtubeify(child);
  }
}

// ```flow / ```layers / ```explore blocks, anywhere (callouts included)
function diagramify(node) {
  if (!node.children) return;
  node.children = node.children.map((c) => {
    if (c.type === 'code') {
      const d = diagramNode(c);
      if (d) {
        if (c.data?.hProperties) d.data.hProperties = { ...c.data.hProperties, ...d.data.hProperties };
        return d;
      }
      return c;
    }
    diagramify(c);
    return c;
  });
}

export default function remarkVault() {
  return (tree, file) => {
    const src = String(file.value ?? '');
    const lines = src.split(/\r?\n/);

    // 1. stamp top-level blocks with their source position (before we reshape them)
    for (const node of tree.children) {
      if (!node.position) continue;
      if (!['paragraph', 'list', 'table', 'blockquote', 'code', 'heading', 'thematicBreak', 'html'].includes(node.type)) continue;
      if (node.type === 'heading' && node.depth === 1) continue;
      const end = node.position.end.line;
      addProps(node, { dataSrcEnd: end, dataSrcHash: lineHash(lines[end - 1] ?? '') });
    }
    // An 'html' top-level node can't carry properties; drop the stamp silently.

    // 2. callouts, 3. wikilinks + placeholder tags
    diagramify(tree);
    calloutify(tree);
    youtubeify(tree);
    walk(tree, transformText);
    walk(tree, symbolIcons);
  };
}

export { INDEX_TITLE };
