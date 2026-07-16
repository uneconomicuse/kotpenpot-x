import './style.css';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { PhysicalPosition } from '@tauri-apps/api/dpi';
import { currentMonitor, getCurrentWindow } from '@tauri-apps/api/window';
import { PetManager, CAT_PROFILE } from './pet';

const appWindow = getCurrentWindow();
const windowLabel = appWindow.label;

function isPenpotPath(filePath: string): boolean {
  return filePath.toLowerCase().endsWith('.penpot');
}

if (windowLabel === 'pet') {
  // ─────────────────────────────────────────────────────────────────────────
  // DESKTOP PET WINDOW LOGIC
  // ─────────────────────────────────────────────────────────────────────────
  document.body.classList.add('is-pet-window');

  const container = document.getElementById('desktop-pet-container')!;
  const sprite = document.getElementById('desktop-pet-sprite')!;
  container.style.display = 'block';

  // Apply default sprite properties (Data-driven CSS variables)
  const anim = CAT_PROFILE.animations.idle;
  sprite.style.setProperty('--sprite-url', `url('${anim.url}')`);
  sprite.style.setProperty('--frame-count', anim.frameCount.toString());
  sprite.style.setProperty('--anim-duration', `${anim.duration}s`);

  // Window dragging: manual tracking (startDragging unreliable on transparent windows)
  // Physics loop is guarded by isDragging flag below
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragWindowX = 0;
  let dragWindowY = 0;

  sprite.addEventListener('pointerdown', async (e: PointerEvent) => {
    if (e.button !== 0 || isDragging) return;
    sprite.setPointerCapture(e.pointerId);
    isDragging = true;
    dragStartX = e.screenX;
    dragStartY = e.screenY;
    const pos = await appWindow.outerPosition();
    dragWindowX = pos.x;
    dragWindowY = pos.y;
    sprite.style.cursor = 'grabbing';
  });

  window.addEventListener('pointermove', async (e: PointerEvent) => {
    if (!isDragging) return;
    const dx = e.screenX - dragStartX;
    const dy = e.screenY - dragStartY;
    petX = dragWindowX + dx;
    petY = dragWindowY + dy;
    targetX = petX;
    await appWindow.setPosition(new PhysicalPosition(petX, petY));
  });

  const stopDragging = () => {
    if (!isDragging) return;
    isDragging = false;
    sprite.style.cursor = 'grab';
  };
  window.addEventListener('pointerup', stopDragging);
  window.addEventListener('pointercancel', stopDragging);

  // Right click hides the pet
  sprite.addEventListener('contextmenu', async (e) => {
    e.preventDefault();
    await invoke('toggle_pet_window', { show: false });
  });

  // Native Tauri drag-drop — Browser File API doesn't expose paths on Windows
  appWindow.onDragDropEvent(async ({ payload }) => {
    const setAnimation = (name: keyof typeof CAT_PROFILE.animations) => {
      const animation = CAT_PROFILE.animations[name];
      sprite.style.setProperty('--sprite-url', `url('${animation.url}')`);
      sprite.style.setProperty('--frame-count', animation.frameCount.toString());
      sprite.style.setProperty('--anim-duration', `${animation.duration}s`);
    };

    if (payload.type === 'enter' || payload.type === 'over') {
      setAnimation('walk');
      return;
    }

    setAnimation('idle');
    if (payload.type !== 'drop') return;

    const filePath = payload.paths.find(isPenpotPath);
    if (!filePath) return;

    await invoke('show_main_window');
    await appWindow.emitTo('main', 'file-dropped-from-pet', filePath);
  });

  // Screen Walking physics loop
  let petX = 100;
  let petY = 100;
  let targetX = petX;
  let walkSpeed = 3;
  let state = 'idle';
  
  // Fetch screen boundaries
  const initPosition = async () => {
    const monitor = await currentMonitor();
    if (monitor) {
      const w = monitor.size.width;
      const h = monitor.size.height;
      petY = h - 128 - 48;
      petX = Math.round(w / 2 - 64);
      targetX = petX;
      await appWindow.setPosition(new PhysicalPosition(petX, petY));
    }
  };

  initPosition();

  // Listen for window position changes (updates internal coordinate model on drag)
  appWindow.onMoved(({ payload: position }) => {
    if (state !== 'walk') {
      petX = position.x;
      petY = position.y;
      targetX = petX;
    }
  });

  // Simple state machine for walking on the screen
  const setPetState = (newState: string) => {
    state = newState;
    const anim = (CAT_PROFILE.animations as any)[newState];
    if (anim) {
      sprite.style.setProperty('--sprite-url', `url('${anim.url}')`);
      sprite.style.setProperty('--frame-count', anim.frameCount.toString());
      sprite.style.setProperty('--anim-duration', `${anim.duration}s`);
    }
  };

  // Physics interval — frozen during manual drag
  setInterval(async () => {
    if (isDragging) return;
    if (state === 'walk') {
      const dx = targetX - petX;
      if (Math.abs(dx) <= walkSpeed) {
        petX = targetX;
        setPetState('idle');
      } else {
        petX += Math.sign(dx) * walkSpeed;
      }
      await appWindow.setPosition(new PhysicalPosition(petX, petY));
    } else if (state === 'idle') {
      if (Math.random() < 0.05) {
        const monitor = await currentMonitor();
        if (monitor) {
          const w = monitor.size.width;
          targetX = Math.round(Math.random() * (w - 128));
          setPetState('walk');
          if (targetX > petX) {
            sprite.style.transform = 'scaleX(1)';
          } else {
            sprite.style.transform = 'scaleX(-1)';
          }
        }
      } else if (Math.random() < 0.02) {
        setPetState('roll');
        setTimeout(() => setPetState('idle'), 800);
      }
    }
  }, 100);

} else {
  // ─────────────────────────────────────────────────────────────────────────
  // MAIN DASHBOARD WINDOW LOGIC
  // ─────────────────────────────────────────────────────────────────────────

  // UI Elements
  const dragZone = document.getElementById('drag-zone')!;
  const fileCard = document.getElementById('file-card')!;
  const fileNameSpan = document.getElementById('file-name')!;
  const removeFileBtn = document.getElementById('remove-file-btn')!;
  const exportBtn = document.getElementById('export-btn') as HTMLButtonElement;
  const logConsole = document.getElementById('log-console')!;
  const statusLabel = document.getElementById('status-label')!;
  const mascotSprite = document.getElementById('pet-sprite')!;
  const mascotTrack = document.getElementById('mascot-track')!;
  const progressFill = document.getElementById('mascot-prog-fill')!;
  const successOverlay = document.getElementById('success-overlay')!;
  const settingsDrawer = document.getElementById('settings-drawer')!;
  const openSettingsBtn = document.getElementById('open-settings-btn')!;
  const closeSettingsBtn = document.getElementById('close-settings-btn')!;
  const petToggle = document.getElementById('pet-toggle') as HTMLInputElement;
  const desktopPetToggle = document.getElementById('desktop-pet-toggle') as HTMLInputElement;
  const trayToggle = document.getElementById('tray-toggle') as HTMLInputElement;

  // Titlebar buttons
  const titlebarClose = document.getElementById('titlebar-close')!;
  const titlebarMinimize = document.getElementById('titlebar-minimize')!;

  // App action buttons
  const btnOpenFolder = document.getElementById('btn-open-folder')!;
  const btnReset = document.getElementById('btn-reset')!;

  // State variables
  let selectedFilePath: string | null = null;
  let isConverting = false;

  // Initialize Panel Pet Manager
  const pet = new PetManager(mascotSprite, mascotTrack, CAT_PROFILE);

  // Sync toggle switch state with manager
  petToggle.checked = pet.isPetEnabled();
  petToggle.addEventListener('change', () => {
    pet.toggle(petToggle.checked);
  });

  // Sync desktop pet switch state with Rust events
  desktopPetToggle.addEventListener('change', async () => {
    const show = desktopPetToggle.checked;
    await invoke('toggle_pet_window', { show });
  });

  listen<boolean>('pet-toggle-changed', (event) => {
    const show = event.payload;
    desktopPetToggle.checked = show;
    localStorage.setItem('desktop-pet-enabled', show ? 'true' : 'false');
  });

  // On startup, restore desktop pet state
  const savedDesktopState = localStorage.getItem('desktop-pet-enabled') === 'true';
  desktopPetToggle.checked = savedDesktopState;
  if (savedDesktopState) {
    invoke('toggle_pet_window', { show: true });
  }

  // Restore tray settings state (default true)
  const savedTrayState = localStorage.getItem('tray-enabled') !== 'false';
  trayToggle.checked = savedTrayState;
  trayToggle.addEventListener('change', () => {
    localStorage.setItem('tray-enabled', trayToggle.checked ? 'true' : 'false');
  });

  // Logs writer
  function writeLog(message: string, type: 'info' | 'ok' | 'warn' | 'error' = 'info') {
    const line = document.createElement('div');
    line.className = `log-line ${type}`;
    line.textContent = `> ${message}`;
    logConsole.appendChild(line);
    logConsole.scrollTop = logConsole.scrollHeight;
  }

  // Progress updater
  function updateProgress(percent: number, message: string) {
    progressFill.style.width = `${percent}%`;
    statusLabel.textContent = message;
    
    if (percent > 0 && percent < 100) {
      pet.syncWithProgress(percent, 'dash');
    } else if (percent === 100) {
      pet.syncWithProgress(100, 'sleep');
    }
  }

  // ── File Selection & Drag & Drop ──

  function setFile(filePath: string) {
    selectedFilePath = filePath;
    const name = filePath.split(/[/\\]/).pop() || filePath;
    fileNameSpan.textContent = name;
    
    dragZone.style.display = 'none';
    fileCard.style.display = 'flex';
    exportBtn.disabled = false;
    
    writeLog(`Выбран файл: ${name}`, 'info');
    statusLabel.textContent = 'Файл готов к конвертации';
    pet.setState('idle');
  }

  function clearFile() {
    selectedFilePath = null;
    dragZone.style.display = 'flex';
    fileCard.style.display = 'none';
    exportBtn.disabled = true;
    
    writeLog('Файл убран', 'info');
    statusLabel.textContent = 'Ожидание выбора файла';
    progressFill.style.width = '0%';
    pet.setBusy(false);
    pet.setState('idle');
  }

  // Native Dialog click
  dragZone.addEventListener('click', async () => {
    if (isConverting) return;
    try {
      const filePath = await invoke<string | null>('select_file');
      if (filePath) {
        setFile(filePath);
      }
    } catch (err) {
      writeLog(`Ошибка открытия диалога: ${err}`, 'error');
    }
  });

  // Native Tauri drag-drop events (expose paths on Windows — HTML5 File API doesn't)
  appWindow.onDragDropEvent(({ payload }) => {
    if (isConverting) return;

    if (payload.type === 'enter' || payload.type === 'over') {
      dragZone.classList.add('drag-over');
      pet.reactToDragOver(payload.position.x);
      return;
    }

    dragZone.classList.remove('drag-over');
    pet.setBusy(false);
    pet.setState('idle');
    if (payload.type !== 'drop') return;

    const filePath = payload.paths.find(isPenpotPath);
    if (filePath) {
      setFile(filePath);
    } else {
      writeLog('Ошибка: Поддерживаются только файлы с расширением .penpot', 'error');
    }
  });

  removeFileBtn.addEventListener('click', () => {
    clearFile();
  });

  // ── Conversion Execution ──

  async function startConversion() {
    if (!selectedFilePath || isConverting) return;
    
    isConverting = true;
    exportBtn.disabled = true;
    removeFileBtn.style.display = 'none';
    
    logConsole.innerHTML = '';
    writeLog('Начало конвертации...', 'info');
    
    progressFill.style.width = '0%';
    pet.syncWithProgress(0, 'dash');
    
    try {
      await invoke('run_conversion', { filePath: selectedFilePath });
    } catch (err) {
      writeLog(`Критическая ошибка запуска: ${err}`, 'error');
      isConverting = false;
      exportBtn.disabled = false;
      removeFileBtn.style.display = 'block';
      pet.setState('hurt');
    }
  }

  exportBtn.addEventListener('click', startConversion);

  // Sync events from the Desktop pet dropping files
  listen<string>('file-dropped-from-pet', (event) => {
    const filePath = event.payload;
    setFile(filePath);
    startConversion();
  });

  // ── Listen for Tauri events from Python execution ──

  listen<string>('conversion-stdout', (event) => {
    const line = event.payload;
    
    if (line.startsWith('[PROGRESS]')) {
      const parts = line.replace('[PROGRESS]', '').trim().split(':');
      if (parts.length >= 2) {
        const percent = parseInt(parts[0]);
        const message = parts.slice(1).join(':').trim();
        updateProgress(percent, message);
      }
    } else {
      writeLog(line, 'info');
    }
  });

  listen<string>('conversion-stderr', (event) => {
    const line = event.payload;
    writeLog(line, 'warn');
  });

  listen<string>('conversion-error', (event) => {
    const err = event.payload;
    writeLog(`Ошибка: ${err}`, 'error');
    isConverting = false;
    exportBtn.disabled = false;
    removeFileBtn.style.display = 'block';
    pet.setBusy(false);
    pet.setState('hurt');
  });

  listen<boolean>('conversion-finished', (event) => {
    const success = event.payload;
    isConverting = false;
    exportBtn.disabled = false;
    removeFileBtn.style.display = 'block';
    
    if (success) {
      updateProgress(100, 'Конвертация завершена успешно!');
      writeLog('Файл успешно сконвертирован в PPTX!', 'ok');
      
      setTimeout(() => {
        successOverlay.classList.add('active');
      }, 800);
    } else {
      writeLog('Ошибка конвертации. Проверьте логи в терминале.', 'error');
      pet.setBusy(false);
      pet.setState('hurt');
    }
  });

  // ── Settings Drawer & App Actions ──

  openSettingsBtn.addEventListener('click', () => {
    settingsDrawer.classList.add('active');
  });

  closeSettingsBtn.addEventListener('click', () => {
    settingsDrawer.classList.remove('active');
  });

  // Success Actions
  btnOpenFolder.addEventListener('click', async () => {
    if (selectedFilePath) {
      try {
        await invoke('open_folder', { path: selectedFilePath });
      } catch (err) {
        writeLog(`Не удалось открыть папку: ${err}`, 'error');
      }
    }
  });

  btnReset.addEventListener('click', () => {
    successOverlay.classList.remove('active');
    clearFile();
  });

  // Titlebar actions
  titlebarClose.addEventListener('click', () => {
    const minimizeToTray = localStorage.getItem('tray-enabled') !== 'false';
    invoke('close_app', { minimizeToTray });
  });

  titlebarMinimize.addEventListener('click', () => {
    invoke('minimize_app');
  });
}
