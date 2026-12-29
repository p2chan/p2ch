# p2ch — Пидвач

Имиджборда на Freenet. No servers. No masters. Only anons.

Живой сайт, ставить Freenet не нужно: https://web.freenet.org/v1/contract/web/4eaJHvng6nsKCeJMstGhZMBRCY1Se3JvgxnrhhzWvj2N/

- `contract/` — контракт на Rust. Один и тот же код хранит и доску (например, `b`), и каждый тред (`b/<id>`).
- `web/` — сайт и команды модератора.

## Локальный запуск

    freenet local --ws-api-port 7510 --config-dir C:/p2ch/.dev-node/config --data-dir C:/p2ch/.dev-node/data --log-dir C:/p2ch/.dev-node/logs
    cd web
    npm run build
    fdev -p 7510 website publish ./dist --key p2ch

Дальше обновлять через `fdev -p 7510 website update ./dist --key p2ch`.

## Доски

Список в `web/src/boards.ts`. Чтобы добавить доску: допишите строку, создайте доску на ноде, соберите и обновите сайт.

    npm run mod -- create
    npm run build

`id` не менять: от него зависит адрес доски. `title` менять можно. `about` — описание для стартовой страницы, если нужно длиннее `title`. `adult: true` включает предупреждение 18+.

## Модерация

Порт ноды задаёт `WS_API_PORT`, по умолчанию 7509 (живая сеть).

    npm run mod -- panel
    npm run mod -- rm b <номер треда>
    npm run mod -- rm b/<номер треда> <номер ответа>
    npm run mod -- cutoff b 2027-01-31

`panel` открывает на http://127.0.0.1:7520 ленту постов со всех досок с кнопками удаления. Она доступна только с этого компьютера и на сайт не попадает.

`rm` запрещает и пост, и такую же картинку. `cutoff` убирает всё старше даты.

## Ключи

Без копии этих файлов борду нельзя ни модерировать, ни обновлять:

- `~/.config/p2ch/moderator.key`
- `~/.config/p2ch/website-p2ch.toml` — копия ключа сайта; `fdev` читает его из `%APPDATA%\freenet\website-keys\p2ch.toml`

## Пересборка контракта

`node contract/build.mjs` кладёт новый `web/src/contract.wasm`. Любое изменение контракта меняет адреса доски и тредов: старые посты останутся по старому адресу. После запуска в живой сети не пересобирать без плана переноса.
