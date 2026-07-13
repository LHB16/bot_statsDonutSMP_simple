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
// Hàm helper parse & format money
// =============================
function parseMoney(moneyStr) {
  if (!moneyStr) return 0;
  const clean = moneyStr.replace(/[^0-9.-]/g, '');
  const val = parseFloat(clean);
  if (isNaN(val)) return 0;
  const upper = moneyStr.toUpperCase();
  if (upper.endsWith('K')) return val * 1000;
  if (upper.endsWith('M')) return val * 1000000;
  if (upper.endsWith('B')) return val * 1000000000;
  if (upper.endsWith('T')) return val * 1000000000000;
  if (upper.endsWith('Q')) return val * 1000000000000000;
  return val;
}

function formatMoney(value) {
  const isNegative = value < 0;
  const absVal = Math.abs(value);
  let formatted = '';
  if (absVal >= 1e15) {
    formatted = (absVal / 1e15).toFixed(2) + 'Q';
  } else if (absVal >= 1e12) {
    formatted = (absVal / 1e12).toFixed(2) + 'T';
  } else if (absVal >= 1e9) {
    formatted = (absVal / 1e9).toFixed(2) + 'B';
  } else if (absVal >= 1e6) {
    formatted = (absVal / 1e6).toFixed(2) + 'M';
  } else if (absVal >= 1e3) {
    formatted = (absVal / 1e3).toFixed(2) + 'K';
  } else {
    formatted = absVal.toFixed(2);
  }
  formatted = formatted.replace(/\.00(?=[KMBTQ]|$)/, '');
  return isNegative ? '-' + formatted : formatted;
}

function calculateMoneyPerHour(watch, currentMoneyStr) {
  const now = Date.now();
  const currentMoney = parseMoney(currentMoneyStr);
  
  if (!watch.history) {
    watch.history = [];
  }
  
  // Thêm dữ liệu hiện tại vào lịch sử
  watch.history.push({ timestamp: now, money: currentMoneyStr });
  
  // Lọc bỏ những bản ghi cũ hơn 2 giờ (7.200.000 ms)
  const twoHoursAgo = now - 2 * 60 * 60 * 1000;
  watch.history = watch.history.filter(h => h.timestamp >= twoHoursAgo);
  
  if (watch.history.length < 2) {
    return 'Đang tính...';
  }
  
  // Bản ghi cũ nhất trong danh sách (đã được lọc chỉ giữ lại tối đa 2 giờ)
  const oldestRecord = watch.history[0];
  const oldestMoney = parseMoney(oldestRecord.money);
  const timeDiffMs = now - oldestRecord.timestamp;
  
  // Đổi ra giờ
  const hours = timeDiffMs / (1000 * 60 * 60);
  
  // Tránh khoảng thời gian quá ngắn (ví dụ dưới 1 phút)
  if (hours < 0.016) {
    return 'Đang tính...';
  }
  
  const moneyDiff = currentMoney - oldestMoney;
  const rate = moneyDiff / hours;
  
  const sign = rate >= 0 ? '+' : '';
  return `${sign}${formatMoney(rate)}/h`;
}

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

  // Lấy tên người chơi thực tế từ h1 (loại bỏ rank/tag UNKNOWN nếu có)
  const h1Spans = $('h1 span');
  let playerName = username;
  if (h1Spans.length >= 2) {
    playerName = $(h1Spans[1]).text().trim();
  } else if (h1Spans.length === 1) {
    playerName = $(h1Spans[0]).text().trim();
  } else {
    const rawH1 = $('h1').text().replace(/\s+/g, ' ').trim();
    if (rawH1) {
      playerName = rawH1.replace(/^\[.*?\]/, '').trim();
    }
  }

  const status = $('span')
    .map((i, el) => $(el).text().trim())
    .get()
    .find(t => t.startsWith('ONLINE') || t.startsWith('OFFLINE')) || 'Unknown';

  const stats = {};
  let moneyIcon = 'https://cdn.jsdelivr.net/gh/InventivetalentDev/minecraft-assets@1.19.4/assets/minecraft/textures/item/gold_ingot.png';
  let shardsIcon = 'https://cdn.jsdelivr.net/gh/InventivetalentDev/minecraft-assets@1.19.4/assets/minecraft/textures/item/amethyst_shard.png';

  $('.grid > div').each((i, card) => {
    const spans = $(card).find('span');
    const name = $(spans[0]).text().trim();
    const value = $(spans[1]).text().trim();
    const img = $(card).find('img').attr('src');

    if (name && value) {
      stats[name] = value;
      if (name === 'Money' && img) moneyIcon = img;
      if (name === 'Shards' && img) shardsIcon = img;
    }
  });

  if (!stats['Money'] && !stats['Shards']) {
    throw new Error('Không tìm thấy stats. Có thể sai tên player hoặc web đổi giao diện.');
  }

  return {
    playerName,
    status,
    money: stats['Money'] || '0',
    shards: stats['Shards'] || '0',
    moneyIcon,
    shardsIcon,
    url
  };
}

function createStatsEmbed(data) {
  const isOnline = data.status.toUpperCase().includes('ONLINE');
  const color = isOnline ? 0x22c55e : 0xef4444; // Xanh lá nếu online, đỏ nếu offline
  const avatarUrl = `https://mc-heads.net/avatar/${encodeURIComponent(data.playerName)}/64`;

  const embed = new EmbedBuilder()
    .setTitle(`DonutSMP Stats - ${data.playerName}`)
    .setURL(data.url)
    .setThumbnail(avatarUrl)
    .setColor(color)
    .setDescription(`🟢 **Trạng thái:** **${data.status}**`)
    .addFields(
      { name: '🪙 Money (Tiền)', value: `**${data.money}**`, inline: true },
      { name: '🔮 Shards (Mảnh)', value: `**${data.shards}**`, inline: true },
      { name: '📈 Kiếm được /h', value: `**${data.moneyPerHour}**`, inline: true }
    )
    .setFooter({ 
      text: 'DonutStats Tracker • Icons: Gold Ingot & Amethyst Shard', 
      iconURL: data.moneyIcon 
    })
    .setTimestamp();

  return embed;
}

async function sendStatsToUser(discordUserId) {
  const watch = watches[discordUserId];
  if (!watch) return;

  try {
    const user = await client.users.fetch(discordUserId);
    const data = await getDonutStats(watch.username);
    
    // Tính toán số tiền kiếm được trên giờ và cập nhật lịch sử
    const moneyPerHour = calculateMoneyPerHour(watch, data.money);
    data.moneyPerHour = moneyPerHour;
    
    // Lưu lại watches.json ngay sau khi lịch sử thay đổi
    saveWatches();

    const embed = createStatsEmbed(data);

    await user.send({
      content: `📊 Cập nhật stats rút gọn cho **${data.playerName}**`,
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
