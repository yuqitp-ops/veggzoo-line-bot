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
  expiry: '2027/03/11',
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
  homeFee: 150        // 中華郵政一律收 $150，無免運門檻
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

const $ = n => '$' + n.toLocaleString('en-US');

// 中華郵政大宗運費
function calcPostShipping(boxes) {
  if (boxes >= 3) return 0;
  if (boxes === 2) return 200;
  return 150;
}

function buildGeneralQuote(qty) {
  const early = isEarlyBird();
  const isCombo = qty === PRODUCT.comboQty;

  let headLine, subLine, subtotal;

  if (isCombo) {
    subtotal = early ? PRODUCT.comboEarly : PRODUCT.comboRegular;
    headLine = `🎁 6盒特惠組　${$(subtotal)}`;
    subLine = early
      ? `每盒 ${$(subtotal / 6)}（1/21起 ${$(PRODUCT.comboRegular)}）`
      : `每盒 ${$(subtotal / 6)}`;
  } else {
    const price = early ? PRODUCT.earlyPrice : PRODUCT.originalPrice;
    subtotal = price * qty;
    headLine = `${qty} 盒 × ${$(price)}　=　${$(subtotal)}`;
    subLine = early ? `早鳥9折（1/21起 ${$(PRODUCT.originalPrice)}/盒）` : '';
  }

  // 運費 + 合計
  const ship = [];
  if (qty <= PRODUCT.cvsMaxBoxes) {
    const fee = subtotal >= PRODUCT.cvsFreeThreshold ? 0 : PRODUCT.cvsFee;
    ship.push(`🏪 超商 ${fee === 0 ? '免運' : $(fee)}　合計 ${$(subtotal + fee)}`);
  } else {
    ship.push(`🏪 超商不可（限6盒內）`);
  }
  ship.push(`📮 郵政 ${$(PRODUCT.homeFee)}　合計 ${$(subtotal + PRODUCT.homeFee)}`);

  let hint = '';
  if (!isCombo && qty < PRODUCT.comboQty) {
    const c = early ? PRODUCT.comboEarly : PRODUCT.comboRegular;
    hint = `\n\n💡 湊6盒特惠 ${$(c)}（每盒 ${$(c / 6)}）`;
  } else if (qty > PRODUCT.bulkUnit) {
    // 超過 14 盒 → 建議轉大宗
    const U = PRODUCT.bulkUnit;
    const bPrice = early ? PRODUCT.bulkEarly : PRODUCT.bulkRegular;
    const lo = Math.floor(qty / U), hi = Math.ceil(qty / U);
    const t = b => $(bPrice * b * U + calcPostShipping(b));
    const opts = lo === hi ? [lo] : [lo, hi];
    hint = `\n\n💡 14盒以上可轉大宗，每盒 ${$(bPrice)} 更划算\n` +
      `　 ${opts.map(b => `${b}箱(${b * U}盒) ${t(b)}`).join(' ／ ')}\n` +
      `　 需要請輸入「${opts.map(b => `${b}箱`).join('」或「')}」`;
  }

  return `🧧 2027新春禮盒報價\n${PRODUCT.name}\n─────────────\n` +
    headLine + (subLine ? `\n${subLine}` : '') + `\n\n` +
    ship.join('\n') + hint +
    `\n─────────────\n效期 ${PRODUCT.expiry}｜1/20 起陸續出貨`;
}

function buildBulkQuote(qty, boxes) {
  const early = isEarlyBird();
  const price = early ? PRODUCT.bulkEarly : PRODUCT.bulkRegular;
  const subtotal = price * qty;
  const ship = calcPostShipping(boxes);
  const shipText = ship === 0 ? '免運' : $(ship);

  const futureLine = early
    ? `\n（1/21起 ${$(PRODUCT.bulkRegular)}/盒，合計 ${$(PRODUCT.bulkRegular * qty + ship)}）`
    : '';

  return `🧧 2027新春大宗報價\n${PRODUCT.name}\n─────────────\n` +
    `${boxes} 箱（${qty} 盒）× ${$(price)}　=　${$(subtotal)}\n` +
    `📮 郵政運費 ${shipText}\n\n` +
    `💰 合計 ${$(subtotal + ship)}${futureLine}\n\n` +
    `先匯款後出貨（需刷卡請告知）\n` +
    `─────────────\n效期 ${PRODUCT.expiry}｜1/20 起陸續出貨`;
}

async function appendToSheet(row) {
  try {
    const credentials = JSON.parse(process.env.GOOGLE_CREDENTIALS);
    const auth = new google.auth.GoogleAuth({ credentials, scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
    const sheets = google.sheets({ version: 'v4', auth });
    await sheets.spreadsheets.values.append({
      spreadsheetId: SHEET_ID,
      range: `${SHEET_TAB}!A:L`,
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
  { label: `中華郵政 $${PRODUCT.homeFee}`, value: '中華郵政' }
];

const BANK_INFO =
  `💳 匯款資訊\n` +
  `銀行：中國信託商業銀行（代碼 822）汐止分行\n` +
  `戶名：煜棋貿易有限公司\n` +
  `帳號：783540349221\n\n` +
  `※ 匯款後請提供帳號後五碼，以利對帳出貨 🙏`;

// 選完配送方式後，金額即可確定
function calcFinal(session, deliveryType) {
  const early = isEarlyBird();
  const { qty, boxes, isBulk } = session;
  let subtotal, shipping, unitText;

  if (isBulk) {
    const p = early ? PRODUCT.bulkEarly : PRODUCT.bulkRegular;
    subtotal = p * qty;
    shipping = calcPostShipping(boxes);
    unitText = `${boxes}箱（${qty}盒）× ${$(p)}`;
  } else if (qty === PRODUCT.comboQty) {
    subtotal = early ? PRODUCT.comboEarly : PRODUCT.comboRegular;
    shipping = deliveryType === '超商'
      ? (subtotal >= PRODUCT.cvsFreeThreshold ? 0 : PRODUCT.cvsFee) : PRODUCT.homeFee;
    unitText = `6盒特惠組`;
  } else {
    const p = early ? PRODUCT.earlyPrice : PRODUCT.originalPrice;
    subtotal = p * qty;
    shipping = deliveryType === '超商'
      ? (subtotal >= PRODUCT.cvsFreeThreshold ? 0 : PRODUCT.cvsFee) : PRODUCT.homeFee;
    unitText = `${qty}盒 × ${$(p)}`;
  }
  return { subtotal, shipping, total: subtotal + shipping, unitText };
}

function buildFinalQuote(session, deliveryType) {
  const { subtotal, shipping, total, unitText } = calcFinal(session, deliveryType);
  const shipText = shipping === 0 ? '免運' : $(shipping);
  const cvsCod = deliveryType === '超商' && total >= 2000;

  const pay = cvsCod
    ? `💰 付款方式（二選一）\n` +
      `・超商取貨付款（取貨時付）\n` +
      `・先匯款\n\n${BANK_INFO}`
    : `💰 付款方式：先匯款後出貨\n\n${BANK_INFO}`;

  return `📋 訂單金額確認\n─────────────\n` +
    `${unitText}　=　${$(subtotal)}\n` +
    `${deliveryType}運費　${shipText}\n\n` +
    `💵 應付金額 ${$(total)}\n` +
    `─────────────\n${pay}`;
}

const DELIVERY_PROMPT =
  '請選擇配送方式 🚚（請輸入超商 或 郵政）\n\n⚠️ 超商一件限 6 盒，7盒以上請選中華郵政\n\n點選下方按鈕👇';

// 大宗固定走中華郵政，不需選擇
function bulkInfoPrompt() {
  return `配送：中華郵政 ✅\n（先匯款後出貨）\n\n收件資訊\n─────────────\n姓名：\n電話：\n住址：\n曲奇口味：（厚抹茶／紅烏龍，請註明各幾盒）`;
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
  if (!CONFIRM_WORDS.test(text)) {
    // 客人想跳步驟講配送方式 → 提示先確認；其他訊息靜默交給人工
    if (/超商|郵政|宅配|店到店/.test(text)) {
      await lineReply(replyToken,
        '請先回覆「確認」，我們才能進行下一步 😊\n\n' +
        '確認後會請您選擇配送方式\n如需更改數量，請輸入「重新訂購」');
    }
    return;
  }

  // 大宗：固定中華郵政，跳過選配送 → 直接給最後報價
  if (session.isBulk) {
    const s = { ...session, state: 'INFO', deliveryType: '中華郵政', payNote: '先匯款後出貨' };
    setSession(userId, s);
    await lineReplyMulti(replyToken, [buildFinalQuote(s, '中華郵政'), bulkInfoPrompt()]);
    return;
  }

  setSession(userId, { ...session, state: 'DELIVERY' });
  await lineReplyWithButtons(replyToken, DELIVERY_PROMPT, DELIVERY_BUTTONS);
}

// DELIVERY：選配送方式
async function stepDelivery(text, userId, replyToken, session) {
  let deliveryType, payNote;

  if (text.includes('超商')) {
    if (session.qty > PRODUCT.cvsMaxBoxes) {
      await lineReplyWithButtons(replyToken,
        `⚠️ 超商一件限 ${PRODUCT.cvsMaxBoxes} 盒，您訂購 ${session.qty} 盒需改用中華郵政 😊`,
        DELIVERY_BUTTONS);
      return;
    }
    deliveryType = '超商'; payNote = '滿$2,000可超商取貨付款';
  } else if (/郵政|宅配/.test(text)) {
    deliveryType = '中華郵政'; payNote = '先匯款後出貨';
  } else {
    await lineReplyWithButtons(replyToken, DELIVERY_PROMPT, DELIVERY_BUTTONS);
    return;
  }

  const s = { ...session, state: 'INFO', deliveryType, payNote };
  setSession(userId, s);

  const cookieLine = '曲奇口味：（厚抹茶 或 紅烏龍）';

  const prompt = deliveryType === '超商'
    ? `超商資訊\n─────────────\n姓名：\n電話：\n超商店名：（請註明全家或 7-11）\n門市名稱：\n${cookieLine}`
    : `收件資訊\n─────────────\n姓名：\n電話：\n住址：\n${cookieLine}`;

  await lineReplyMulti(replyToken, [buildFinalQuote(s, deliveryType), prompt]);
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
  const { subtotal, shipping, total } = calcFinal(session, deliveryType);

  await appendToSheet([
    time, isBulk ? '大宗' : '一般', qtyText,
    deliveryType, payNote || '',
    info.name, info.phone, location, info.cookie,
    subtotal, shipping, total
  ]);

  await linePush(OWNER_LINE_ID,
    `🔔 新訂單\n━━━━━━━━━━━━\n` +
    `數量：${qtyText}\n配送：${deliveryType}\n` +
    `小計 ${$(subtotal)}＋運費 ${$(shipping)}\n` +
    `💵 應付 ${$(total)}\n` +
    `付款：${payNote || '—'}\n` +
    `曲奇：${info.cookie}\n` +
    `收件：${info.name}　${info.phone}\n地址/門市：${location}\n━━━━━━━━━━━━\n` +
    `⏳ 等待客人匯款`
  );

  await lineReply(replyToken,
    `✅ 訂單已收到！\n\n數量：${qtyText}\n配送：${deliveryType}\n曲奇口味：${info.cookie}\n收件人：${info.name}\n💵 應付金額 ${$(total)}\n\n` +
    `📦 1/20 起依訂單順序陸續出貨\n完成匯款後請提供帳號後五碼 🙏`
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

      // 整則訊息就是數量（N盒／N箱）→ 任何階段都重新報價，一般⇄大宗可互轉
      const reQuote = parseQuantity(text);
      if (reQuote && session && session.state !== 'CONFIRM') {
        const { qty, boxes, isBulk } = reQuote;
        const msg = isBulk ? buildBulkQuote(qty, boxes) : buildGeneralQuote(qty);
        setSession(userId, { state: 'CONFIRM', qty, boxes, isBulk });
        await lineReplyMulti(replyToken, [msg, CONFIRM_QUESTION]);
        continue;
      }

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
