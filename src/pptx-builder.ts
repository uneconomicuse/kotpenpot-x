/// <reference types="@penpot/plugin-types" />
import PptxGenJS from 'pptxgenjs';
import { shapesToSvgWithFonts } from './svg-renderer';

type FullBoard = import('@penpot/plugin-types').Board;
type FullText = import('@penpot/plugin-types').Text;
type Shape = import('@penpot/plugin-types').Shape;

// ponytail: 16:9 proportions mapped to PPTX inches (LAYOUT_WIDE = 13.33" x 7.5")
const SLIDE_W = 13.33;
const SLIDE_H = 7.5;

export async function buildPptx(frameIds: string[]): Promise<Blob> {
  const page = penpot.currentPage;
  if (!page) throw new Error('No page open');

  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';

  for (const frameId of frameIds) {
    // ponytail: page.findShapes + ID filter — no extra API calls
    const shapes = page.findShapes({}) as Shape[];
    const board = shapes.find(
      (s): s is FullBoard => s.type === 'board' && s.id === frameId,
    );
    if (!board) continue;

    const slide = pptx.addSlide();
    const children = board.children || [];

    // ponytail: empty board — placeholder text
    if (children.length === 0) {
      slide.addText('(Empty frame)', {
        x: 1, y: 3, w: 11, h: 1.5,
        color: '999999', fontSize: 18, align: 'center',
      });
      continue;
    }

    for (const shape of children) {
      // Relative positioning within the board, mapped to slide inches
      const x = (shape.x - board.x) / board.width * SLIDE_W;
      const y = (shape.y - board.y) / board.height * SLIDE_H;
      const w = shape.width / board.width * SLIDE_W;
      const h = shape.height / board.height * SLIDE_H;

      if (shape.type === 'text') {
        addTextToSlide(slide, shape as FullText, x, y, w, h);
      } else {
        await addShapeAsImage(slide, shape, x, y, w, h);
      }
    }
  }

  // ponytail: pptxgenjs writeFile returns Blob-like in browser
  const result = await pptx.writeFile({ fileName: 'export.pptx' });
  return result as unknown as Blob;
}

function addTextToSlide(
  slide: ReturnType<PptxGenJS['addSlide']>,
  text: FullText,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const fontFamily = text.fontFamily !== 'mixed' ? text.fontFamily : 'Arial';
  const fontSize = text.fontSize !== 'mixed' ? parseFloat(text.fontSize) || 12 : 12;

  // ponytail: extract first fill color; alpha via hex transparency
  let color = '000000';
  const fills = (text as unknown as { fills?: Array<{ fillColor?: string; fillOpacity?: number }> }).fills;
  if (fills && fills.length > 0) {
    const fill = fills[0];
    if (fill.fillColor) color = fill.fillColor.replace('#', '');
    if (fill.fillOpacity !== undefined && fill.fillOpacity < 1) {
      const alpha = Math.round(fill.fillOpacity * 255).toString(16).padStart(2, '0');
      color = color + alpha;
    }
  }

  slide.addText(text.characters, {
    x, y, w, h,
    fontSize,
    fontFace: fontFamily,
    color,
    bold: text.fontWeight !== 'mixed' &&
      text.fontWeight !== 'normal' &&
      parseInt(text.fontWeight || '400') >= 600,
    italic: text.fontStyle === 'italic',
    align: (text.align && text.align !== 'mixed' ? text.align : 'left') as 'left' | 'center' | 'right',
    valign: (text.verticalAlign || 'top') as 'top' | 'middle' | 'bottom',
  });
}

async function addShapeAsImage(
  slide: ReturnType<PptxGenJS['addSlide']>,
  shape: Shape,
  x: number,
  y: number,
  w: number,
  h: number,
): Promise<void> {
  try {
    const svgStr = await shapesToSvgWithFonts([shape]);

    // ponytail: Blob URL avoids encodeURIComponent RangeError on large SVGs
    const blob = new Blob([svgStr], { type: 'image/svg+xml' });
    const dataUrl = URL.createObjectURL(blob);

    slide.addImage({
      data: dataUrl,
      x, y, w, h,
      sizing: { type: 'contain', w, h },
    } as Parameters<typeof slide.addImage>[0]);

    // ponytail: cleanup blob URL after PPTX gen — avoids memory leak
    URL.revokeObjectURL(dataUrl);
  } catch {
    // ponytail: skip broken shapes silently — don't block the whole export
  }
}
