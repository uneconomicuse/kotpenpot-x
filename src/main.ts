import './style.css';

interface FrameInfo {
  id: string;
  name: string;
  childCount: number;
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
  if (event.data?.type === 'pptx-ready') {
    const { data, filename } = event.data;
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
});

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
