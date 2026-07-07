# statsDonutSMP

Discord bot theo doi DonutSMP stats va co health endpoint de chay tren Render.

## Chay local

```bash
npm install
npm start
```

Can file `.env`:

```env
DISCORD_TOKEN=your_discord_bot_token
```

## Deploy len Render

1. Day project len GitHub. Khong day `.env` va `node_modules`.
2. Tren Render, tao **New Web Service** tu repo GitHub nay.
3. Render co the doc `render.yaml` tu dong. Neu nhap tay:
   - Build command: `npm ci`
   - Start command: `npm start`
   - Health check path: `/health`
4. Them environment variable:
   - `DISCORD_TOKEN`: token bot Discord cua ban
   - `NODE_ENV`: `production`

Sau khi deploy, mo:

```text
https://YOUR-RENDER-SERVICE.onrender.com/health
```

Neu thay JSON co `"ok": true` la service dang song.

## Google Apps Script ping Render

1. Mo Google Apps Script.
2. Dan noi dung file `google-apps-script-ping.js`.
3. Doi `RENDER_URL` thanh URL Render cua ban, vi du:

```js
const RENDER_URL = 'https://statsdonutsmp.onrender.com/health';
```

4. Chay ham `createPingTrigger()` mot lan va cap quyen.
5. Trigger se tu dong ping moi 5 phut.
