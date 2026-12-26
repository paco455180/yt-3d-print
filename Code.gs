/**
 * 3D 列印排隊網站的後台。網頁放在 GitHub Pages，這支程式只負責讀寫這份試算表和雲端硬碟。
 *
 * 安裝：
 * 1. 開一份新的 Google 試算表 → 擴充功能 → Apps Script
 * 2. 把這個檔案整份貼到「程式碼.gs」，存檔
 * 3. 上方函式選 setup → 執行 → 同意授權
 * 4. 部署 → 新增部署作業 → 網頁應用程式
 *    執行身分：我　／　誰可以存取：所有人　→ 部署，複製 /exec 結尾的網址
 * 5. 把網址填進 GitHub 上 config.js 的 API_URL
 *
 * 管理頁是網站上的 admin.html，用信箱驗證碼登入。
 * 要增減管理員：把試算表共用給他編輯，或從共用名單移除。
 *
 * 之後改價錢、改狀態都在管理頁或試算表裡改，不用動程式，也不用重新部署。
 *
 * 收款：在「設定」填街口和銀行資料。核對完一件的金額，就把它填進「實收」，
 * 對方查詢時才會看到付款方式。確認入帳後勾「已付款」。
 *
 * 開始印的時候把狀態改成「列印中」，「開始時間」會自動記下，朋友看到的進度就從那時算起。
 * 重印或晚點才開始，直接改「開始時間」就好。
 *
 * 換新版程式：貼上新程式 → 再執行一次 setup（不會蓋掉資料）
 * → 部署 → 管理部署作業 → 編輯 → 版本選「新版本」→ 部署，網址不變。
 */

var Q = '排隊', S = '設定', M = '耗材';
var HEAD = ['編號', '狀態', '報名時間', '暱稱', '聯絡方式', '作品名稱', '材料', '顏色', '克數', '時數',
  '估價', '實收', '已付款', '檔案', '備註', '查詢碼', '付款方式', '付款核對資料', '付款回報時間', '開始時間', '動畫檔', '路徑檔'];
var START_COL = HEAD.indexOf('開始時間') + 1;
var STATUS = ['排隊中', '列印中', '可取件', '已完成', '退件', '已取消'];
var MAX_MB = 20;
var SITE = 'https://paco455180.github.io/yt-3d-print/';

var DEFAULTS = [
  ['網站名稱', '3D 列印排隊', '顯示在網頁最上面'],
  ['主畫面 LOGO 圖片', '', '想換別的圖案時用：PNG 上傳到自己的雲端硬碟，貼上檔案連結，主畫面就會印它。透明背景效果最好'],
  ['主畫面文字', '', '想印文字就填，空格會換行。圖片和文字都留空，就印內建的 YT LOGO'],
  ['開放報名', '是', '填「否」就暫停收單，排隊名單照樣看得到'],
  ['最多排隊件數', 30, '還沒印完的件數到這個數字就自動停收'],
  ['取件與付款說明', '機器主人核對金額後，用編號和查詢碼回來付款。印好會用你留的聯絡方式通知。', '報名成功後會顯示'],
  ['最早換件時間（點）', 9, '幾點開始有人能換下一件，24 小時制。用來推算完成日期'],
  ['最晚換件時間（點）', 22, '超過這個時間印完，就等隔天早上再換下一件'],
  ['每件間隔（分鐘）', 30, '取件、清平台、換料的時間'],
  ['可用噴嘴', '0.4', '有裝多種就用逗號隔開，例如 0.4,0.2'],
  ['最多顏色數', 4, '一盤最多用幾種線材。一台 AMS 是 4 格'],
  ['列印費每小時', 7.9, '照列印時間收'],
  ['失敗損耗（%）', 5, '加在耗材費上'],
  ['每件手續費', 20, '換料、取件、清平台的工'],
  ['最低收費', 50, ''],
  ['進位到', 5, '5 就是 67 元收 70 元'],
  ['街口帳號或說明', '', '例如：街口帳號 123456789（王小明）。留空又沒放圖片，就不會出現街口'],
  ['街口收款碼圖片', '', '收款碼截圖上傳到自己的雲端硬碟，貼上檔案連結。不用開共用'],
  ['銀行轉帳帳號', '', '例如：812 台新銀行 1234-5678-901234（王小明）。留空就不會出現銀行轉帳']
];
var MATS = [
  ['PLA', 450, '是'], ['PETG', 450, '是'], ['TPU', 900, '否'], ['ABS', 600, '否']
];

/** 第一次執行。重複執行不會蓋掉資料。 */
function setup() {
  var p = PropertiesService.getScriptProperties();
  var ss = book_();
  p.setProperty('SHEET_ID', ss.getId());

  if (!ss.getSheetByName(Q)) {
    var q = ss.insertSheet(Q, 0);
    q.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold').setBackground('#ffd9c7');
    q.setFrozenRows(1);
    q.getRange(2, 2, 999, 1).setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(STATUS, true).build());
    q.getRange(2, 13, 999, 1).insertCheckboxes();
    q.getRange(2, 3, 999, 1).setNumberFormat('m/d hh:mm');
  }
  var qs = ss.getSheetByName(Q);
  // 舊版有「自備耗材」欄和電費設定，升級時移除
  var old = qs.getRange(1, 1, 1, qs.getMaxColumns()).getValues()[0].indexOf('自備耗材');
  if (old >= 0) qs.deleteColumn(old + 1);
  if (qs.getMaxColumns() < HEAD.length) qs.insertColumnsAfter(qs.getMaxColumns(), HEAD.length - qs.getMaxColumns());
  qs.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold').setBackground('#ffd9c7');
  qs.getRange(2, 19, 999, 2).setNumberFormat('m/d hh:mm');
  if (!ss.getSheetByName(S)) {
    var s = ss.insertSheet(S);
    s.getRange(1, 1, 1, 3).setValues([['項目', '數值', '說明']]).setFontWeight('bold').setBackground('#ffd9c7');
    s.getRange(2, 1, DEFAULTS.length, 3).setValues(DEFAULTS);
    s.setColumnWidth(1, 160).setColumnWidth(2, 280).setColumnWidth(3, 380);
  }
  var st = ss.getSheetByName(S);
  for (var i = st.getDataRange().getValues().length; i > 1; i--) {
    if (['平均耗電（瓦）', '每度電費'].indexOf(st.getRange(i, 1).getValues()[0][0]) >= 0) st.deleteRow(i);
  }
  var have = st.getDataRange().getValues().map(function (r) { return r[0]; });
  DEFAULTS.filter(function (d) { return have.indexOf(d[0]) < 0; }).forEach(function (d) {
    st.getRange(nextRow_(st), 1, 1, 3).setValues([d]);
  });
  if (!ss.getSheetByName(M)) {
    var m = ss.insertSheet(M);
    m.getRange(1, 1, 1, 3).setValues([['材料', '每公斤價格', '有提供（是/否）']]).setFontWeight('bold').setBackground('#ffd9c7');
    m.getRange(2, 1, MATS.length, 3).setValues(MATS);
  }
  if (!p.getProperty('FOLDER_ID')) {
    p.setProperty('FOLDER_ID', DriveApp.createFolder('3D列印排隊檔案').getId());
  }
}

/** 直接打開網址只會看到這行，用來確認後台有沒有活著。 */
function doGet() {
  return out_({ ok: true, data: '3D 列印排隊後台運作正常' });
}

/** 網頁的所有請求都從這裡進來，只開放清單上的函式。 */
function doPost(e) {
  try {
    var q = JSON.parse(e.postData.contents);
    var api = { getState: getState, getLogo: getLogo, addOrder: addOrder, findOrder: findOrder,
      getPath: getPath, getLayers: getLayers, reportPay: reportPay, cancelOrder: cancelOrder,
      adminLogin: adminLogin, adminVerify: adminVerify, adminLogout: adminLogout, adminCall: adminCall };
    if (!Object.prototype.hasOwnProperty.call(api, q.fn)) throw new Error('沒有這個功能。');
    return out_({ ok: true, data: JSON.parse(api[q.fn](JSON.stringify(q.arg || {}))) });
  } catch (err) {
    return out_({ ok: false, error: String(err && err.message || err) });
  }
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** 試算表自動觸發：狀態改成「列印中」就記下開始時間，改回「排隊中」就清掉。 */
function onEdit(e) {
  var sh = e.range.getSheet();
  if (sh.getName() !== Q || e.range.getColumn() > 2 || e.range.getLastColumn() < 2) return;
  for (var r = Math.max(2, e.range.getRow()); r <= e.range.getLastRow(); r++) {
    var s = sh.getRange(r, 2).getValue(), t = sh.getRange(r, START_COL);
    if (s === '列印中' && t.getValue() === '') t.setValue(new Date());
    if (s === '排隊中') t.setValue('');
  }
}

/* ---------- 給網頁呼叫的函式 ---------- */

function getState() {
  var c = config_();
  var queue = stamp_(rows_()).filter(function (r) {
    return r['狀態'] === '排隊中' || r['狀態'] === '列印中';
  }).map(function (r) {
    // 這裡是所有人都看得到的資料，只放編號、狀態和進度
    return { no: r['編號'], status: r['狀態'], pct: pct_(r) };
  });
  return JSON.stringify({ config: c, queue: queue });
}

/** 主畫面要印的 LOGO，公開。 */
function getLogo() {
  var r = book_().getSheetByName(S).getDataRange().getValues().filter(function (x) { return x[0] === '主畫面 LOGO 圖片'; })[0];
  return JSON.stringify(r ? image_(String(r[1])) : '');
}

function addOrder(json) {
  var o = JSON.parse(json), c = config_();
  var name = text_(o.name, 20), contact = text_(o.contact, 80), item = text_(o.item, 40), note = text_(o.note, 300);
  if (!name || !contact || !item || !note) throw new Error('暱稱、作品名稱、聯絡方式、備註都要填，沒有備註就填「無」。');

  var hours = Number(o.hours);
  var parts = (Array.isArray(o.parts) ? o.parts : []).slice(0, 16).map(function (x) {
    return { type: text_(x.type, 20).toUpperCase(), g: Number(x.g), color: /^#[0-9a-f]{6}/i.test(x.color) ? x.color.slice(0, 7) : '' };
  });
  var ok = hours > 0 && hours <= 300 && parts.length && parts.every(function (x) { return x.type && x.g >= 0 && x.g <= 10000; });
  if (!ok) throw new Error('檔案裡讀不到重量或時間，請重新切片再匯出。');
  parts.forEach(function (x) {
    var m = c.mats.filter(function (y) { return y.type === x.type; })[0];
    if (m && !m.on) throw new Error('目前沒有提供 ' + x.type + '，請改材料重新切片。');
  });

  var link = '', bytes = null;
  if (o.data) {
    if (o.data.length > MAX_MB * 1048576 * 1.4) throw new Error('檔案太大，請改貼雲端連結。');
    bytes = Utilities.base64Decode(o.data);
    if (bytes[0] !== 80 || bytes[1] !== 75) throw new Error('這不是有效的 .gcode.3mf 檔。');
  } else {
    link = text_(o.link, 500);
    if (!/^https:\/\/\S+$/.test(link)) throw new Error('請附上檔案，或貼 https 開頭的雲端連結。');
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    // 網路不穩時網頁會重送同一筆，用識別碼擋掉重複報名
    var rid = typeof o.rid === 'string' && /^[\w-]{8,64}$/.test(o.rid) ? 'rid_' + o.rid : '', cache = CacheService.getScriptCache();
    var before = rid && cache.get(rid);
    if (before) return before;
    var active = rows_().filter(function (r) { return r['狀態'] === '排隊中' || r['狀態'] === '列印中'; }).length;
    if (!c.open || active >= c.maxQueue) throw new Error('目前暫停收單，晚點再來看看。');

    var p = PropertiesService.getScriptProperties();
    var no = Number(p.getProperty('LAST_NO') || 0) + 1;
    p.setProperty('LAST_NO', String(no));
    if (bytes) {
      var fn = no + '_' + name.replace(/[^\w\u4e00-\u9fff-]/g, '') + '_' + item.replace(/[^\w\u4e00-\u9fff-]/g, '') + '.gcode.3mf';
      link = DriveApp.getFolderById(p.getProperty('FOLDER_ID'))
        .createFile(Utilities.newBlob(bytes, 'application/octet-stream', fn)).getUrl();
    }
    var pathId = '', fullId = '';
    if (typeof o.path === 'string' && o.path.length < 3e6 && /^[A-Za-z0-9+\/=]+$/.test(o.path)) {
      try {
        pathId = DriveApp.getFolderById(p.getProperty('FOLDER_ID'))
          .createFile(no + '_動畫資料.txt', o.path, 'text/plain').getId();
        if (typeof o.full === 'string' && o.full && o.full.length < 12e6 && /^[A-Za-z0-9+\/=\n]+$/.test(o.full)) {
          fullId = DriveApp.getFolderById(p.getProperty('FOLDER_ID'))
            .createFile(no + '_完整路徑.txt', o.full, 'text/plain').getId();
        }
      } catch (e) { /* 動畫存不了不影響報名 */ }
    }
    var price = quote(c, parts, hours).total;
    var code = Utilities.getUuid().replace(/-/g, '').slice(0, 6).toUpperCase();
    var g = parts.reduce(function (a, x) { return a + x.g; }, 0);
    var types = parts.map(function (x) { return x.type; }).filter(function (x, i, a) { return a.indexOf(x) === i; });
    var row = [no, '排隊中', new Date(), t_(name), t_(contact), t_(item), t_(types.join('+')),
      t_(parts.map(function (x) { return x.color; }).filter(String).join(',')),
      Math.round(g * 10) / 10, Math.round(hours * 100) / 100, price, '', false,
      t_(link), t_(note), t_(code), '', '', '', '', pathId, fullId];
    var sh = book_().getSheetByName(Q);
    sh.getRange(nextRow_(sh), 1, 1, row.length).setValues([row]);
    SpreadsheetApp.flush();
    var result = JSON.stringify({ no: no, code: code, price: price, eta: eta_(rows_())[no] || 0 });
    if (rid) cache.put(rid, result, 21600);
  } finally {
    lock.releaseLock();
  }

  try {
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), '3D 列印新單 #' + no + '：' + item,
      name + '（' + contact + '）\n' + types.join('+') + '，' + Math.round(g) + ' g，' + hours.toFixed(1) +
      ' 小時\n估價 NT$' + price + '\n檔案：' + link + '\n\n排隊表：' + book_().getUrl());
  } catch (e) { /* 寄信失敗不影響報名 */ }

  return result;
}

function findOrder(json) {
  var r = match_(JSON.parse(json)), all = stamp_(rows_());
  r = all.filter(function (x) { return x._row === r._row; })[0];
  var o = { no: r['編號'], item: String(r['作品名稱']), status: r['狀態'], estimate: Number(r['估價']) || 0,
    amount: due_(r), paid: r['已付款'] === true, reported: r['付款回報時間'] !== '', methods: [] };
  o.color = String(r['顏色']).split(',')[0];
  o.hours = Number(r['時數']) || 0;
  o.elapsed = elapsed_(r);
  o.eta = eta_(all)[r['編號']] || 0;
  o.hasPath = r['動畫檔'] !== '';
  o.ahead = all.filter(function (x) { return (x['狀態'] === '列印中' || x['狀態'] === '排隊中') && x._row < r._row; })
    .reduce(function (a, x) { return a + (Number(x['時數']) || 0) * (1 - pct_(x)); }, 0);
  if (o.amount && !o.paid) o.methods = methods_(true);
  return JSON.stringify(o);
}

/** 這件的列印路徑，只給有查詢碼的人。 */
function getPath(json) {
  var id = match_(JSON.parse(json))['動畫檔'];
  return JSON.stringify(id ? DriveApp.getFileById(String(id)).getBlob().getDataAsString() : '');
}

/** 真實速度動畫用的完整路徑，一次只給一小段。 */
function getLayers(json) {
  var q = JSON.parse(json), id = match_(q)['路徑檔'];
  if (!id) return JSON.stringify('');
  return JSON.stringify(DriveApp.getFileById(String(id)).getBlob().getDataAsString().split('\n')[Number(q.i)] || '');
}

/** 朋友回報「我付好了」。只是回報，入帳與否由你核對後勾「已付款」。 */
function reportPay(json) {
  var q = JSON.parse(json), proof = text_(q.proof, 30), r, lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    r = match_(q);
    if (r['已付款'] === true) throw new Error('這件已經確認收款了，不用再回報。');
    if (!due_(r)) throw new Error('這件的金額還沒確認，先不要付款。');
    var m = methods_(false).filter(function (x) { return x.id === q.method; })[0];
    if (!m) throw new Error('請選擇付款方式。');
    if (m.id === 'bank' && !/^\d{5}$/.test(proof)) throw new Error('請填轉出帳號的末五碼，共 5 個數字。');
    if (!proof) throw new Error('請填你的街口名稱，方便對帳。');
    book_().getSheetByName(Q).getRange(r._row, 17, 1, 3).setValues([[m.name, t_(proof), new Date()]]);
  } finally {
    lock.releaseLock();
  }
  try {
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), '3D 列印 #' + r['編號'] + ' 回報已付款',
      r['暱稱'] + ' 用' + m.name + '付了 NT$' + due_(r) + '\n核對資料：' + proof +
      '\n\n確認入帳後，到排隊表勾「已付款」：' + book_().getUrl());
  } catch (e) { /* 寄信失敗不影響回報 */ }
  return JSON.stringify({ ok: true });
}

function cancelOrder(json) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var r = match_(JSON.parse(json));
    if (r['狀態'] !== '排隊中') throw new Error('這件現在是「' + r['狀態'] + '」，不能自己取消，請直接聯絡機器主人。');
    if (r['已付款'] === true || r['付款回報時間'] !== '') throw new Error('這件已經付款或回報付款，要取消請直接聯絡機器主人。');
    book_().getSheetByName(Q).getRange(r._row, 2).setValue('已取消');
  } finally {
    lock.releaseLock();
  }
  return JSON.stringify({ ok: true });
}

/* ---------- 管理頁用的函式，每一個都先確認是管理員 ---------- */

/* 網站上的管理頁用信箱驗證碼登入。驗證碼只寄給管理員信箱，10 分鐘內有效，錯 5 次作廢。 */

var SIGNED_IN = false; // 只在這一次執行有效，由 adminCall 驗過登入後設定

function admins_() {
  var ss = book_(), own = ss.getOwner(), list = ss.getEditors().map(function (u) { return u.getEmail().toLowerCase(); });
  if (own) list.push(own.getEmail().toLowerCase());
  return list.filter(function (x, i, a) { return x && a.indexOf(x) === i; });
}

function hash_(s) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8));
}

/** 不論信箱對不對都回一樣的內容，外人試不出誰是管理員。 */
function adminLogin(json) {
  var mail = text_(JSON.parse(json).email, 120).toLowerCase(), id = Utilities.getUuid(), cache = CacheService.getScriptCache();
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (admins_().indexOf(mail) >= 0) {
      var k = 'n_' + hash_(mail), sent = Number(cache.get(k) || 0);
      if (sent < 6) {
        cache.put(k, String(sent + 1), 3600);
        var code = ('00000' + parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 12), 16) % 1000000).slice(-6);
        cache.put('l_' + id, JSON.stringify({ mail: mail, code: hash_(id + code), left: 5 }), 600);
        MailApp.sendEmail(mail, '列印管理登入驗證碼：' + code, '驗證碼：' + code + '\n\n10 分鐘內有效。如果不是你要登入，不用理會這封信，也不要把驗證碼給別人。');
      }
    }
  } finally {
    lock.releaseLock();
  }
  return JSON.stringify({ id: id });
}

function adminVerify(json) {
  var q = JSON.parse(json), cache = CacheService.getScriptCache(), k = 'l_' + text_(q.id, 60), lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var s = JSON.parse(cache.get(k) || 'null');
    if (!s || s.left < 1) throw new Error('驗證碼不對或已過期，請重新寄一次。');
    if (hash_(q.id + String(q.code || '').replace(/\D/g, '')) !== s.code) {
      s.left--;
      cache.put(k, JSON.stringify(s), 600);
      throw new Error('驗證碼不對或已過期，請重新寄一次。');
    }
    cache.remove(k);
    var p = PropertiesService.getScriptProperties(), all = p.getProperties(), now = Date.now();
    Object.keys(all).forEach(function (n) { if (n.indexOf('s_') === 0 && JSON.parse(all[n]).exp < now) p.deleteProperty(n); });
    var token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    p.setProperty('s_' + hash_(token), JSON.stringify({ mail: s.mail, exp: now + 30 * 864e5 }));
    return JSON.stringify({ token: token });
  } finally {
    lock.releaseLock();
  }
}

function adminLogout(json) {
  PropertiesService.getScriptProperties().deleteProperty('s_' + hash_(JSON.parse(json).token));
  return JSON.stringify({ ok: true });
}

/** 每次都重新確認登入沒過期，而且這個信箱現在還是管理員。 */
function adminCall(json) {
  var q = JSON.parse(json), s = JSON.parse(PropertiesService.getScriptProperties().getProperty('s_' + hash_(q.token)) || 'null');
  if (!q.token || !s || s.exp < Date.now() || admins_().indexOf(s.mail) < 0) throw new Error('請重新登入。');
  var api = { adminState: adminState, adminUpdate: adminUpdate, adminSettings: adminSettings, adminPath: adminPath, adminFile: adminFile };
  if (!Object.prototype.hasOwnProperty.call(api, q.fn)) throw new Error('沒有這個功能。');
  SIGNED_IN = true;
  try { return api[q.fn](JSON.stringify(q.arg || {})); } finally { SIGNED_IN = false; }
}

/** 下載朋友上傳的切片檔。 */
function adminFile(json) {
  owner_();
  var no = Number(JSON.parse(json).no), r = rows_().filter(function (x) { return Number(x['編號']) === no; })[0];
  var id = r && /^https:\/\/drive\.google\.com\//.test(r['檔案']) && (String(r['檔案']).match(/[-\w]{25,}/) || [])[0];
  if (!id) throw new Error('這件沒有存在雲端硬碟的檔案。');
  var f = DriveApp.getFileById(id), up = false, it = f.getParents(), dir = PropertiesService.getScriptProperties().getProperty('FOLDER_ID');
  while (it.hasNext()) if (it.next().getId() === dir) up = true;
  if (!up) throw new Error('這是對方貼的雲端連結，請直接打開連結下載。');
  return JSON.stringify({ name: f.getName(), data: Utilities.base64Encode(f.getBlob().getBytes()) });
}

/** 管理員 = 試算表的擁有者，加上被共用成「編輯者」的人。要增減管理員，改試算表的共用就好。 */
function isOwner_() {
  var me = Session.getActiveUser().getEmail().toLowerCase();
  if (!me) return false;
  try { return admins_().indexOf(me) >= 0; } catch (e) { return false; } // 沒有試算表權限的人連開都開不了
}

function owner_() {
  if (!SIGNED_IN && !isOwner_()) throw new Error('這個帳號沒有管理權限。');
}

function adminState() {
  owner_();
  var ms = function (d) { return d && d.getTime ? d.getTime() : 0; };
  var all = stamp_(rows_()), eta = eta_(all);
  var orders = all.map(function (r) {
    return { no: r['編號'], status: String(r['狀態']), at: ms(r['報名時間']), name: String(r['暱稱']), contact: String(r['聯絡方式']),
      item: String(r['作品名稱']), mat: String(r['材料']), colors: String(r['顏色']).split(',').filter(String), g: Number(r['克數']) || 0,
      hours: Number(r['時數']) || 0, estimate: Number(r['估價']) || 0, amount: r['實收'] === '' ? null : Number(r['實收']) || 0,
      paid: r['已付款'] === true, file: String(r['檔案']), note: String(r['備註']), code: String(r['查詢碼']),
      payBy: String(r['付款方式']), proof: String(r['付款核對資料']), payAt: ms(r['付款回報時間']), start: ms(r['開始時間']), eta: eta[r['編號']] || 0 };
  });
  var have = {};
  book_().getSheetByName(S).getDataRange().getValues().slice(1).forEach(function (r) { have[r[0]] = r[1]; });
  return JSON.stringify({ orders: orders, now: Date.now(), site: SITE, sheet: book_().getUrl(),
    settings: DEFAULTS.map(function (d) {
      return { key: d[0], value: have[d[0]] === undefined ? d[1] : have[d[0]], hint: d[2], num: typeof d[1] === 'number' };
    }), mats: config_().mats });
}

/** 管理頁的動畫：精簡路徑，和真實速度用的完整路徑（一次一小段）。 */
function adminPath(json) {
  owner_();
  var q = JSON.parse(json), r = rows_().filter(function (x) { return Number(x['編號']) === Number(q.no); })[0];
  var full = q.i !== undefined, id = r ? r[full ? '路徑檔' : '動畫檔'] : '';
  if (!id) return JSON.stringify('');
  var t = DriveApp.getFileById(String(id)).getBlob().getDataAsString();
  return JSON.stringify(full ? t.split('\n')[Number(q.i)] || '' : t);
}

/** 改一筆訂單。可改：status、start、amount、paid、move（-1 上移、1 下移）。 */
function adminUpdate(json) {
  owner_();
  var q = JSON.parse(json), lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var all = rows_(), r = all.filter(function (x) { return Number(x['編號']) === Number(q.no); })[0];
    if (!r) throw new Error('找不到 #' + q.no + '，可能已經從試算表刪掉了。');
    var sh = book_().getSheetByName(Q), set = function (h, v) { sh.getRange(r._row, HEAD.indexOf(h) + 1).setValue(v); };
    if ('status' in q) {
      if (STATUS.indexOf(q.status) < 0) throw new Error('沒有這個狀態。');
      set('狀態', q.status);
      if (q.status === '列印中' && r['狀態'] !== '列印中') set('開始時間', new Date());
      if (q.status === '排隊中') set('開始時間', '');
    }
    if ('start' in q) set('開始時間', Number(q.start) > 0 ? new Date(Number(q.start)) : '');
    if ('amount' in q) {
      var a = q.amount === null || q.amount === '' ? '' : Number(q.amount);
      if (a !== '' && !(a >= 0 && a <= 1000000)) throw new Error('金額要填 0 以上的數字。');
      set('實收', a);
    }
    if ('paid' in q) set('已付款', q.paid === true);
    if (q.move === -1 || q.move === 1) {
      var line = all.filter(function (x) { return x['狀態'] === '排隊中'; }), i = line.indexOf(r), o = line[i + q.move];
      if (i >= 0 && o) sh.moveRows(sh.getRange(r._row + ':' + r._row), q.move < 0 ? o._row : o._row + 1);
    }
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  return adminState();
}

function adminSettings(json) {
  owner_();
  var q = JSON.parse(json), lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = book_().getSheetByName(S), keys = sh.getDataRange().getValues().map(function (r) { return r[0]; });
    DEFAULTS.forEach(function (d) {
      if (!q.settings || !(d[0] in q.settings)) return;
      var v = q.settings[d[0]];
      if (typeof d[1] === 'number') {
        v = Number(v);
        if (!isFinite(v) || v < 0) throw new Error('「' + d[0] + '」要填數字。');
      } else {
        v = t_(text_(v, 500));
      }
      var i = keys.indexOf(d[0]);
      if (i < 0) { i = nextRow_(sh) - 1; sh.getRange(i + 1, 1, 1, 3).setValues([d]); }
      sh.getRange(i + 1, 2).setValue(v);
    });
    if (Array.isArray(q.mats)) {
      var m = q.mats.map(function (x) { return [t_(text_(x.type, 20).toUpperCase()), Number(x.price), x.on ? '是' : '否']; })
        .filter(function (x) { return x[0]; }).slice(0, 40);
      if (!m.length || m.some(function (x) { return !(x[1] >= 0); })) throw new Error('每種材料都要有名稱和價格。');
      var ms = book_().getSheetByName(M), old = ms.getLastRow() - 1;
      while (m.length < old) m.push(['', '', '']);
      ms.getRange(2, 1, m.length, 3).setValues(m);
    }
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  return adminState();
}

/** 計價。index.html 裡有一份一樣的，改公式要兩邊一起改。 */
function quote(c, parts, hours) {
  var top = Math.max.apply(null, c.mats.map(function (m) { return m.price; }).concat([0]));
  var mat = parts.reduce(function (sum, x) {
    var m = c.mats.filter(function (y) { return y.type === x.type; })[0];
    return sum + x.g / 1000 * (m ? m.price : top);
  }, 0) * (1 + c.waste / 100);
  var work = hours * c.hourly;
  var raw = mat + work + c.fee;
  var total = Math.max(c.min, Math.ceil((raw - 1e-6) / c.step) * c.step);
  return { mat: mat, work: work, fee: c.fee, raw: raw, total: total };
}

/* ---------- 內部工具（名稱結尾有底線，網頁呼叫不到） ---------- */

function book_() {
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

function config_() {
  var v = {};
  DEFAULTS.forEach(function (d) { v[d[0]] = d[1]; });
  book_().getSheetByName(S).getDataRange().getValues().slice(1).forEach(function (r) { if (r[1] !== '') v[r[0]] = r[1]; });
  function n(k, min) {
    var x = Number(v[k]);
    if (!isFinite(x) || x < min) x = DEFAULTS.filter(function (d) { return d[0] === k; })[0][1];
    return x;
  }
  var mats = book_().getSheetByName(M).getDataRange().getValues().slice(1)
    .filter(function (r) { return r[0] !== '' && Number(r[1]) >= 0; })
    .map(function (r) { return { type: String(r[0]).trim().toUpperCase(), price: Number(r[1]), on: String(r[2]).trim() === '是' }; });
  return {
    title: String(v['網站名稱']), logoText: String(v['主畫面文字']), open: String(v['開放報名']).trim() !== '否', maxQueue: n('最多排隊件數', 1),
    pickup: String(v['取件與付款說明']), nozzles: String(v['可用噴嘴']).split(/[,，、\s]+/).map(Number).filter(Boolean),
    maxColors: n('最多顏色數', 1),  hourly: n('列印費每小時', 0),
    waste: n('失敗損耗（%）', 0), fee: n('每件手續費', 0), min: n('最低收費', 0), step: n('進位到', 1), mats: mats
  };
}

/** 可以付款的金額：你填了「實收」才算確認，沒填就是 0。 */
function due_(r) {
  if (r['狀態'] === '退件' || r['狀態'] === '已取消' || r['實收'] === '') return 0;
  return Math.max(0, Number(r['實收']) || 0);
}

/** 收款資料只給輸入正確查詢碼的人，不會放進公開的 getState。 */
function methods_(withImage) {
  var v = {};
  book_().getSheetByName(S).getDataRange().getValues().slice(1).forEach(function (r) { v[r[0]] = String(r[1]).trim(); });
  var out = [], jkText = v['街口帳號或說明'] || '', jkImg = v['街口收款碼圖片'] || '';
  if (jkText || jkImg) out.push({ id: 'jko', name: '街口', text: jkText, img: withImage ? image_(jkImg) : '' });
  if (v['銀行轉帳帳號']) out.push({ id: 'bank', name: '銀行轉帳', text: v['銀行轉帳帳號'], img: '' });
  return out;
}

function image_(url) {
  var id = (url.match(/[-\w]{25,}/) || [])[0];
  if (!id) return '';
  try {
    var b = DriveApp.getFileById(id).getBlob(), bytes = b.getBytes();
    if (!/^image\/(png|jpeg|webp)$/.test(b.getContentType()) || bytes.length > 3e6) return '';
    return 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(bytes);
  } catch (e) { return ''; }
}

function rows_() {
  return book_().getSheetByName(Q).getDataRange().getValues().map(function (r, i) {
    var o = { _row: i + 1 };
    HEAD.forEach(function (h, j) { o[h] = r[j]; });
    return o;
  }).slice(1).filter(function (o) { return o['編號'] !== ''; });
}

/** 核取方塊會讓整欄看起來都有資料，所以用「編號」欄找下一個空列。 */
function nextRow_(sh) {
  var v = sh.getRange(1, 1, sh.getMaxRows(), 1).getValues(), i = v.length;
  while (i > 0 && v[i - 1][0] === '') i--;
  if (i >= v.length) sh.insertRowAfter(v.length);
  return i + 1;
}

/**
 * 推算每一件大概什麼時候印好，回傳 { 編號: 毫秒 }。
 * 印到一半可以過夜，但換下一件要有人在，所以只在換件時段內開始新的一件。時間以台灣為準。
 */
function eta_(rows) {
  var v = {};
  DEFAULTS.forEach(function (d) { v[d[0]] = d[1]; });
  book_().getSheetByName(S).getDataRange().getValues().slice(1).forEach(function (r) { if (r[1] !== '') v[r[0]] = r[1]; });
  var H = 36e5, D = 24 * H, TW = 8 * H, a = Number(v['最早換件時間（點）']), b = Number(v['最晚換件時間（點）']), gap = Number(v['每件間隔（分鐘）']) * 6e4;
  if (!(gap >= 0)) gap = 18e5;
  var allDay = !(a >= 0 && b <= 24 && a < b);
  var slot = function (t) {
    if (allDay) return t;
    var day = Math.floor((t + TW) / D) * D - TW, h = (t - day) / H;
    return h < a ? day + a * H : h > b ? day + D + a * H : t;
  };
  var out = {}, now = Date.now(), free = 0, len = function (r) { return (Number(r['時數']) || 0) * H; };
  rows.forEach(function (r) {
    if (r['狀態'] !== '列印中') return;
    var s = r['開始時間'] && r['開始時間'].getTime ? r['開始時間'].getTime() : now, end = Math.max(now, s + len(r));
    out[r['編號']] = end;
    free = Math.max(free, end + gap);
  });
  var t = Math.max(now, free);
  rows.forEach(function (r) {
    if (r['狀態'] !== '排隊中') return;
    t = slot(t) + len(r);
    out[r['編號']] = t;
    t += gap;
  });
  return out;
}

/** 已經印了幾秒。沒開始就是 0。 */
function elapsed_(r) {
  var t = r['開始時間'];
  return r['狀態'] === '列印中' && t && t.getTime ? Math.max(0, (Date.now() - t.getTime()) / 1000) : 0;
}

/** 0 到 1。用時間推算，沒收到主人改成「可取件」前最多到 99%。 */
function pct_(r) {
  if (r['狀態'] === '可取件' || r['狀態'] === '已完成') return 1;
  var h = Number(r['時數']) || 0;
  return h ? Math.min(0.99, elapsed_(r) / 3600 / h) : 0;
}

/** 備援：列印中卻沒有開始時間，就從現在開始算。 */
function stamp_(rows) {
  rows.forEach(function (r) {
    if (r['狀態'] !== '列印中' || r['開始時間'] !== '') return;
    r['開始時間'] = new Date();
    book_().getSheetByName(Q).getRange(r._row, START_COL).setValue(r['開始時間']);
  });
  return rows;
}

function match_(q) {
  var code = String(q.code || '').trim().toUpperCase();
  var r = rows_().filter(function (x) { return Number(x['編號']) === Number(q.no) && String(x['查詢碼']).toUpperCase() === code; })[0];
  if (!r || code.length < 6) throw new Error('找不到這筆，請確認編號和查詢碼。');
  return r;
}

function text_(s, max) { return String(s == null ? '' : s).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max); }

/** 開頭加單引號，讓試算表一律當文字：手機號碼的 0 不會掉，也不會被當公式執行。 */
function t_(s) { return s === '' ? '' : "'" + s; }
