# Kotpenpot-X

Windows-приложение для локальной конвертации экспортов Penpot (`.penpot`) в PowerPoint (`.pptx`). Конвертер, интерфейс и питомец работают на компьютере пользователя: файлы никуда не загружаются.

## Для пользователя

Скачайте `*-setup.exe` из раздела **Releases** и запустите установщик. Python, Node.js и Rust для установленной программы не нужны.

В приложении можно выбрать `.penpot` файл или перетащить его в окно. Результат сохраняется рядом с исходным файлом.

## Возможности

- Конвертация фреймов Penpot в слайды PowerPoint.
- Сохранение текстов, цветов, изображений и базового позиционирования.
- Использование системных шрифтов PowerPoint, когда нужного шрифта нет на компьютере.
- Прогресс конвертации и журнал действий.
- Питомец на панели и на рабочем столе.
- Сворачивание в системный трей.

## Ограничения

- Поддерживается Windows 10/11 x64.
- SVG-шейпы и сложные трансформации могут быть упрощены при конвертации.
- Если нужного шрифта нет в сборке, PowerPoint использует системную замену.

## Сборка из исходников

Нужны Node.js 20+, Rust stable с Windows MSVC Build Tools и Python 3.11+.

```powershell
# Зависимости интерфейса
npm install

# Изолированное окружение для сборки встроенного Python-конвертера
python -m venv .build-env
.\.build-env\Scripts\python -m pip install -r requirements-build.txt

# Проверка фронтенда
npm run build

# Сборка NSIS-установщика
npm run app:build
```

Готовый установщик появится в `src-tauri/target/release/bundle/nsis/`.

### Сборка без накопления `target/`

Для обычной отладки очистить Rust-артефакты можно отдельно:

```powershell
npm run clean
```

Для release-сборки используйте следующую команду. Она копирует установщик в игнорируемую Git-папку `artifacts/`, записывает SHA-256 и только затем удаляет `src-tauri/target/`:

```powershell
npm run app:build:clean
```

## GitHub Actions

Workflow [build-windows.yml](.github/workflows/build-windows.yml) собирает Windows-установщик без вашего компьютера.

1. Создайте репозиторий на GitHub и отправьте в него исходники. Для полностью бесплатной сборки используйте публичный репозиторий.
2. В GitHub откройте **Actions** → **Build Windows installer** → **Run workflow** и нажмите **Run workflow** для первой ручной проверки.
3. После завершения откройте запуск workflow и скачайте `Kotpenpot-X-setup` в блоке **Artifacts**. Артефакт хранится 3 дня.
4. Каждый push в ветку `master` или `main` создаёт новый установщик-артефакт автоматически.
5. Для постоянной публикации установщика создайте и отправьте тег версии — workflow создаст GitHub Release и прикрепит к нему `.exe` и файл SHA-256:

```powershell
git tag v1.0.0
git push origin v1.0.0
```

В настройках репозитория Actions должны быть разрешены. Для создания Release workflow использует встроенный `GITHUB_TOKEN`; вручную создавать секрет не нужно.

## Структура

```text
kotpenpot-x/
├── penpot2pptx.py       # локальный конвертер
├── src/                 # интерфейс Vite/TypeScript
├── public/              # иконка и готовые спрайты питомца
├── src-tauri/           # Tauri/Rust и конфигурация установщика
├── scripts/             # сборка Python sidecar
└── requirements-build.txt
```

## Разработка

```powershell
npm run app:dev
```

## Лицензия

[MIT](LICENSE).
