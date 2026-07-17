import './style.css';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { PetManager, CAT_PROFILE } from './pet';

const appWindow = getCurrentWindow();
const windowLabel = appWindow.label;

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

  const PET_WINDOW_SIZE = 128;
  const WALK_SPEED = 3;
  let petX = 100;
  let petY = 100;
  let targetX = petX;
  let isDesktopWalking = localStorage.getItem('desktop-pet-walk-enabled') === 'true';
  let state: keyof typeof CAT_PROFILE.animations = 'idle';
  let lastUserMoveAt = 0;
  let isApplyingPosition = false;
  let expectedProgrammaticPosition: { x: number; y: number } | null = null;
  let nextActionAt = Date.now() + 3000;

  type PetBounds = {
    min_x: number;
    max_x: number;
    min_y: number;
    max_y: number;
  };

  type PetPosition = { x: number; y: number };

  const setPetState = (newState: keyof typeof CAT_PROFILE.animations) => {
    state = newState;
    const animation = CAT_PROFILE.animations[newState];
    sprite.style.setProperty('--sprite-url', `url('${animation.url}')`);
    sprite.style.setProperty('--frame-count', animation.frameCount.toString());
    sprite.style.setProperty('--anim-duration', `${animation.duration}s`);
  };

  const getPetBounds = () => invoke<PetBounds>('get_pet_bounds');

  const clampPosition = async (x: number, y: number) => {
    const bounds = await getPetBounds();
    return {
      x: Math.min(Math.max(x, bounds.min_x), bounds.max_x),
      y: Math.min(Math.max(y, bounds.min_y), bounds.max_y),
    };
  };

  const movePet = async (x: number, y: number) => {
    const position = await clampPosition(x, y);
    isApplyingPosition = true;
    expectedProgrammaticPosition = position;
    try {
      const actualPosition = await invoke<PetPosition>('move_pet', {
        x: Math.round(position.x),
        y: Math.round(position.y),
      });
      petX = actualPosition.x;
      petY = actualPosition.y;
      expectedProgrammaticPosition = actualPosition;
    } finally {
      isApplyingPosition = false;
    }
  };

  const pauseDesktopWalk = () => {
    lastUserMoveAt = Date.now();
    targetX = petX;
    if (state === 'walk') setPetState('idle');
  };

  // Right click hides the pet
  sprite.addEventListener('contextmenu', async (e) => {
    e.preventDefault();
    try {
      await invoke('toggle_pet_window', { show: false });
    } catch (error) {
      console.error('Не удалось скрыть пета:', error);
    }
  });

  sprite.addEventListener('dblclick', async (e) => {
    e.preventDefault();
    pauseDesktopWalk();
    try {
      await invoke('select_pet_file');
    } catch (error) {
      console.error('Не удалось выбрать файл через пета:', error);
    }
  });

  listen<boolean>('pet-walking-changed', (event) => {
    isDesktopWalking = event.payload;
    if (!isDesktopWalking) {
      pauseDesktopWalk();
      nextActionAt = Date.now() + 2000;
    }
  });

  // Start on the bottom edge of the monitor work area, above the taskbar.
  const initPosition = async () => {
    const bounds = await getPetBounds();
    targetX = Math.round((bounds.min_x + bounds.max_x) / 2);
    await movePet(targetX, bounds.max_y);
  };

  void initPosition();

  // Native manual movement always wins over the autonomous walk.
  appWindow.onMoved(async ({ payload: position }) => {
    if (isApplyingPosition) return;
    if (
      expectedProgrammaticPosition?.x === position.x &&
      expectedProgrammaticPosition.y === position.y
    ) {
      expectedProgrammaticPosition = null;
      return;
    }
    const clamped = await clampPosition(position.x, position.y);
    petX = clamped.x;
    petY = clamped.y;
    targetX = petX;
    lastUserMoveAt = Date.now();
    if (state === 'walk') setPetState('idle');
    if (clamped.x !== position.x || clamped.y !== position.y) {
      await movePet(clamped.x, clamped.y);
    }
  });

  setInterval(async () => {
    if (!isDesktopWalking || Date.now() - lastUserMoveAt < 900) return;

    if (state === 'walk') {
      const dx = targetX - petX;
      if (Math.abs(dx) <= WALK_SPEED) {
        await movePet(targetX, petY);
        setPetState('idle');
        nextActionAt = Date.now() + 3500 + Math.random() * 4500;
      } else {
        await movePet(petX + Math.sign(dx) * WALK_SPEED, petY);
      }
      return;
    }

    if (state !== 'idle' || Date.now() < nextActionAt) return;
    if (Math.random() < 0.2) {
      setPetState('roll');
      setTimeout(() => {
        if (state === 'roll') setPetState('idle');
      }, 800);
      nextActionAt = Date.now() + 2500 + Math.random() * 3000;
      return;
    }

    const bounds = await getPetBounds();
    targetX = Math.round(bounds.min_x + Math.random() * (bounds.max_x - bounds.min_x));
    setPetState('walk');
    sprite.style.transform = targetX >= petX ? 'scaleX(1)' : 'scaleX(-1)';
  }, 80);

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
  const appPetLayer = document.getElementById('app-pet-layer')!;
  const progressFill = document.getElementById('mascot-prog-fill')!;
  const successOverlay = document.getElementById('success-overlay')!;
  const settingsDrawer = document.getElementById('settings-drawer')!;
  const openSettingsBtn = document.getElementById('open-settings-btn')!;
  const closeSettingsBtn = document.getElementById('close-settings-btn')!;
  const desktopPetToggle = document.getElementById('desktop-pet-toggle') as HTMLInputElement;
  const desktopWalkToggle = document.getElementById('desktop-walk-toggle') as HTMLInputElement;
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
  const pet = new PetManager(mascotSprite, appPetLayer, CAT_PROFILE);

  const applyPetLocation = (isOnDesktop: boolean) => {
    pet.setSuspended(isOnDesktop);
    desktopWalkToggle.disabled = !isOnDesktop;
  };

  // Sync desktop pet switch state with Rust events
  desktopPetToggle.addEventListener('change', async () => {
    const show = desktopPetToggle.checked;
    desktopPetToggle.disabled = true;
    try {
      await invoke('toggle_pet_window', { show });
    } catch (error) {
      desktopPetToggle.checked = !show;
      reportActionError(show ? 'Не удалось показать пета' : 'Не удалось скрыть пета', error);
    } finally {
      desktopPetToggle.disabled = false;
    }
  });

  listen<boolean>('pet-toggle-changed', (event) => {
    const show = event.payload;
    desktopPetToggle.checked = show;
    localStorage.setItem('desktop-pet-enabled', show ? 'true' : 'false');
    applyPetLocation(show);
  });

  // On startup, restore desktop pet state
  const savedDesktopState = localStorage.getItem('desktop-pet-enabled') === 'true';
  desktopPetToggle.checked = savedDesktopState;
  applyPetLocation(savedDesktopState);
  void invoke('toggle_pet_window', { show: savedDesktopState }).catch((error) => {
    reportActionError('Не удалось восстановить состояние пета', error);
  });

  const savedWalkState = localStorage.getItem('desktop-pet-walk-enabled') === 'true';
  desktopWalkToggle.checked = savedWalkState;
  void invoke('set_pet_walking', { enabled: savedWalkState }).catch((error) => {
    reportActionError('Не удалось восстановить режим прогулки', error);
  });
  desktopWalkToggle.addEventListener('change', async () => {
    const enabled = desktopWalkToggle.checked;
    try {
      await invoke('set_pet_walking', { enabled });
      localStorage.setItem('desktop-pet-walk-enabled', enabled ? 'true' : 'false');
    } catch (error) {
      desktopWalkToggle.checked = !enabled;
      reportActionError('Не удалось изменить режим прогулки', error);
    }
  });

  // Restore tray settings state (default true)
  const savedTrayState = localStorage.getItem('tray-enabled') !== 'false';
  trayToggle.checked = savedTrayState;
  void invoke('set_minimize_to_tray', { enabled: savedTrayState }).catch((error) => {
    reportActionError('Не удалось восстановить настройку трея', error);
  });
  trayToggle.addEventListener('change', async () => {
    const enabled = trayToggle.checked;
    try {
      await invoke('set_minimize_to_tray', { enabled });
      localStorage.setItem('tray-enabled', enabled ? 'true' : 'false');
    } catch (error) {
      trayToggle.checked = !enabled;
      reportActionError('Не удалось изменить настройку трея', error);
    }
  });

  // Logs writer
  function writeLog(message: string, type: 'info' | 'ok' | 'warn' | 'error' = 'info') {
    const line = document.createElement('div');
    line.className = `log-line ${type}`;
    line.textContent = `> ${message}`;
    logConsole.appendChild(line);
    logConsole.scrollTop = logConsole.scrollHeight;
  }

  function reportActionError(action: string, error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    writeLog(`${action}: ${message}`, 'error');
    statusLabel.textContent = action;
  }

  // Progress updater
  function updateProgress(percent: number, message: string) {
    progressFill.style.width = `${percent}%`;
    statusLabel.textContent = message;
    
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

  appWindow.listen<string>('file-dropped-in-main', (event) => {
    if (!isConverting) setFile(event.payload);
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
    pet.setBusy(true);
    pet.setState('dash');
    
    try {
      await invoke('run_conversion', { filePath: selectedFilePath });
    } catch (err) {
      writeLog(`Критическая ошибка запуска: ${err}`, 'error');
      isConverting = false;
      exportBtn.disabled = false;
      removeFileBtn.style.display = 'block';
      pet.setBusy(false);
      pet.setState('hurt');
    }
  }

  exportBtn.addEventListener('click', startConversion);

  // The pet targets this exact window to avoid broadcasting drops to every view.
  appWindow.listen<string>('file-dropped-from-pet', (event) => {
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
    pet.setBusy(false);
    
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
  titlebarClose.addEventListener('click', async () => {
    try {
      await invoke('close_app', { minimizeToTray: trayToggle.checked });
    } catch (error) {
      reportActionError('Не удалось закрыть приложение', error);
    }
  });

  titlebarMinimize.addEventListener('click', async () => {
    try {
      await invoke('minimize_app');
    } catch (error) {
      reportActionError('Не удалось свернуть окно', error);
    }
  });
}
