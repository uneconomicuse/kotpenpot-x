<div align="center">
  <img src="./public/app-icon.png" width="148" alt="Kotpenpot-X — пиксельный кот" />

  <h1>Kotpenpot-X</h1>

  <p><strong>Penpot → PowerPoint. Локально, бережно к макету и с котом на рабочем столе.</strong></p>

  <p>
    <a href="https://github.com/uneconomicuse/kotpenpot-x/releases">Скачать установщик</a>
    ·
    <a href="#как-пользоваться">Как пользоваться</a>
    ·
    <a href="#для-разработки">Собрать из исходников</a>
  </p>

  <p>
    <a href="https://github.com/uneconomicuse/kotpenpot-x/actions/workflows/build-windows.yml"><img src="https://github.com/uneconomicuse/kotpenpot-x/actions/workflows/build-windows.yml/badge.svg" alt="Статус Windows-сборки" /></a>
    <img src="https://img.shields.io/badge/version-1.0.0-cba6f7?style=flat-square" alt="Версия 1.0.0" />
    <img src="https://img.shields.io/badge/Windows-10%2F11-0078D4?style=flat-square&logo=windows&logoColor=white" alt="Windows 10 и 11" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-a6e3a1?style=flat-square" alt="Лицензия MIT" /></a>
  </p>
</div>

<br />

> **Файлы остаются на вашем компьютере.** Kotpenpot-X открывает экспортированный `.penpot`, создаёт `.pptx` рядом с ним и не отправляет макет в облако.

## Что умеет

| Локальная конвертация | Питомец-компаньон | Удобная сборка |
| :--- | :--- | :--- |
| Фреймы Penpot становятся слайдами PowerPoint. Сохраняются тексты, изображения, цвета и базовое позиционирование. | Пиксельный кот живёт в панели приложения или на рабочем столе, реагирует на работу и умеет сворачиваться в трей. | Готовый `setup.exe` собирается локально или через GitHub Actions, без Python у конечного пользователя. |

## Установить

1. Откройте [Releases](https://github.com/uneconomicuse/kotpenpot-x/releases) и скачайте `Kotpenpot-X_*_x64-setup.exe`.
2. Запустите установщик Windows.
3. Откройте Kotpenpot-X из меню «Пуск».

Для установленной версии не нужны Python, Node.js или Rust.

## Как пользоваться

```text
Penpot → Export → .penpot file
                       ↓
      перетащите файл в Kotpenpot-X
                       ↓
           получите .pptx рядом с .penpot
```

1. В Penpot экспортируйте макет как `.penpot`.
2. Перетащите файл на окно приложения, на питомца или выберите его через диалог.
3. Дождитесь прогресса и откройте созданную презентацию.

### Что стоит знать

- Поддерживаются Windows 10/11 x64.
- Сложные SVG-шейпы и трансформации могут быть упрощены.
- Если в Windows нет нужного шрифта, PowerPoint подставит системный аналог.

## Для разработки

<details>
<summary><strong>Развернуть инструкции по локальной сборке</strong></summary>

<br />

Нужны Node.js 20+, Python 3.11+ и Rust stable с Windows MSVC Build Tools.

```powershell
npm install

python -m venv .build-env
.\.build-env\Scripts\python -m pip install -r requirements-build.txt

# Режим разработки
npm run app:dev

# Только фронтенд
npm run build

# NSIS-установщик
npm run app:build
```

Установщик появится в `src-tauri/target/release/bundle/nsis/`.

</details>

<details>
<summary><strong>Собрать и сразу очистить тяжёлый target</strong></summary>

<br />

```powershell
npm run app:build:clean
```

Команда сохраняет установщик и `SHA256SUMS.txt` в игнорируемой папке `artifacts/`, после чего удаляет `src-tauri/target/`. Для отдельной очистки используйте `npm run clean`.

</details>

## CI и релизы

[GitHub Actions](.github/workflows/build-windows.yml) собирает установщик при каждом push в `master` или `main` и хранит его как artifact 3 дня.

Чтобы опубликовать постоянный релиз с `.exe` и контрольной суммой, отправьте тег версии:

```powershell
git tag v1.0.0
git push origin v1.0.0
```

Если Release уже создан, откройте **Actions** → **Build Windows installer** → **Run workflow**, укажите `release_tag` (например, `v1.0.0`) и запустите workflow. Он пересоберёт установщик и прикрепит его к существующему релизу.

## На горизонте

- [Передать в Kotpenpot-X из Проводника Windows 11](docs/backlog/2026-07-17-windows-11-send-to-kotpenpot-x.md)
- Больше возможностей конвертации макетов Penpot.

## Проект внутри

```text
kotpenpot-x/
├── penpot2pptx.py       # конвертер .penpot → .pptx
├── src/                 # интерфейс Vite + TypeScript
├── public/              # иконка и спрайты питомца
├── src-tauri/           # Tauri/Rust и NSIS-конфигурация
└── scripts/             # сборка Python sidecar и cleanup release-артефактов
```

Полный список изменений — в [CHANGELOG.md](CHANGELOG.md). Лицензия проекта — [MIT](LICENSE).
