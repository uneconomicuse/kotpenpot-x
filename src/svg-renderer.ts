/// <reference types="@penpot/plugin-types" />

// ponytail: direct Penpot API, no wrappers needed
export function shapeToSvg(shape: import('@penpot/plugin-types').Shape): string {
  return penpot.generateMarkup([shape], { type: 'svg' });
}

export async function shapesToSvgWithFonts(shapes: import('@penpot/plugin-types').Shape[]): Promise<string> {
  const svg = penpot.generateMarkup(shapes, { type: 'svg' });
  const styles = penpot.generateStyle(shapes, { type: 'css', withPrelude: false });
  const fontFaces = await penpot.generateFontFaces(shapes);

  const styleBlock = `<style>\n${fontFaces}\n${styles}\n</style>`;

  // ponytail: inject style block before closing tag — single replace, no DOM parser
  if (svg.includes('</svg>')) {
    return svg.replace('</svg>', `${styleBlock}</svg>`);
  }
  return svg;
}
