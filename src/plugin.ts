/// <reference types="@penpot/plugin-types" />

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

  // ponytail: page.findShapes — official Penpot API for querying shapes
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

// Initial load
sendFramesToUI();

// Refresh on page change
penpot.on('pagechange', () => {
  sendFramesToUI();
});

// Listen for UI messages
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
    // Dynamic import — pptxgenjs is heavy, only load when needed
    const { buildPptx } = await import('./pptx-builder');
    const pptxBlob = await buildPptx(frameIds);

    // Download via anchor
    const url = URL.createObjectURL(pptxBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${penpot.currentFile?.name || 'export'}.pptx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    penpot.ui.sendMessage({ type: 'export-status', message: 'Export complete!' });
  } catch (err) {
    penpot.ui.sendMessage({
      type: 'export-status',
      message: `Error: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
}
