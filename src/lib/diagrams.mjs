// Build-time diagrams for notes, drawn as inline SVG (no JavaScript, themed by CSS).
//
//   ```flow                     a sequence of steps
//   dir: right                  (default: down)
//   title: What a pipe connects
//   ls -l | writes to stdout    "label | small text"
//   -> pipe                     an arrow, optionally labelled
//   grep conf | reads stdin
//   ```
//
//   ```layers                   a stack, top layer first
//   title: LVM
//   Filesystem | ext4 or XFS
//   PV /dev/sdb1 | 5 GB ;; PV /dev/sdc1 | 5 GB     ";;" splits a layer into cells
//   ```
//
//   ```explore chmod            an interactive widget, filled in by explorers.ts;
//   (optional sample data)      the body is passed to it as its starting data
//   ```

const CH = 7.8; // average character width at 14px, bold
const SMALL = 7.4; // at 12px, monospace
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const h = (tag, props = {}, children = []) => ({ type: 'element', tagName: tag, properties: props, children });
const text = (v) => ({ type: 'text', value: v });

function parse(body) {
  const opts = {};
  const items = [];
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^(dir|title):\s*(.+)$/);
    if (m) opts[m[1]] = m[2].trim();
    else if (line.startsWith('->')) items.push({ arrow: line.slice(2).trim() });
    else items.push({ cells: line.split(';;').map((c) => { const [a, ...b] = c.split('|'); return { label: a.trim(), sub: b.join('|').trim() }; }) });
  }
  return { opts, items };
}

const boxW = (c) => Math.max(c.label.length * CH, c.sub.length * SMALL) + 28;

function box(x, y, w, hgt, c, cls = 'dg-box') {
  const kids = [h('rect', { x, y, width: w, height: hgt, rx: 10, className: [cls] })];
  const cx = x + w / 2;
  if (c.sub) {
    kids.push(h('text', { x: cx, y: y + hgt / 2 - 4, className: ['dg-label'] }, [text(c.label)]));
    kids.push(h('text', { x: cx, y: y + hgt / 2 + 13, className: ['dg-sub'] }, [text(c.sub)]));
  } else kids.push(h('text', { x: cx, y: y + hgt / 2 + 5, className: ['dg-label'] }, [text(c.label)]));
  return h('g', {}, kids);
}

function arrow(x1, y1, x2, y2, label, vertical) {
  const kids = [h('line', { x1, y1, x2, y2, className: ['dg-line'], markerEnd: 'url(#dg-head)' })];
  if (label) {
    kids.push(vertical
      ? h('text', { x: x1 + 10, y: (y1 + y2) / 2 + 4, className: ['dg-edge'], textAnchor: 'start' }, [text(label)])
      : h('text', { x: (x1 + x2) / 2, y: y1 - 8, className: ['dg-edge'] }, [text(label)]));
  }
  return h('g', {}, kids);
}

const defs = () => h('defs', {}, [h('marker', { id: 'dg-head', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, [h('path', { d: 'M0,0 L10,5 L0,10 z', className: ['dg-headfill'] })])]);

function svg(w, hgt, title, kids) {
  return h('svg', { viewBox: `0 0 ${Math.ceil(w)} ${Math.ceil(hgt)}`, width: Math.ceil(w), role: 'img', ariaLabel: title || 'Diagram', className: ['dg'] }, [defs(), ...kids]);
}

function flow({ opts, items }) {
  const right = opts.dir === 'right';
  const steps = [];
  let pending = null;
  for (const it of items) {
    if (it.arrow !== undefined) pending = it.arrow;
    else { steps.push({ c: it.cells[0], before: pending }); pending = null; }
  }
  const BH = 54;
  const kids = [];
  if (right) {
    const gaps = steps.map((s, i) => (i ? Math.max(56, (s.before || '').length * SMALL + 24) : 0));
    let x = 4;
    steps.forEach((s, i) => {
      const w = boxW(s.c);
      if (i) kids.push(arrow(x, 8 + 22 + BH / 2, x + gaps[i] - 4, 8 + 22 + BH / 2, s.before, false));
      x += gaps[i];
      kids.push(box(x, 30, w, BH, s.c));
      x += w;
    });
    return svg(x + 4, BH + 40, opts.title, kids);
  }
  const W = Math.max(...steps.map((s) => boxW(s.c)), 160);
  const longest = Math.max(0, ...steps.map((s) => (s.before || '').length));
  const total = W + 8 + (longest ? longest * SMALL + 20 : 0);
  let y = 4;
  const x = 4;
  steps.forEach((s, i) => {
    if (i) { kids.push(arrow(x + W / 2, y, x + W / 2, y + 34, s.before, true)); y += 38; }
    kids.push(box(x, y, W, BH, s.c));
    y += BH;
  });
  return svg(total, y + 4, opts.title, kids);
}

function layers({ opts, items }) {
  const rows = items.filter((i) => i.cells);
  const W = Math.max(420, ...rows.map((r) => r.cells.reduce((a, c) => a + boxW(c) + 8, 0)));
  const BH = 50;
  const kids = [];
  let y = 4;
  rows.forEach((r, i) => {
    // cells share the row in proportion to their text
    const need = r.cells.map(boxW);
    const free = W - 8 * (r.cells.length - 1);
    const sum = need.reduce((x, v) => x + v, 0);
    let x = 4;
    r.cells.forEach((c, j) => {
      const cw = (need[j] / sum) * free;
      kids.push(box(x, y, cw, BH, c, `dg-box dg-l${Math.min(i, 5)}`));
      x += cw + 8;
    });
    y += BH + 8;
  });
  return svg(W + 8, y, opts.title, kids);
}

/** mdast code node -> mdast node rendered as a figure with an SVG, or null. */
export function diagramNode(node) {
  const lang = node.lang;
  if (lang === 'explore') {
    return {
      type: 'exploreBlock',
      data: { hName: 'div', hProperties: { className: ['explore'], dataExplore: (node.meta || '').trim(), dataPagefindIgnore: '' }, hChildren: [h('pre', { className: ['explore-data'], hidden: true }, [text(node.value)]), h('p', { className: ['muted'] }, [text('Interactive example: loading…')])] },
    };
  }
  if (lang !== 'flow' && lang !== 'layers') return null;
  const spec = parse(node.value);
  const graphic = lang === 'flow' ? flow(spec) : layers(spec);
  const kids = [h('div', { className: ['dg-scroll'] }, [graphic])];
  if (spec.opts.title) kids.unshift(h('figcaption', {}, [text(spec.opts.title)]));
  return { type: 'diagram', data: { hName: 'figure', hProperties: { className: ['diagram', `diagram-${lang}`] }, hChildren: kids } };
}

export { esc };
