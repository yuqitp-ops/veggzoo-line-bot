const express = require('express');
const axios = require('axios');
const { google } = require('googleapis');
const app = express();
app.use(express.json());

const CHANNEL_ACCESS_TOKEN = 'K3+LJHogXahamPbqJlxkJ5AdU2Wt3ffPrxFqKvlOjzphJU7ONze6jOM6+HJBFCzdmO7JcQD3NwHEySFq7kNB1JvsiHdiFDJ0LakKTfNdjCj1SyjZEDRz74AwqemxErACr/niKdR3BdMDHqwcgAOnMwdB04t89/1O/w1cDnyilFU=';
const OWNER_LINE_ID = 'U395eb50e0c0b7fea4479b360e536bcd9';
const SHEET_ID = '1zrLnIxwuHK-qL3p9fTd3hW0BHGYB8GGcvOVZ7JZjTxU';
const SHEET_TAB = '2027春節';

const PRODUCT = {
  name: '三羊開泰綜合禮盒',
  desc: '經典原味布列塔尼*3顆、可可微醺布列塔尼*3顆（每顆38g）、曲奇餅乾170g（厚抹茶／紅烏龍二選一）',
  originalPrice: 777,   // 1/21 起
  earlyPrice: 699,      // 1/20 前（9折）
  comboQty: 6,
  comboEarly: 3960,     // 1/20 前 6盒（每盒 660，85折）
  comboRegular: 4194,   // 1/21 起 6盒（每盒 699，9折）
  bulkUnit: 14,
  bulkEarly: 622,       // 1/20 前（原價8折）
  bulkRegular: 660,     // 1/21 起（原價85折）
  cvsMaxBoxes: 6,       // 超商一件最多 6 盒
  cvsFreeThreshold: 2027,
  cvsFee: 65,
  homeFreeThreshold: 4000,
  homeFee: 200,
  catShipPerBox: 210,   // 黑貓運費自付（估）
  catCodFee: 90         // 代收手續費／箱
};

const CHINESE_NUM = {
  '一': 1, '二': 2, '三': 3, '四': 4, '五': 5,
  '六': 6, '七': 7, '八': 8, '九': 9, '十': 10,
  '十一': 11, '十二': 12, '十三': 13, '十四': 14,
  '十五': 15, '二十': 20, '二十八': 28, '四十二': 42
};

// 1/20（含）前為早鳥
function isEarlyBird() {
  const now = new Date(new Date().toLocaleString('en', { timeZone: 'Asia/Taipei' }));
  const y = now.getFullYear(), m = now.getMonth() + 1, d = now.getDate();
  if (y < 2027) return true;
  if (y > 2027) return false;
  return m === 1 && d <= 20;
}

function toNum(str) {
  const n = parseInt(str);
  if (!isNaN(n)) return n;
  return CHINESE_NUM[str] || 0;
}

function parseQuantity(text) {
  const t = text.trim();

  const boxMatch = t.match(/^(\d+|[一二三四五六七八九十]+(?:[一二三四五六七八九]+)?)\s*箱$/);
  if (boxMatch) {
    const n = toNum(boxMatch[1]);
    if (n > 0) return { qty: n * PRODUCT.bulkUnit, boxes: n, isBulk: true };
  }

  const unitMatch = t.match(/^(\d+|[一二三四五六七八九十]+(?:[一二三四五六七八九]+)?)\s*盒$/);
  if (unitMatch) {
    const n = toNum(unitMatch[1]);
    if (n > 0) {
      const isBulk = n >= PRODUCT.bulkUnit && n % PRODUCT.bulkUnit === 0;
      return { qty: n, boxes: isBulk ? n / PRODUCT.bulkUnit : null, isBulk };
    }
  }

  return null;
}

function calcShipping(subtotal, qty) {
  const cvs = qty > PRODUCT.cvsMaxBoxes
    ? `超商不可（7盒以上限宅配）`
    : subtotal >= PRODUCT.cvsFreeThreshold ? '超商免運 🎉' : `超商 $${PRODUCT.cvsFee}`;
  const home = subtotal >= PRODUCT.homeFreeThreshold ? '宅配免運 🎉' : `宅配 $${PRODUCT.homeFee}`;
  return { cvs, home };
}

// 中華郵政大宗運費
function calcPostShipping(boxes) {
  if (boxes >= 3) return 0;
  if (boxes === 2) return 200;
  return 150;
}

function buildGeneralQuote(qty) {
  const early = PRODUCT.earlyPrice;
  const reg = PRODUCT.originalPrice;
  let priceBlock, hint = '', subtotal;

  if (qty === PRODUCT.comboQty) {
    subtotal = PRODUCT.comboEarly;
    priceBlock =
      `🎁 6盒特惠組\n` +
      `・1/20前：$${PRODUCT.comboEarly}（每盒 $${PRODUCT.comboEarly / 6}）\n` +
      `・1/21起：$${PRODUCT.comboRegular}（每盒 $${PRODUCT.comboRegular / 6}）`;
  } else {
    subtotal = early * qty;
    priceBlock =
      `・1/20前早鳥 $${early}/盒　→ $${early * qty}\n` +
      `・1/21起原價 $${reg}/盒　→ $${reg * qty}`;
    if (qty < PRODUCT.comboQty) {
      hint = `\n💡 湊滿6盒特惠 $${PRODUCT.comboEarly}（1/20前，每盒 $${PRODUCT.comboEarly / 6}）更划算`;
    }
  }

  const { cvs, home } = calcShipping(subtotal, qty);

  return `🧧 2027新春禮盒報價\n${PRODUCT.name}\n─────────────\n數量：${qty} 盒\n\n${priceBlock}\n─────────────\n運費：${cvs} ／ ${home}\n（超商滿$${PRODUCT.cvsFreeThreshold}免運／宅配滿$${PRODUCT.homeFreeThreshold}免運）${hint}\n─────────────\n📦 1/20 起依訂單順序陸續出貨\n後續由我們專人為您服務 🙏`;
}

function buildBulkQuote(qty, boxes) {
  const e = PRODUCT.bulkEarly, r = PRODUCT.bulkRegular;
  const subE = e * qty, subR = r * qty;
  const ship = calcPostShipping(boxes);
  const shipText = ship === 0 ? '免運 🎉' : `$${ship}`;

  return `🧧 2027新春大宗採購報價\n${PRODUCT.name}\n─────────────\n` +
    `數量：${boxes} 箱（${qty} 盒）\n\n` +
    `・1/20前：$${e}/盒　→ 小計 $${subE}\n` +
    `・1/21起：$${r}/盒　→ 小計 $${subR}\n` +
    `─────────────\n` +
    `🚚 配送二選一\n\n` +
    `Ａ 中華郵政（先匯款後出貨）\n` +
    `　運費：${shipText}\n` +
    `　1/20前合計 $${subE + ship}／1/21起 $${subR + ship}\n` +
    `　※ 需刷卡請告知，另開官網連結\n\n` +
    `Ｂ 黑貓宅配（可貨到付款）\n` +
    `　運費自付約 $${PRODUCT.catShipPerBox}/箱\n` +
    `　代收手續費 $${PRODUCT.catCodFee}/箱\n` +
    `　1/20前代收 $${subE + PRODUCT.catCodFee * boxes}／1/21起 $${subR + PRODUCT.catCodFee * boxes}\n` +
    `─────────────\n` +
    `📦 1/20 起依訂單順序陸續出貨\n後續由專人與您確認細節 🙏`;
}

async function appendToSheet(row) {
  try {
    const credentials = JSON.parse(process.env.GOOGLE_CREDENTIALS);
    const auth = new google.auth.GoogleAuth({ credentials, scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
    const sheets = google.sheets({ version: 'v4', auth });
    await sheets.spreadsheets.values.append({
      spreadsheetId: SHEET_ID,
      range: `${SHEET_TAB}!A:I`,
      valueInputOption: 'USER_ENTERED',
      resource: { values: [row] }
    });
  } catch (err) {
    console.error('❌ Sheet 寫入失敗：', err.message);
  }
}

async function lineReply(replyToken, text) {
  await axios.post('https://api.line.me/v2/bot/message/reply',
    { replyToken, messages: [{ type: 'text', text }] },
    { headers: { 'Authorization': `Bearer ${CHANNEL_ACCESS_TOKEN}` } }
  );
}

async function lineReplyMulti(replyToken, texts) {
  await axios.post('https://api.line.me/v2/bot/message/reply',
    { replyToken, messages: texts.map(text => ({ type: 'text', text })) },
    { headers: { 'Authorization': `Bearer ${CHANNEL_ACCESS_TOKEN}` } }
  );
}

async function lineReplyWithButtons(replyToken, text, buttons) {
  await axios.post('https://api.line.me/v2/bot/message/reply',
    {
      replyToken,
      messages: [{
        type: 'text',
        text,
        quickReply: {
          items: buttons.map(({ label, value }) => ({
            type: 'action',
            action: { type: 'message', label, text: value }
          }))
        }
      }]
    },
    { headers: { 'Authorization': `Bearer ${CHANNEL_ACCESS_TOKEN}` } }
  );
}

async function linePush(to, text) {
  await axios.post('https://api.line.me/v2/bot/message/push',
    { to, messages: [{ type: 'text', text }] },
    { headers: { 'Authorization': `Bearer ${CHANNEL_ACCESS_TOKEN}` } }
  );
}

// ── 狀態管理 ──────────────────────────────────────
const sessions = new Map();
const getSession = userId => sessions.get(userId) || null;
const setSession = (userId, data) => sessions.set(userId, data);

const CONFIRM_WORDS = /^(確認|對|會|是|yes)$/i;
const CONFIRM_QUESTION = `確認訂單嗎？\n（回覆：確認 ／ 對 ／ 會 ／ 是 ／ Yes）\n\n如需更改數量，請輸入：重新訂購`;

const DELIVERY_BUTTONS = [
  { label: `超商（限6盒內）$${PRODUCT.cvsFee}`, value: '超商' },
  { label: `宅配黑貓 $${PRODUCT.homeFee}`, value: '宅配' }
];

const BULK_DELIVERY_BUTTONS = [
  { label: 'Ａ 郵政（先匯款）', value: 'A郵政' },
  { label: 'Ｂ 黑貓（可貨到付款）', value: 'B黑貓' }
];

function deliveryPrompt(isBulk) {
  return isBulk
    ? '請選擇配送方式 🚚（請輸入 A 或 B）\n\nＡ 中華郵政（先匯款後出貨）\nＢ 黑貓宅配（可貨到付款）\n\n點選下方按鈕👇'
    : '請選擇配送方式 🚚（請輸入超商 或 宅配）\n\n⚠️ 超商一件限 6 盒，7盒以上請選宅配\n\n點選下方按鈕👇';
}

// CONFIRM：等客人確認
async function stepConfirm(text, userId, replyToken, session) {
  const parsed = parseQuantity(text);
  if (parsed) {
    const { qty, boxes, isBulk } = parsed;
    const msg = isBulk ? buildBulkQuote(qty, boxes) : buildGeneralQuote(qty);
    setSession(userId, { state: 'CONFIRM', qty, boxes, isBulk });
    await lineReplyMulti(replyToken, [msg, CONFIRM_QUESTION]);
    return;
  }
  if (!CONFIRM_WORDS.test(text)) return;
  setSession(userId, { ...session, state: 'DELIVERY' });
  await lineReplyWithButtons(replyToken, deliveryPrompt(session.isBulk),
    session.isBulk ? BULK_DELIVERY_BUTTONS : DELIVERY_BUTTONS);
}

// DELIVERY：選配送方式
async function stepDelivery(text, userId, replyToken, session) {
  let deliveryType, payNote;

  if (session.isBulk) {
    if (/^A/i.test(text) || text.includes('郵政')) {
      deliveryType = '中華郵政'; payNote = '先匯款後出貨';
    } else if (/^B/i.test(text) || text.includes('黑貓')) {
      deliveryType = '黑貓宅配'; payNote = '可貨到付款（代收手續費 $90/箱）';
    } else {
      await lineReplyWithButtons(replyToken, deliveryPrompt(true), BULK_DELIVERY_BUTTONS);
      return;
    }
  } else {
    if (text.includes('超商')) {
      if (session.qty > PRODUCT.cvsMaxBoxes) {
        await lineReplyWithButtons(replyToken,
          `⚠️ 超商一件限 ${PRODUCT.cvsMaxBoxes} 盒，您訂購 ${session.qty} 盒需改用宅配 😊`,
          DELIVERY_BUTTONS);
        return;
      }
      deliveryType = '超商'; payNote = '滿$2,000可取貨付款';
    } else if (text.includes('宅配')) {
      deliveryType = '宅配'; payNote = '滿$2,000可貨到付款';
    } else {
      await lineReplyWithButtons(replyToken, deliveryPrompt(false), DELIVERY_BUTTONS);
      return;
    }
  }

  setSession(userId, { ...session, state: 'INFO', deliveryType, payNote });

  const cookieLine = session.isBulk
    ? '曲奇口味：（厚抹茶／紅烏龍，請註明各幾盒）'
    : '曲奇口味：（厚抹茶 或 紅烏龍）';

  const prompt = deliveryType === '超商'
    ? `配送：超商 ✅\n\n超商資訊\n─────────────\n姓名：\n電話：\n超商店名：（請註明全家或 7-11）\n門市名稱：\n${cookieLine}`
    : `配送：${deliveryType} ✅\n（${payNote}）\n\n收件資訊\n─────────────\n姓名：\n電話：\n住址：\n${cookieLine}`;

  await lineReply(replyToken, prompt);
}

// INFO：收資料 → 寫入 Sheet
async function stepInfo(text, userId, replyToken, session) {
  const info = {};
  for (const line of text.split('\n')) {
    const t = line.trim();
    const val = t.replace(/.*[：:]\s*/, '').trim();
    if (/姓名/.test(t))            info.name = val;
    if (/電話/.test(t))            info.phone = val;
    if (/超商店名/.test(t))        info.store = val;
    if (/門市名稱|門市代號/.test(t)) info.branch = val;
    if (/住址|地址/.test(t))       info.address = val;
    if (/曲奇|口味/.test(t))       info.cookie = val;
  }

  const isCvs = session.deliveryType === '超商';
  const location = isCvs
    ? `${info.store || ''} ${info.branch || ''}`.trim()
    : (info.address || '');

  const missing = [];
  if (!info.name)   missing.push('姓名');
  if (!info.phone)  missing.push('電話');
  if (!location)    missing.push(isCvs ? '超商店名＋門市名稱' : '住址');
  if (!info.cookie) missing.push('曲奇口味（厚抹茶／紅烏龍）');

  if (missing.length > 0) {
    await lineReply(replyToken, `以下欄位未填，請補充 😊\n\n${missing.map(m => `• ${m}`).join('\n')}`);
    return;
  }

  const { qty, boxes, isBulk, deliveryType, payNote } = session;
  const time = new Date().toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' });
  const qtyText = isBulk ? `${boxes}箱（${qty}盒）` : `${qty}盒`;

  await appendToSheet([
    time, isBulk ? '大宗' : '一般', qtyText,
    deliveryType, payNote || '',
    info.name, info.phone, location, info.cookie
  ]);

  await linePush(OWNER_LINE_ID,
    `🔔 新訂單！請確認金額\n━━━━━━━━━━━━\n` +
    `數量：${qtyText}\n配送：${deliveryType}\n付款：${payNote || '—'}\n` +
    `曲奇：${info.cookie}\n` +
    `收件：${info.name}　${info.phone}\n地址/門市：${location}\n━━━━━━━━━━━━\n` +
    `⚠️ 請確認最終金額（含運費）後聯繫客人`
  );

  await lineReply(replyToken,
    `✅ 訂單已收到！\n\n數量：${qtyText}\n配送：${deliveryType}\n曲奇口味：${info.cookie}\n收件人：${info.name}\n\n` +
    `📦 1/20 起依訂單順序陸續出貨\n我們將確認最終金額（含運費）後與您聯繫 🙏`
  );

  sessions.delete(userId);
}

// ── Webhook ───────────────────────────────────────
app.get('/', (req, res) => res.send('vEGGzoo 2027 CNY Bot is running!'));

app.post('/webhook', async (req, res) => {
  res.sendStatus(200);
  const events = req.body.events || [];
  for (const event of events) {
    if (event.type !== 'message' || event.message.type !== 'text') continue;
    const text = event.message.text.trim();
    const userId = event.source.userId;
    const replyToken = event.replyToken;

    try {
      // 重新訂購：任何狀態都能觸發
      if (text === '重新訂購') {
        sessions.delete(userId);
        await lineReply(replyToken, '已重置！請告訴我們您需要的數量（例如：4盒、2箱）😊');
        continue;
      }

      // 改量：含「改 N盒/N箱」時重新報價
      const changeMatch = text.match(/(?:改|更新數量為)\s*(\d+|[一二三四五六七八九十]+)\s*(盒|箱)/);
      if (changeMatch) {
        const n = toNum(changeMatch[1]);
        const unit = changeMatch[2];
        if (n > 0) {
          let p;
          if (unit === '箱') {
            p = { qty: n * PRODUCT.bulkUnit, boxes: n, isBulk: true };
          } else {
            const isBulk = n >= PRODUCT.bulkUnit && n % PRODUCT.bulkUnit === 0;
            p = { qty: n, boxes: isBulk ? n / PRODUCT.bulkUnit : null, isBulk };
          }
          const msg = p.isBulk ? buildBulkQuote(p.qty, p.boxes) : buildGeneralQuote(p.qty);
          setSession(userId, { state: 'CONFIRM', ...p });
          await lineReplyMulti(replyToken, [msg, CONFIRM_QUESTION]);
          continue;
        }
      }

      const session = getSession(userId);
      if (session?.state === 'CONFIRM')  { await stepConfirm(text, userId, replyToken, session); continue; }
      if (session?.state === 'DELIVERY') { await stepDelivery(text, userId, replyToken, session); continue; }
      if (session?.state === 'INFO')     { await stepInfo(text, userId, replyToken, session); continue; }

      // 預設：解析數量 → 報價 + 問確認
      const parsed = parseQuantity(text);
      if (!parsed) continue;

      const { qty, boxes, isBulk } = parsed;
      const msg = isBulk ? buildBulkQuote(qty, boxes) : buildGeneralQuote(qty);
      setSession(userId, { state: 'CONFIRM', qty, boxes, isBulk });

      await lineReplyMulti(replyToken, [msg, CONFIRM_QUESTION]);
      await linePush(OWNER_LINE_ID, `🔔 自動報價\n${isBulk ? `${boxes}箱（${qty}盒）` : `${qty}盒`}\n已發送給客人`);

    } catch (e) { console.error(e); }
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Bot running on port ${PORT}`));
