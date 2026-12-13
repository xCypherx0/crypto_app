# Запуск на VPS

Пример для Ubuntu 24.04, Python 3.12 и PostgreSQL 16. Установка на VPS не выполнялась. Сервис рассчитан на одного пользователя. Для удаленного доступа используйте SSH-туннель. Порт приложения и PostgreSQL оставьте закрытыми для внешней сети.

## 1. Подготовка

Выполните из учетной записи с sudo. Пример предполагает новую установку. Существующую роль или базу с тем же именем не перезаписывайте.

```bash
sudo apt update
sudo apt install git python3-venv postgresql
sudo adduser --system --group --home /srv/macrobtc macrobtc
sudo -u postgres createuser macrobtc
sudo -u postgres createdb -O macrobtc macrobtc
git clone https://github.com/xCypherx0/crypto_app.git
sudo cp -r crypto_app /srv/macrobtc/app
cd /srv/macrobtc/app
sudo python3 -m venv .venv
sudo .venv/bin/python -m pip install -r requirements.txt
sudo install -d -o macrobtc -g macrobtc -m 700 .local
sudo install -o root -g macrobtc -m 640 /dev/null .env
sudoedit .env
```

Для закрытого репозитория клонируйте под своим аккаунтом с доступом. Не добавляйте токен в URL. В файл .env запишите

```dotenv
DATABASE_URL=postgresql:///macrobtc
ENABLE_OPENAI=0
LIVE_PRICE=1
AUTO_REFRESH=1
DAILY_REPORT=1
```

Локальное подключение через Unix-сокет предполагает стандартный peer для одноименной роли. Если нужен GLI, перенесите доверенный каталог модели и укажите GLI_MODEL_DIR либо задайте GLI_JSON_PATH для обновляемого файла. Без них будет доступен архивный GLI, прочие источники продолжат работать.

## 2. Служба

Создайте /etc/systemd/system/macrobtc.service со следующим содержимым.

```ini
[Unit]
Description=MacroBTC
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
User=macrobtc
Group=macrobtc
WorkingDirectory=/srv/macrobtc/app
ExecStart=/srv/macrobtc/app/.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
Restart=on-failure
RestartSec=10
NoNewPrivileges=true
PrivateTmp=true
UMask=0077

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now macrobtc
sudo systemctl status macrobtc
curl http://127.0.0.1:8000/api/status
sudo journalctl -u macrobtc -n 40
```

С компьютера откройте туннель, подставив логин и адрес сервера.

```bash
ssh -N -L 18000:127.0.0.1:8000 login@server
```

Откройте http://127.0.0.1:18000. После нового развертывания загружается стартовый архив. Для переноса личной истории используйте pg_dump и pg_restore в отдельную пустую базу до первого запуска. Убедитесь, что резервная копия хранится вне репозитория и недоступна другим пользователям.
