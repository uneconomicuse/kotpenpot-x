# Penpot → PPTX Export Plugin

Экспорт выделенных фреймов (boards) из Penpot в PowerPoint (.pptx)
с сохранением шрифтов, стилей, цветов и изображений.

## Возможности

- **Фреймы → Слайды** — каждый Board в Penpot становится отдельным слайдом
- **Тексты с сохранением шрифтов** — fontFamily, fontSize, fontWeight, fontStyle, цвет
- **Графика как изображения** — SVG-экспорт через Penpot API с встроенными @font-face
- **Выбор слайдов** — UI с чекбоксами, можно выбрать не все фреймы
- **Скачивание .pptx** — файл генерируется прямо в браузере (не нужен сервер)

## Установка

### 1. Клонировать и установить

```bash
git clone <repo-url> penpot-pptx
cd penpot-pptx
npm install
```

### 2. Запустить локально

```bash
npm run build    # Собрать плагин
npm run preview  # Запустить на http://localhost:4400
```

### 3. Загрузить в Penpot

1. Откройте Penpot → любой проект
2. Нажмите `Ctrl + Alt + P` → Plugin Manager
3. Вставьте URL: `http://localhost:4400/manifest.json`
4. Нажмите «Install»

### 4. Использование

1. Откройте плагин из панели инструментов или меню Plugins
2. Нажмите «Refresh» чтобы загрузить список фреймов
3. Отметьте нужные фреймы и нажмите «Export to PPTX»
4. Файл скачается автоматически

## Технологии

- [Vite](https://vitejs.dev/) — сборка
- [TypeScript](https://www.typescriptlang.org/) — типизация
- [Penpot Plugin API](https://help.penpot.app/plugins/) — `@penpot/plugin-types`, `@penpot/plugin-styles`
- [PptxGenJS](https://gitbrent.github.io/PptxGenJS/) — генерация PPTX в браузере

## Структура

```
src/
├── plugin.ts          # Penpot API entry point
├── main.ts            # UI logic (frame list, buttons)
├── style.css          # Penpot-themed styles
├── pptx-builder.ts    # Core PPTX generation
└── svg-renderer.ts    # SVG markup + font-face injection
public/
├── manifest.json      # Penpot plugin manifest v2
└── icon.png           # Plugin icon 56×56
```

## Лицензия

MIT
