# Neon Arena

Онлайн-игра на WebSocket: игроки в одной комнате собирают кристаллы, счёт синхронизируется сервером 10 раз в секунду.

## Что внутри

- `server.js` — HTTP-сервер + WebSocket (`ws`), комнаты, тик 10 Гц, подбор кристаллов.
- `public/index.html` — клиент на canvas 2D.
- `Dockerfile` — образ для VPS.
- Никаких внешних баз и сервисов — всё в памяти процесса.

## Локальный запуск

```bash
npm install
npm start
```

Открой `http://localhost:3000`. Комната по умолчанию `lobby`; можно ввести любую — игроки с одинаковым названием комнаты попадают на одно поле.

Проверка живости: `GET /health` → `{"ok":true,"rooms":N}`.

## Деплой на VPS (постоянная работа)

Нужен любой VPS с Ubuntu 22.04+ (1 vCPU, 1 ГБ RAM достаточно) и свой домен.

### 1. Подготовка сервера

```bash
ssh root@IP_СЕРВЕРА
apt update && apt upgrade -y
apt install -y nodejs npm nginx certbot python3-certbot-nginx git
```

### 2. Код и зависимости

```bash
mkdir -p /opt/neon-arena && cd /opt/neon-arena
git clone https://github.com/ВАШ_ЛОГИН/neon-arena.git .
npm install --omit=dev
```

### 3. Автозапуск (systemd)

Файл `/etc/systemd/system/neon-arena.service`:

```ini
[Unit]
Description=Neon Arena
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/neon-arena
ExecStart=/usr/bin/node /opt/neon-arena/server.js
Environment=PORT=3000
Restart=always
RestartSec=3
User=www-data

[Install]
WantedBy=multi-user.target
```

```bash
systemctl daemon-reload
systemctl enable --now neon-arena
systemctl status neon-arena
```

`Restart=always` — сервер поднимется сам после падения или перезагрузки.

### 4. Nginx + домен

Файл `/etc/nginx/sites-available/neon-arena`:

```nginx
server {
    listen 80;
    server_name ВАШ_ДОМЕН;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 3600s;
    }
}
```

```bash
ln -s /etc/nginx/sites-available/neon-arena /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
certbot --nginx -d ВАШ_ДОМЕН
```

Строки `Upgrade`/`Connection` обязательны — без них WebSocket не поднимется.

### 5. DNS

У регистратора домена: `A`-запись на IP сервера. После распространения DNS (5–60 минут) игра открывается по `https://ВАШ_ДОМЕН`.

## Docker (альтернатива)

```bash
docker build -t neon-arena .
docker run -d --name neon-arena --restart=always -p 3000:3000 neon-arena
```

`--restart=always` даёт ту же автоподъёмность, что и systemd.

## Обновление

```bash
cd /opt/neon-arena && git pull && npm install --omit=dev && systemctl restart neon-arena
```
