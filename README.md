# MagiTrickle Domain Helper

Chrome/Chromium расширение для добавления доменов текущей вкладки в MagiTrickle.

## Что делает

- собирает домены, к которым обращается текущая вкладка;
- сворачивает поддомены до namespace-вида: `a.example.com`, `b.example.com` → `example.com`;
- запрашивает из MagiTrickle список интерфейсов;
- позволяет выбрать интерфейс;
- создаёт группу `extension`, если её нет;
- добавляет выбранные домены как `namespace`;
- вызывает сохранение конфигурации MT.

## Установка

1. Открой `chrome://extensions`.
2. Включи "Режим разработчика".
3. Нажми "Загрузить распакованное расширение".
4. Выбери папку `magitrickle-chrome-extension`.

## Настройка

В настройках расширения укажи:

- адрес MT, по умолчанию `http://192.168.1.1:8080`;
- API prefix, по умолчанию `/api/v1`;
- имя группы, по умолчанию `extension`;
- интерфейс, полученный из MT.

## Важно

В коде заложены endpoint'ы актуального REST API вида:

- `GET /api/v1/system/interfaces`
- `GET /api/v1/groups`
- `POST /api/v1/groups`
- `GET /api/v1/groups/{groupID}/rules`
- `POST /api/v1/groups/{groupID}/rules`
- `POST /api/v1/system/config/save`

Если в твоей сборке MT endpoint отличается, правится только файл `mt-api.js`.
## Нормализация доменов

Расширение использует локальную копию официального Public Suffix List (`public_suffix_list.dat`) из `https://publicsuffix.org/list/public_suffix_list.dat`.
Это нужно, чтобы корректно сворачивать хосты до namespace-домена по ICANN-секции PSL:

- `a.b.example.com` → `example.com`
- `news.bbc.co.uk` → `bbc.co.uk`
- `user.github.io` → `github.io`

PRIVATE-секция PSL намеренно не применяется, потому что для MT нужен широкий namespace, а не браузерная граница cookie/security.
