/// <reference types="@penpot/plugin-types" />

interface FrameInfo {
  id: string;
  name: string;
  childCount: number;
}

interface ShapeData {
  type: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  // text-specific
  chars?: string;
  fontFamily?: string;
  fontSize?: string;
  fontWeight?: string;
  fontStyle?: string;
  textAlign?: string;
  verticalAlign?: string;
  fillColor?: string;
  fillOpacity?: number;
  // non-text
  svg?: string;
}

interface BoardData {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  children: ShapeData[];
}

penpot.ui.open('Penpot → PPTX', `?theme=${penpot.theme}`, { width: 320, height: 480 });

function getFrames(): FrameInfo[] {
  const page = penpot.currentPage;
  if (!page) return [];
  const boards = page.findShapes({ type: 'board' });
  return boards
    .filter((s): s is import('@penpot/plugin-types').Board => s.type === 'board')
    .map((board) => ({
      id: board.id,
      name: board.name,
      childCount: board.children?.length || 0,
    }));
}

function sendFramesToUI(): void {
  const frames = getFrames();
  penpot.ui.sendMessage({ type: 'frames-list', frames });
}

sendFramesToUI();

penpot.on('pagechange', () => {
  sendFramesToUI();
});

penpot.ui.onMessage<{ type: string; frameIds?: string[] }>(async (msg) => {
  if (msg.type === 'refresh-frames') {
    sendFramesToUI();
  }
  if (msg.type === 'export-pptx' && msg.frameIds) {
    await handleExport(msg.frameIds);
  }
});

async function handleExport(frameIds: string[]): Promise<void> {
  penpot.ui.sendMessage({ type: 'export-status', message: 'Gathering shapes...' });

  try {
    const page = penpot.currentPage;
    if (!page) throw new Error('No page open');

    const boards: BoardData[] = [];
    for (const frameId of frameIds) {
      const shapes = page.findShapes({}) as import('@penpot/plugin-types').Shape[];
      const board = shapes.find(
        (s): s is import('@penpot/plugin-types').Board => s.type === 'board' && s.id === frameId,
      );
      if (!board || board.type !== 'board') continue;

      const children: ShapeData[] = [];
      for (const shape of board.children || []) {
        const base = {
          type: shape.type,
          name: shape.name,
          x: shape.x - board.x,
          y: shape.y - board.y,
          w: shape.width,
          h: shape.height,
        };

        if (shape.type === 'text') {
          const text = shape as import('@penpot/plugin-types').Text;
          const fills = (text as unknown as { fills?: Array<{ fillColor?: string; fillOpacity?: number }> }).fills;
          children.push({
            ...base,
            chars: text.characters,
            fontFamily: text.fontFamily !== 'mixed' ? text.fontFamily : 'Arial',
            fontSize: text.fontSize !== 'mixed' ? text.fontSize : '12',
            fontWeight: text.fontWeight !== 'mixed' ? text.fontWeight : '400',
            fontStyle: text.fontStyle === 'italic' ? 'italic' : 'normal',
            textAlign: text.align && text.align !== 'mixed' ? text.align : 'left',
            verticalAlign: text.verticalAlign || 'top',
            fillColor: fills?.[0]?.fillColor || '#000000',
            fillOpacity: fills?.[0]?.fillOpacity ?? 1,
          });
        } else {
          const svg = penpot.generateMarkup([shape], { type: 'svg' });
          const fontFaces = await penpot.generateFontFaces([shape]);
          children.push({ ...base, svg: `<style>${fontFaces}</style>${svg}` });
        }
      }
      boards.push({ name: board.name, x: board.x, y: board.y, w: board.width, h: board.height, children });
    }

    penpot.ui.sendMessage({ type: 'shape-data', data: JSON.stringify(boards) });
    penpot.ui.sendMessage({ type: 'export-status', message: 'Building PPTX...' });
  } catch (err) {
    penpot.ui.sendMessage({
      type: 'export-status',
      message: `Error: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
}
