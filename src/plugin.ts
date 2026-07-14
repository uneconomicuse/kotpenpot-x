/// <reference types="@penpot/plugin-types" />
// ponytail: static import — Penpot SES sandbox rejects dynamic import()
import { buildPptx } from './pptx-builder';

type FullBoard = import('@penpot/plugin-types').Board;

interface FrameInfo {
  id: string;
  name: string;
  childCount: number;
}

penpot.ui.open('Penpot → PPTX', `?theme=${penpot.theme}`, { width: 320, height: 480 });

function isBoard(s: import('@penpot/plugin-types').Shape): s is FullBoard {
  return s.type === 'board';
}

function getFrames(): FrameInfo[] {
  const page = penpot.currentPage;
  if (!page) return [];

  const boards = page.findShapes({ type: 'board' });
  return boards
    .filter(isBoard)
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

penpot.ui.onMessage<{ type: string; frameIds?: string[] }>((msg) => {
  if (msg.type === 'refresh-frames') {
    sendFramesToUI();
  }
  if (msg.type === 'export-pptx' && msg.frameIds) {
    handleExport(msg.frameIds);
  }
});

async function handleExport(frameIds: string[]): Promise<void> {
  penpot.ui.sendMessage({ type: 'export-status', message: 'Preparing export...' });

  try {
    const pptxBlob = await buildPptx(frameIds);

    const reader = new FileReader();
    reader.onload = () => {
      const base64 = (reader.result as string).split(',')[1]; // remove "data:..." prefix
      penpot.ui.sendMessage({
        type: 'pptx-ready',
        data: base64,
        filename: `${penpot.currentFile?.name || 'export'}.pptx`,
      });
      penpot.ui.sendMessage({ type: 'export-status', message: 'Export complete!' });
    };
    reader.onerror = () => {
      penpot.ui.sendMessage({ type: 'export-status', message: 'Error reading file' });
    };
    reader.readAsDataURL(pptxBlob);
  } catch (err) {
    penpot.ui.sendMessage({
      type: 'export-status',
      message: `Error: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
}
