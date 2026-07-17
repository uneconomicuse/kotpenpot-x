# Changelog

Формат журнала основан на [Keep a Changelog](https://keepachangelog.com/ru/1.1.0/).

## [Unreleased]

### Added

- Команда локальной release-сборки с сохранением установщика в `artifacts/` и последующей очисткой `src-tauri/target/`.
- GitHub Actions workflow: Windows-установщик собирается по push и доступен как artifact; тег `v*` дополнительно создаёт GitHub Release.

### Fixed

- Cloud-сборка больше не требует отсутствующую локальную папку пользовательских шрифтов.
- Повторный ручной запуск CI может прикрепить установщик к уже существующему GitHub Release.

## 1.0.0 — 2026-07-17

### Added

- Автономный Python-конвертер в составе Tauri sidecar: для работы установленного приложения больше не нужен Python.
- Production-сборка NSIS-установщика через `npm run app:build`.

### Changed

- Добавлена пиксель-аниме иконка приложения во всех форматах Windows и Tauri.
- Приложение переименовано в Kotpenpot-X.

### Removed

- Заброшенный Penpot-плагин, его отдельная сборка и неиспользуемые исходники/зависимости.

### Fixed

- Контекстное меню трея снова открывается по правому клику; главное окно открывается только по левому клику.
- Явная команда «Выход» из трея не блокируется настройкой «Сворачивать в трей».

## 0.3.0 — 2026-07-16

### Tauri v2 Desktop Client

- **Миграция на Tauri v2** — десктоп-приложение для Windows вместо браузерного плагина
  - Rust backend: 7 IPC-команд (выбор файла, конвертация, открытие папки, tray, окна)
  - 2 окна: main (360×640, frameless) + pet (128×128, transparent, always-on-top)
  - System tray с меню «Открыть» / «Выход»
  - Drag-and-drop `.penpot` → авто-конвертация через Python
  - Прогресс-репортинг через stdout-маркеры `[PROGRESS] N: message`
- **Panel Pet (PetManager)** — спрайтовый питомец в панели:
  - 6 анимаций (idle, walk, dash, sleep, hurt, roll)
  - Случайное брожение (wandering AI): 4-10 сек интервалы
  - Реакция на drag-over (бежит к курсору)
  - Синхронизация с прогресс-баром конвертации
- **Desktop Pet** — отдельное прозрачное окно на рабочем столе:
  - Самостоятельное брожение (random walk + физика)
  - Перетаскивание мышью (JS-based, без HTML5 Drag API)
  - Drag-and-drop .penpot прямо на котика → запуск конвертации
  - Анимации: idle, walk, roll
- **UI (Catppuccin Mocha)**
  - Кастомный titlebar с кнопками управления окном
  - Double-bezel карточка питомца с прогресс-баром
  - Drag-and-drop зона + файловая карточка
  - Моноширинная консоль логов
  - Settings drawer (питомец, desktop-режим, tray)
  - Success overlay с кнопками «Открыть папку» / «Конвертировать другой»
- **Спрайты** — 8 анимаций котика (idle, walk, dash, sleep, hurt, roll, jump, attack), 64×64px, прозрачный фон, палитра квантована из raw_spritesheet.jpg
- **`penpot2pptx.py`** — добавлен прогресс-репортинг (`[PROGRESS]` stdout-маркеры)

## 0.2.0 — 2026-07-14

### Переход на локальный конвертер

- **Плагин (Penpot Plugin) больше не используется.**
  - Причина: Penpot SES-песочница блокирует FileReader, Blob, DOM API, динамические импорты.
  - PPTX-генерация (`pptxgenjs`) несовместима с песочницей.
  - Вся логика перенесена в локальный Python-скрипт `penpot2pptx.py`.

### Добавлено

- **`penpot2pptx.py`** — локальный конвертер `.penpot` → `.pptx`
- Парсинг `.penpot` ZIP-архива: шейпы, фреймы, медиа-маппинги
- Масштабирование координат фрейма под размеры слайда (scale_x/y)
- Тексты с сохранением: fontFamily, fontSize, fontWeight, fontStyle, цвет, выравнивание
- Изображения: цепочка резолва `fillImage.id → media JSON → mediaId → objects/{id}.png`
- Цветные прямоугольники с заливкой и обводкой
- Встраивание кастомных шрифтов в PPTX:
  - Папка `fonts/` — пользователь кладёт `.ttf`/`.otf`
  - OOXML-обфускация: первые 32 байта открыты, остальное XOR с GUID
  - `[Content_Types].xml` — MIME-регистрация
  - `ppt/_rels/presentation.xml.rels` — font relationships с `TargetMode="Internal"`
- CORS-заголовки в Vite dev-сервере (для плагина)

### Изменено

- Vite-сборка разделена на UI (ESM) и плагин (IIFE)
- `index.html` — упрощён до `<script type="module">`
- `plugin.ts` — убраны импорты pptxgenjs/FileReader, только сбор JSON через Penpot API
- `main.ts` — логика генерации PPTX и скачивания перенесена сюда

### Исправлено

- CORS-ошибка при загрузке плагина (`Access-Control-Allow-Origin: *`)
- SES-ошибка `SES_IMPORT_REJECTED` (динамические импорты заменены на статические)
- Скачивание PPTX из iframe вместо песочницы (Blob + a.click())
- Резолв картинок через media-маппинг (а не напрямую fillImage.id)
- Переполнение слайда (scale_x/y вместо фиксированных px → inches)

---

## 0.1.0 — 2026-07-14 (не завершён, заброшен)

### Penpot Plugin (Vite + TypeScript + pptxgenjs)

- Скаффолдинг: Vite, TypeScript, `@penpot/plugin-types`, `pptxgenjs`
- UI: список фреймов с чекбоксами, кнопка Export
- `plugin.ts` — связь Penpot API и iframe
- `pptx-builder.ts` — ядро генерации PPTX (тексты + SVG)
- `svg-renderer.ts` — SVG-генерация с @font-face
- IIFE-сборка для SES-песочницы
- CORS-заголовки для dev-сервера
- Иконка плагина 56×56
- README и документация
