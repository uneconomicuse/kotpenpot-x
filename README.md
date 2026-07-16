# Penpot → PPTX Converter

Локальный конвертер `.penpot` → `.pptx` с сохранением шрифтов, изображений, позиционирования и стилей.

Работает полностью локально — не требует Penpot, браузера или плагина.

> ⚠️ **Плагин (`src/plugin.ts`, `src/main.ts`) больше не используется** — Penpot SES-песочница слишком сильно ограничивает API (нет FileReader, Blob, DOM, динамических импортов). Вся логика перенесена в локальный Python-скрипт `penpot2pptx.py`.

## Возможности

- **Фреймы → Слайды** — каждый Board/Frame в Penpot становится отдельным слайдом
- **Шрифты** — автоматическое встраивание `.ttf`/`.otf` из папки `fonts/` в PPTX (OOXML-обфускация)
- **Изображения** — картинки из `.penpot` архива вставляются напрямую
- **Тексты** — fontFamily, fontSize, fontWeight, fontStyle, цвет, выравнивание
- **Позиционирование** — координаты масштабируются относительно размеров фрейма
- **Цветные блоки** — прямоугольники с заливкой и обводкой

## Требования

- Python 3.11+
- `python-pptx` — `pip install python-pptx`

## Быстрый старт

```bash
# Установка
pip install python-pptx

# Положи шрифты в папку fonts/ (если есть кастомные)
mkdir fonts
cp ~/Downloads/*.otf fonts/

# Экспорт .penpot в браузере: File → Export → .penpot file

# Конвертация
python penpot2pptx.py input.penpot output.pptx
```

## Как это работает

```
.penpot файл (ZIP)
  ├── manifest.json           # метаданные
  ├── files/{id}/pages/{id}/*.json   # шейпы (текст, rect, image, frame)
  ├── files/{id}/media/*.json        # медиа-маппинги (fillImage.id → mediaId)
  └── objects/*.png                  # бинарные изображения
         │
         ▼
   penpot2pptx.py
         │
         ├── 1. Парсинг ZIP: шейпы, фреймы, медиа
         ├── 2. Масштабирование: px → дюймы (scale_x/y)
         ├── 3. python-pptx: тексты с форматированием, картинки, заливки
         ├── 4. Встраивание шрифтов из fonts/:
         │      • .otf → .odttf (первые 32 байта открыты, остальное XOR c GUID)
         │      • [Content_Types].xml — MIME-регистрация
         │      • ppt/_rels/presentation.xml.rels — font relationships
         └── 5. Сохранение .pptx
```

## Структура шрифтов

Положи `.ttf`/`.otf` файлы в папку `fonts/` — скрипт автоматически встроит их в `.pptx` с OOXML-обфускацией.

Имена файлов не важны — скрипт матчит шрифты по полю `fontFamily` в Penpot-данных.

```
fonts/
├── Styrene A LC-Black.otf
├── Styrene A LC-Bold.otf
├── Styrene A LC-Medium.otf
├── Styrene A LC-Regular.otf
├── Styrene B LC-Black.otf
├── Styrene B LC-Bold.otf
├── Styrene B LC-Medium.otf
└── Styrene B LC-Regular.otf
```

Если какого-то шрифта нет в `fonts/` — PowerPoint использует системный fallback.

## Использование

```bash
python penpot2pptx.py input.penpot [output.pptx]
```

- `input.penpot` — файл, экспортированный из Penpot
- `output.pptx` — опционально, по умолчанию `input.pptx`

## Ограничения

- SVG-шейпы (path, boolean) конвертируются как цветные прямоугольники
- Группы (group) обрабатываются, но без трансформаций
- Компоненты (componentRoot) не становятся слайдами
- Скрытые элементы (hideInViewer) пропускаются
- Скругления (borderRadius) не поддерживаются python-pptx

## Технологии

- [python-pptx](https://python-pptx.readthedocs.io/) — генерация PPTX
- [Tauri v2](https://v2.tauri.app/) — десктоп-обёртка (Windows)
- Стандартная библиотека Python: `zipfile`, `json`, `uuid`
- OOXML font obfuscation: первые 32 байта открыты, остальное XOR с GUID

## Desktop App (Tauri v2)

```bash
# Установка
npm install

# Dev-режим (hot reload, запускает Python на бэкенде)
npm run app:dev

# Production-сборка (в src-tauri/target/release/)
npm run app:build
```

**Возможности десктоп-приложения:**

- Drag-and-drop `.penpot` файла или выбор через диалог
- Прогресс-репортинг в реальном времени (парсинг stdout маркеров Python)
- **Desktop-питомец** — котик, бегающий по экрану (Catppuccin-стиль, 6 анимаций)
- **Panel-питомец** — в панели приложения, реагирует на конвертацию
- **Tray** — сворачивание в системный трей, восстановление по клику
- Настройки: вкл/выкл питомца, desktop-режим, minimise-to-tray
- Консоль логов в интерфейсе

**Архитектура:**
```
index.html (Vite)
  └── src/main.ts (два режима: main / pet)
        ├── src/pet.ts — PetManager (спрайтовые анимации, wandering AI)
        └── @tauri-apps/api — invoke + listen

src-tauri/ (Rust)
  ├── lib.rs — 7 IPC-команд + tray setup
  ├── main.rs — entry point
  └── tauri.conf.json — 2 окна (main 360×640, pet 128×128)
```

## Структура проекта

```
penpot-pptx/
├── penpot2pptx.py          # ← основной конвертер
├── fonts/                  # шрифты (.ttf/.otf) для встраивания
├── src/                    # Tauri frontend (Vite + TypeScript)
│   ├── main.ts             # два режима: main dashboard + desktop pet
│   ├── pet.ts              # PetManager — спрайтовые анимации, wandering AI
│   ├── style.css           # Catppuccin Mocha
│   └── plugin.ts           # (legacy) Penpot plugin entry point
├── src-tauri/              # Rust backend (Tauri v2)
│   ├── src/lib.rs          # 7 IPC-команд + tray
│   ├── tauri.conf.json     # 2 окна, бандлинг Python-скрипта
│   └── Cargo.toml
├── public/                 # статика + спрайты котика
│   ├── sprites/            # raw_spritesheet.jpg + compile_sprites.py
│   └── cat-*.png           # финальные спрайты (64×64)
└── package.json
```

## Лицензия

MIT
