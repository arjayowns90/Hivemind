import butterchurnPresets from 'butterchurn-presets';

// Upstream keys double as the preset names shown in the scrim.
const presetNames = [
  'Geiss - Thumb Drum',
  'Flexi + Martin - astral projection',
  'Rovastar - Oozing Resistance',
  'Aderrasi - Potion of Spirits',
  'Unchained - Unified Drag 2',
  'Krash + Illusion - Spiral Movement',
  'Goody - The Wild Vort',
  'Martin - liquid arrows',
  'Geiss - Spiral Artifact',
  'Rovastar + Loadus + Geiss - FractalDrop (Triple Mix)',
  'Flexi - infused with the spiral',
  'Aderrasi - Songflower (Moss Posy)',
  'Geiss - Reaction Diffusion 2',
  'Unchained - Rewop',
  'Flexi + Martin - cascading decay swing',
  'Eo.S. + Zylot - skylight (Stained Glass Majesty mix)',
  'Zylot - Paint Spill (Music Reactive Paint Mix)',
  '_Rovastar + Geiss - Hurricane Nightmare (Posterize Mix)',
  'Flexi - smashing fractals [acid etching mix]',
  'cope + martin - mother-of-pearl',
  'Unchained & Rovastar - Wormhole Pillars (Hall of Shadows mix)',
  'martin - reflections on black tiles',
  'Geiss - Cauldron - painterly 2 (saturation remix)',
  'Zylot - Star Ornament',
];

// Butterchurn 2 accepts compiled equations. Emit the upstream programs as JS at
// build time so the panel can load these presets under a CSP that forbids eval.
function compilePresetPart(part) {
  const fields = [];
  for (const [key, value] of Object.entries(part)) {
    if (key === 'shapes' || key === 'waves') {
      fields.push(`${key}: [${value.map(compilePresetPart).join(',')}]`);
    } else if (key.endsWith('_eqs_str')) {
      const equation = key.slice(0, -4);
      const optional = equation === 'pixel_eqs' || equation === 'point_eqs';
      const compiled = optional && !value ? '""' : `function(a) {\n${value || ''}\nreturn a;\n}`;
      fields.push(`${equation}: ${compiled}`);
    } else if (!Object.hasOwn(part, `${key}_str`)) {
      fields.push(`${JSON.stringify(key)}: ${JSON.stringify(value)}`);
    }
  }
  return `{${fields.join(',')}}`;
}

export function buildMilkdropPresetModule() {
  const upstream = butterchurnPresets.getPresets();
  const entries = presetNames.map((name) => {
    if (!Object.hasOwn(upstream, name)) throw new Error(`Missing Butterchurn preset: ${name}`);
    return `{ name: ${JSON.stringify(name)}, preset: ${compilePresetPart(upstream[name])} }`;
  });
  return `export const milkdropPresets = [${entries.join(',\n')}];`;
}
