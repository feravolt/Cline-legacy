# Cline Legacy

Неофициальный Cline Desktop для **Windows 7 SP1, 8 и 8.1 x64** с русским интерфейсом. Целевой процессор — Intel Core 2 Duo P9700 (Penryn, SSE4.1). Основан на Cline Desktop 0.0.51.

[Релизы и установщик](https://github.com/feravolt/Cline-legacy/releases) · [Сборка](apps/examples/desktop-app/legacy/README.md) · [Патчи](patches/README.md)

- **Значок в трее** — крестик скрывает окно, щелчок по значку открывает его. Через меню можно включить автозапуск без окна или поставить пароль на открытие Cline. «Выход / Quit» завершает приложение.
- **ChatGPT Subscription (Codex)** — вход через браузер. Цветной индикатор рядом с кружком контекста показывает остаток общей квоты аккаунта и обновляется автоматически. По нажатию видны окна квоты и время сброса.
- **FreeLLM** — ERNIE 5.5 Flash Preview (1), Nemotron 3.5 Super VL (2) и Nemotron 3 Ultra 550B A55B (3) через Kilo Gateway, в порядке Intelligence Index. Аккаунт и ключ не нужны. Общий лимит — 200 запросов в час на IP, запросы обрабатываются в облаке.
- **Автокомпакт** — по умолчанию 90 000 токенов до компакта, лимит ввода 120 000, до 40 последних сообщений.
- **Команды агента** — выбор Windows PowerShell, PowerShell 7 или CMD в общих настройках Legacy.
- **Установка** для текущего пользователя, с опциональным ярлыком на рабочем столе. Профиль — `%APPDATA%\Cline Desktop Legacy`.

Windows 7 SP1, 8 и 8.1 — целевые ОС. Запуск предыдущей версии `0.0.51-legacy.4` подтверждён на Windows Embedded 8.1 x64 с Core 2 Duo P9700. Сведения о проверке нового установщика — в описании релиза.

## English

Unofficial Cline Desktop for Windows 7 SP1, 8 and 8.1 x64, targeting Intel Core 2 Duo Penryn. Includes Russian and English UI, ChatGPT Codex subscription limits, context compaction, three free cloud models, and an optional desktop shortcut. See the release for verification scope.

[Upstream Cline](https://github.com/cline/cline) · [Previous Ivy Bridge AVX1 branch](https://github.com/aktalascloud/cline-desktop-legacy/tree/avx1)
