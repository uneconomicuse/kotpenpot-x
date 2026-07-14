import './style.css';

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

let frames: FrameInfo[] = [];

// Listen for messages from plugin.ts
window.addEventListener('message', (event) => {
  if (event.data?.type === 'frames-list') {
    frames = event.data.frames;
    renderFrameList();
  }
  if (event.data?.type === 'export-status') {
    const status = document.getElementById('status')!;
    status.textContent = event.data.message;
  }
  if (event.data?.type === 'shape-data') {
    handleShapeData(event.data.data);
  }
});

async function handleShapeData(json: string): Promise<void> {
  try {
    const boards: BoardData[] = JSON.parse(json);

    // ponytail: dynamic import pptxgenjs — it's 300KB, only load when needed
    const { default: PptxGenJS } = await import('pptxgenjs');

    const pptx = new PptxGenJS();
    pptx.layout = 'LAYOUT_WIDE';
    const SLIDE_W = 13.33;
    const SLIDE_H = 7.5;

    for (const board of boards) {
      const slide = pptx.addSlide();

      if (board.children.length === 0) {
        slide.addText('(Empty frame)', {
          x: 1, y: 3, w: 11, h: 1.5,
          color: '999999', fontSize: 18, align: 'center',
        });
        continue;
      }

      for (const shape of board.children) {
        const x = shape.x / board.w * SLIDE_W;
        const y = shape.y / board.h * SLIDE_H;
        const w = shape.w / board.w * SLIDE_W;
        const h = shape.h / board.h * SLIDE_H;

        if (shape.type === 'text' && shape.chars) {
          let color = '000000';
          if (shape.fillColor) {
            color = shape.fillColor.replace('#', '');
            if (shape.fillOpacity !== undefined && shape.fillOpacity < 1) {
              const alpha = Math.round(shape.fillOpacity * 255).toString(16).padStart(2, '0');
              color = color + alpha;
            }
          }

          slide.addText(shape.chars, {
            x, y, w, h,
            fontSize: parseFloat(shape.fontSize || '12') || 12,
            fontFace: shape.fontFamily || 'Arial',
            color,
            bold: parseInt(shape.fontWeight || '400') >= 600,
            italic: shape.fontStyle === 'italic',
            align: (shape.textAlign || 'left') as 'left' | 'center' | 'right',
            valign: (shape.verticalAlign || 'top') as 'top' | 'middle' | 'bottom',
          });
        } else if (shape.svg) {
          try {
            const blob = new Blob([shape.svg], { type: 'image/svg+xml' });
            const dataUrl = URL.createObjectURL(blob);
            slide.addImage({
              data: dataUrl,
              x, y, w, h,
              sizing: { type: 'contain', w, h },
            } as Parameters<typeof slide.addImage>[0]);
            URL.revokeObjectURL(dataUrl);
          } catch {
            // ponytail: skip broken shapes silently
          }
        }
      }
    }

    const pptxBlob = await pptx.writeFile({ fileName: 'export.pptx' }) as unknown as Blob;
    const url = URL.createObjectURL(pptxBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'export.pptx';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    document.getElementById('status')!.textContent = 'Download complete!';
  } catch (err) {
    document.getElementById('status')!.textContent = `Error: ${err instanceof Error ? err.message : String(err)}`;
  }
}

function renderFrameList(): void {
  const list = document.getElementById('frame-list')!;
  const exportBtn = document.getElementById('export-btn') as HTMLButtonElement;

  if (frames.length === 0) {
    list.innerHTML = '<p class="empty-state">No frames found. Select frames in Penpot and click Refresh.</p>';
    exportBtn.disabled = true;
    return;
  }

  list.innerHTML = frames
    .map(
      (f, i) => `
    <div class="frame-item">
      <input type="checkbox" id="frame-${i}" value="${f.id}" checked />
      <label for="frame-${i}">${f.name} <span style="color:#888">(${f.childCount} items)</span></label>
    </div>`,
    )
    .join('');

  exportBtn.disabled = false;
}

function getSelectedFrameIds(): string[] {
  return frames
    .filter((_, i) => {
      const cb = document.getElementById(`frame-${i}`) as HTMLInputElement;
      return cb?.checked;
    })
    .map((f) => f.id);
}

document.getElementById('refresh-btn')!.addEventListener('click', () => {
  window.parent.postMessage({ type: 'refresh-frames' }, '*');
});

document.getElementById('export-btn')!.addEventListener('click', () => {
  const selected = getSelectedFrameIds();
  if (selected.length === 0) return;
  window.parent.postMessage({ type: 'export-pptx', frameIds: selected }, '*');
});
