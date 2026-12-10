export const ARCADE_BEE_HUES = [
  '#39c6f5', '#699fff', '#5ce2a5', '#ffc45b', '#ff806f', '#ef79bd', '#b695fc', '#a7da65',
];

const VENDOR_BEE_HUES = {
  codex: '#5ce2a5', codex_sol: '#5ce2a5',
  claude: '#ff806f', fable: '#ffc45b', gclaude: '#ef79bd',
  gemini: '#699fff', gemini_carbon: '#39c6f5',
};

export function arcadeBeeHue(id, provider) {
  const vendor = String(provider ?? '').toLowerCase();
  if (Object.hasOwn(VENDOR_BEE_HUES, vendor)) return VENDOR_BEE_HUES[vendor];
  let hash = 2166136261;
  for (const char of `${id || ''}:${provider || ''}`.toLowerCase()) {
    hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  }
  return ARCADE_BEE_HUES[(hash >>> 0) % ARCADE_BEE_HUES.length];
}

const INK = '#26212c';
const PEARL = '#f4ffff';
const FROST = '#a4d9ed';
const HONEY = '#f5b942';

// Rectangle runs on a 16×16 grid, shared by SVG badges and Canvas graph textures.
export function arcadeBeePixels({ hueHex = HONEY, active = false, isQueen = false, wingUp = true } = {}) {
  const wing = (x, y, w, h) => [[x, y, w, h, FROST], [x + 1, y, w - 2, h - 1, PEARL]];
  if (isQueen) {
    const y = wingUp ? 7 : 8;
    return {
      wings: [
        ...wing(1, y, 5, 3), ...wing(10, y, 5, 3),
        [3, y + 3, 3, 2, FROST], [10, y + 3, 3, 2, FROST],
      ],
      body: [
        [5, 5, 6, 7, INK], [6, 12, 4, 2, INK], [7, 14, 2, 1, '#aa7029'],
        [6, 6, 4, 3, HONEY], [5, 9, 6, 1, HONEY], [6, 11, 4, 2, HONEY],
        [6, 6, 1, 1, PEARL], [9, 6, 1, 1, PEARL],
        [4, 4, 1, 2, '#c38a30'], [11, 4, 1, 2, '#c38a30'],
        [5, 2, 1, 3, '#ffdf77'], [7, 1, 2, 4, '#fff2a6'], [10, 2, 1, 3, '#ffdf77'],
        [5, 3, 6, 2, HONEY], [7, 3, 2, 1, '#ff6580'], [6, 4, 4, 1, '#fff2a6'],
      ],
    };
  }

  const y = active ? (wingUp ? 3 : 4) : 6;
  const dy = active ? 0 : 1;
  return {
    wings: [...wing(4, y + 1, 4, 3), ...wing(8, y, 5, 3)],
    body: [
      [2, 9 + dy, 2, 1, INK], [4, 7 + dy, 8, 5, INK], [5, 6 + dy, 6, 7, INK],
      [4, 8 + dy, 2, 3, hueHex], [6, 7 + dy, 1, 5, hueHex], [8, 7 + dy, 2, 5, hueHex],
      [11, 7 + dy, 3, 4, hueHex], [12, 6 + dy, 1, 1, INK],
      [13, 5 + dy, 1, 1, hueHex], [12, 8 + dy, active ? 1 : 2, 1, active ? PEARL : INK],
      [5, 8 + dy, 1, 1, '#ffffffaa'], [8, 7 + dy, 1, 1, '#ffffffaa'],
    ],
  };
}

const sleepPixels = [
  [3, 5, 2, 1], [4, 4, 1, 1], [4, 3, 2, 1],
  [6, 4, 3, 1], [7, 3, 1, 1], [8, 2, 1, 1], [7, 1, 3, 1],
  [11, 3, 2, 1], [12, 2, 1, 1], [12, 1, 2, 1],
];

export function renderArcadeBeeAvatar({ variant, hueHex, active, isQueen = false, status, size = 36 } = {}) {
  const brand = variant === 'brand';
  isQueen = isQueen || brand || variant === 'queen';
  const failed = status === 'failed';
  active = !failed && (active ?? (status === 'working' || status === 'active'));
  const hue = /^#[0-9a-f]{6}$/i.test(hueHex) ? hueHex : ARCADE_BEE_HUES[0];
  const edge = Number.isFinite(size) && size > 0 ? size : 36;
  const description = failed ? 'failed' : active ? 'working' : 'resting';
  const pixels = arcadeBeePixels({ hueHex: hue, active, isQueen });
  const rect = ([x, y, w, h, fill]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
  const wingsDown = active ? arcadeBeePixels({ hueHex: hue, active, isQueen, wingUp: false }).wings : [];
  return `<svg xmlns="http://www.w3.org/2000/svg" class="hm-arcade-bee${brand ? ' is-brand' : ''}${isQueen ? ' is-queen' : ''}" data-bee-state="${description}" width="${edge}" height="${edge}" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">
    <rect class="hm-arcade-bee-badge" x=".25" y=".25" width="15.5" height="15.5" rx="3.5" fill="${isQueen ? '#17130d' : '#f3f7fa'}" stroke="${isQueen ? '#a5783e' : '#b8c8d3'}" stroke-width=".5" shape-rendering="geometricPrecision"/>
    <g class="hm-arcade-wings">${pixels.wings.map(rect).join('')}</g>
    ${wingsDown.length ? `<g class="hm-arcade-wings-down">${wingsDown.map(rect).join('')}</g>` : ''}
    ${pixels.body.map(rect).join('')}
    ${!isQueen && !active && !failed ? `<g class="hm-arcade-sleep">${sleepPixels.map((run) => rect([...run, hue])).join('')}</g>` : ''}
    ${!brand && (active || failed) ? `<circle class="hm-arcade-pip" cx="13" cy="13" r="1.45" fill="${failed ? '#f77678' : '#58ed95'}" stroke="#25372d" stroke-width=".6" shape-rendering="geometricPrecision"/>` : ''}
  </svg>`;
}
