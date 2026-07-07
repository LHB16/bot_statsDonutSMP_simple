require('dotenv').config();

const http = require('http');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const cheerio = require('cheerio');

const {
  Client,
  GatewayIntentBits,
  Partials,
  EmbedBuilder
} = require('discord.js');

// =============================
// Web server nhỏ cho Render
// =============================
const PORT = process.env.PORT || 3000;

http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      ok: true,
      service: 'statsdonutsmp',
      uptime: Math.round(process.uptime())
    }));
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Discord bot is running');
}).listen(PORT, () => {
  console.log(`Health server running on port ${PORT}`);
});

// =============================
// Discord client
// =============================
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.MessageContent
  ],
  partials: [
    Partials.Channel
  ]
});

// =============================
// Lưu dữ liệu theo dõi
// =============================
const DATA_FILE = path.join(__dirname, 'watches.json');

let watches = {};
let sessions = {};

function loadWatches() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      watches = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    }
  } catch (err) {
    console.error('Lỗi đọc watches.json:', err);
    watches = {};
  }
}

function saveWatches() {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(watches, null, 2));
  } catch (err) {
    console.error('Lỗi lưu watches.json:', err);
  }
}

loadWatches();

// =============================
// Lấy stats từ DonutStats
// =============================
async function getDonutStats(username) {
  const url = `https://donutstats.org/player.php?user=${encodeURIComponent(username)}`;

  const res = await axios.get(url, {
    timeout: 10000,
    headers: {
      'User-Agent': 'Mozilla/5.0 DonutStats Discord Bot'
    }
  });

  const $ = cheerio.load(res.data);

  const title = $('h1').text().replace(/\s+/g, ' ').trim();

  const status = $('span')
    .map((i, el) => $(el).text().trim())
    .get()
    .find(t => t.startsWith('ONLINE') || t.startsWith('OFFLINE')) || 'Unknown';

  const stats = {};

  $('.grid > div').each((i, card) => {
    const spans = $(card).find('span');

    const name = $(spans[0]).text().trim();
    const value = $(spans[1]).text().trim();

    if (name && value) {
      stats[name] = value;
    }
  });

  if (Object.keys(stats).length === 0) {
    throw new Error('Không tìm thấy stats. Có thể sai tên player hoặc web đổi giao diện.');
  }

  return {
    title: title || username,
    status,
    stats,
    url
  };
}

function createStatsEmbed(data) {
  const embed = new EmbedBuilder()
    .setTitle(data.title)
    .setURL(data.url)
    .setDescription(`Status: **${data.status}**`)
    .setColor(0x3b82f6)
    .setTimestamp();

  const keys = [
    'Money',
    'Shards',
    'Playtime',
    'Kills',
    'Deaths',
    'Blocks broken',
    'Blocks placed',
    'Earned /sell',
    'Spent /shop'
  ];

  for (const key of keys) {
    if (data.stats[key]) {
      embed.addFields({
        name: key,
        value: data.stats[key],
        inline: true
      });
    }
  }

  return embed;
}

async function sendStatsToUser(discordUserId) {
  const watch = watches[discordUserId];
  if (!watch) return;

  try {
    const user = await client.users.fetch(discordUserId);
    const data = await getDonutStats(watch.username);
    const embed = createStatsEmbed(data);

    await user.send({
      content: `📊 Cập nhật DonutStats cho **${watch.username}**`,
      embeds: [embed]
    });

    console.log(`Đã gửi stats cho ${discordUserId}: ${watch.username}`);
  } catch (err) {
    console.error(`Không gửi được stats cho ${discordUserId}:`, err.message);
  }
}

// =============================
// Menu DM
// =============================
function menuText() {
  return [
    '📌 **Donut Stats Bot**',
    '',
    'Lệnh dùng trong tin nhắn riêng:',
    '',
    '`theo dõi` - bật theo dõi player',
    '`status` - xem đang theo dõi ai',
    '`tắt` hoặc `stop` - tắt theo dõi',
    '`menu` - xem menu này',
    '',
    'Thời gian báo phải là bội số của 10 phút: `10`, `20`, `30`, `60`...'
  ].join('\n');
}

async function handleDM(message) {
  const userId = message.author.id;
  const text = message.content.trim();
  const lower = text.toLowerCase();

  // Tắt bất kỳ lúc nào
  if (
    lower === 'tắt' ||
    lower === 'tat' ||
    lower === 'stop' ||
    lower === 'hủy' ||
    lower === 'huy' ||
    lower === 'cancel'
  ) {
    delete sessions[userId];

    if (watches[userId]) {
      delete watches[userId];
      saveWatches();
      return message.reply('✅ Đã tắt theo dõi. Bot sẽ không báo định kỳ nữa.');
    }

    return message.reply('Bạn chưa bật theo dõi player nào.');
  }

  // Xem trạng thái
  if (lower === 'status' || lower === 'trạng thái' || lower === 'trang thai') {
    const watch = watches[userId];

    if (!watch) {
      return message.reply('Bạn chưa theo dõi player nào. Nhắn `theo dõi` để bắt đầu.');
    }

    const nextTime = new Date(watch.nextRunAt).toLocaleString('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh'
    });

    return message.reply(
      `Bạn đang theo dõi **${watch.username}** mỗi **${watch.intervalMinutes} phút**.\nLần báo tiếp theo dự kiến: **${nextTime}**.\nNhắn \`tắt\` để dừng.`
    );
  }

  // Mở menu
  if (
    lower === 'menu' ||
    lower === 'help' ||
    lower === 'hi' ||
    lower === 'hello' ||
    lower === 'start'
  ) {
    return message.reply(menuText());
  }

  // Bắt đầu theo dõi
  if (
    lower === 'theo dõi' ||
    lower === 'theo doi' ||
    lower === 'watch' ||
    lower === 'bat dau' ||
    lower === 'bắt đầu'
  ) {
    sessions[userId] = {
      step: 'ask_username'
    };

    return message.reply('Nhập tên player DonutSMP bạn muốn theo dõi. Ví dụ: `lhbinh001`');
  }

  // Đang hỏi username
  if (sessions[userId]?.step === 'ask_username') {
    const username = text.replace(/\s+/g, '');

    if (!username || username.length < 3) {
      return message.reply('Tên player không hợp lệ. Nhập lại tên player, ví dụ: `lhbinh001`');
    }

    sessions[userId] = {
      step: 'ask_interval',
      username
    };

    return message.reply(
      `Bạn muốn bot báo stats của **${username}** mỗi bao nhiêu phút?\nNhập bội số của 10, ví dụ: \`10\`, \`20\`, \`30\`, \`60\`.`
    );
  }

  // Đang hỏi interval
  if (sessions[userId]?.step === 'ask_interval') {
    const minutes = Number.parseInt(text, 10);

    if (!Number.isInteger(minutes) || minutes < 10 || minutes % 10 !== 0) {
      return message.reply('Thời gian phải là bội số của 10 phút. Ví dụ: `10`, `20`, `30`, `60`.');
    }

    const username = sessions[userId].username;

    watches[userId] = {
      username,
      intervalMinutes: minutes,
      nextRunAt: Date.now() + minutes * 60 * 1000
    };

    delete sessions[userId];
    saveWatches();

    await message.reply(
      `✅ Đã bật theo dõi **${username}** mỗi **${minutes} phút**.\nMình sẽ gửi dữ liệu hiện tại ngay bây giờ. Muốn tắt thì nhắn \`tắt\`.`
    );

    await sendStatsToUser(userId);
    return;
  }

  // Nếu không hiểu
  return message.reply('Mình chưa hiểu. Nhắn `menu` để xem lệnh.');
}

// =============================
// Message handler
// =============================
client.on('messageCreate', async (message) => {
  if (message.author.bot) return;

  // Tin nhắn riêng với bot
  if (!message.guild) {
    return handleDM(message);
  }

  // Trong server, dùng lệnh này để bot nhắn riêng bạn
  if (message.content === '!setup' || message.content === '!dm') {
    try {
      await message.author.send(menuText());
      return message.reply('✅ Mình đã nhắn riêng cho bạn. Kiểm tra DM nhé.');
    } catch (err) {
      return message.reply('❌ Không gửi DM được. Bạn cần bật nhận tin nhắn riêng từ server này.');
    }
  }

  // Test bot
  if (message.content === '!ping') {
    return message.reply('Pong!');
  }
});

// =============================
// Vòng lặp kiểm tra định kỳ
// =============================
setInterval(async () => {
  const now = Date.now();
  let changed = false;

  for (const userId of Object.keys(watches)) {
    const watch = watches[userId];

    if (now >= watch.nextRunAt) {
      await sendStatsToUser(userId);

      watch.nextRunAt = Date.now() + watch.intervalMinutes * 60 * 1000;
      changed = true;
    }
  }

  if (changed) {
    saveWatches();
  }
}, 60 * 1000);

// =============================
// Ready
// =============================
client.once('ready', () => {
  console.log(`Bot online: ${client.user.tag}`);
});

client.login(process.env.DISCORD_TOKEN);
