/**
 * @OnlyCurrentDoc
 * Доступ скрипта ограничен ОДНОЙ таблицей — той, к которой он привязан. Остальные ваши документы ему недоступны.
 */

/**
 * Бэкенд Telegram Mini App «Какое у тебя „хреново“?»
 * Google Apps Script, привязанный к Google-таблице.
 *
 * Что делает:
 *  1. Принимает результат теста из Mini App, проверяет подпись Telegram (initData).
 *  2. Сам пересчитывает баллы по ключу и записывает строку в лист «Участники».
 *  3. Присылает пользователю в чат с ботом карточку-картинку и расшифровку с кнопкой «Получить 5 шагов».
 *  4. По кнопке «Сохранить в PDF» присылает PDF-файл в чат.
 *  5. (Необязательно) через 2 дня отправляет напоминание с приглашением на встречу.
 *
 * Установка — в README.md. Коротко: заполнить CONFIG → запустить setup() → Развернуть → Веб-приложение.
 */

const CONFIG = {
  BOT_TOKEN: '',            // токен бота от @BotFather, например '1234567890:AA...'
  SHEET_NAME: 'Участники',
  STEPS_URL: '',            // ссылка на PDF «5 шагов» (кнопка под результатом в чате)
  MEETING_URL: '',          // ссылка на запись на встречу «С чего начать?» (для напоминания через 2 дня)
  REMINDER_AFTER_HOURS: 48, // через сколько часов слать напоминание (если MEETING_URL заполнен)
  ALLOW_WITHOUT_TELEGRAM: false, // true — принимать результаты без подписи Telegram (из обычного браузера). Небезопасно: любой сможет слать фальшивые записи
  INIT_DATA_MAX_AGE_HOURS: 24,
};

// Контактные данные берутся из Telegram (initData), участница ничего не заполняет
const HEADERS = ['Дата', 'Telegram ID', 'Username', 'Имя', 'Фамилия', 'Язык', 'Ссылка на профиль',
  'Тип', 'Баллы', 'Ответы (1–12)', 'Источник', 'Платформа', 'Отправлено в чат', 'Напоминание'];

const CODES = ['В', 'Г', 'Ч', 'Ф', 'Б', 'З'];
const TYPES = {
  'В': { name: 'Взявшая вершину', emoji: '🏔️',
    image: 'Ты забралась на вершину, огляделась, а там туман и ветер. Где обещанный вид?',
    recog: ['Повысили, порадовалась до пятницы', 'Поздравляют, а ты: «Ну да, ну да»', 'Новая цель нужна как таблетка от пустоты'],
    trick: 'от цели ты ждала не результата, а чувства «ну вот, теперь я молодец». А чувство в комплект не входило. Ты не сломалась, просто старый моторчик «достичь» отработал своё.',
    taskLabel: 'Задание на январь', task: 'спроси себя не «куда дальше?», а «что я хотела почувствовать?».' },
  'Г': { name: 'Героиня чужого сценария', emoji: '🎭',
    image: 'Ты отлично играешь свою роль. Аплодисменты, цветы… Только сценарий писала не ты.',
    recog: ['«Как у всех: работа, семья, всё по плану»', 'Чего ждут другие, знаешь сразу. Чего хочешь ты, надо подумать. Долго', 'Иногда проскакивает: «Хорошо… но не моё»'],
    trick: 'силой тебе этот сценарий никто не навязывал. Ты сама его взяла, потому что так было безопаснее и так тебя любили. Бунтовать не нужно, нужно расслышать свой голос среди чужих.',
    taskLabel: 'Задание', task: 'неделю лови каждое «надо» и спрашивай: «А это чей голос?»' },
  'Ч': { name: 'Собранный чемодан', emoji: '🧳',
    image: 'Чемодан собран давно, билет есть. А ты всё сидишь на нём в прихожей.',
    recog: ['«В следующем году точно займусь своим». Говоришь лет пять', 'Начинать, так всерьёз: уволиться, вложиться, рискнуть всем', 'Сначала ремонт. Потом родители. Потом лето…'],
    trick: '«всё или ничего» звучит смело, а работает как тормоз. Шаг получается таким огромным, что его очень удобно откладывать.',
    taskLabel: 'Задание', task: 'найди шаг размером с пятничный вечер, а не с переезд.' },
  'Ф': { name: 'После финала', emoji: '💐',
    image: 'Спектакль закончился, зрители разошлись. А ты стоишь на сцене с букетом и не понимаешь, куда теперь.',
    recog: ['Дома тихо. Слишком тихо', '«Наконец поживёшь для себя!» А как это?', 'Свободное время есть, а радости от него нет'],
    trick: 'роль не просто занимала время, она отвечала на вопрос «кто я?». Теперь нужен новый ответ, и на этот раз для себя.',
    taskLabel: 'Задание', task: 'вспомни, что ты любила делать до этой роли. Да-да, ещё до неё.' },
  'Б': { name: 'Тихий бунт', emoji: '🍵',
    image: 'Все лезут вверх по лестнице, а ты тихонько слезла и пошла в сад пить чай.',
    recog: ['Каталог домиков за городом интереснее карьерных планов', 'Мечтаешь о том, что мама назвала бы «шагом назад»', 'Представляешь разговор с близкими и откладываешь его'],
    trick: 'желание «меньше» — не лень и не слабость. Возможно, это самое честное, чего ты сейчас хочешь. Трудно не решиться, а разрешить себе.',
    taskLabel: 'Задание', task: 'опиши свой идеальный вторник в той жизни. Без «а это вообще реально?».' },
  'З': { name: 'Знающая наизусть', emoji: '📚',
    image: 'Про себя ты знаешь всё: детство, мама, триггеры, тип привязанности. Можешь читать лекции. А жизнь почему-то не в курсе.',
    recog: ['Третья книга по психологии за месяц', '«Я понимаю, почему так делаю», и делаешь так же', 'Новые инсайты уже не вдохновляют, а утомляют'],
    trick: 'понять и изменить — два разных вида спорта. На вопрос «почему я такая?» можно отвечать бесконечно. Сдвиг начинается с другого вопроса: «что я сделаю иначе в среду?»',
    taskLabel: 'Задание', task: 'выбери одну ситуацию, которая повторяется, и сделай в ней одно маленькое «не как обычно».' },
};

/* ======================= Точки входа ======================= */

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents);
    let auth = null;
    if (req.initData) {
      auth = verifyInitData_(req.initData);
      if (!auth) return json_({ ok: false, error: 'bad_init_data' });
    } else if (!CONFIG.ALLOW_WITHOUT_TELEGRAM) {
      return json_({ ok: false, error: 'telegram_only' });
    }
    if (req.action === 'submit') return json_(handleSubmit_(req, auth));
    if (req.action === 'pdf') return json_(handlePdf_(req, auth));
    return json_({ ok: false, error: 'unknown_action' });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

function doGet() {
  return json_({ ok: true, service: 'khrenovo-test' });
}

/* ======================= Обработчики ======================= */

function handleSubmit_(req, auth) {
  const answers = (req.answers || []).map(String);
  if (answers.length !== 12 || answers.some(a => CODES.indexOf(a) < 0)) return { ok: false, error: 'bad_answers' };
  const res = scoreAnswers_(answers);
  const t = TYPES[res.type];
  const user = auth ? auth.user : {};
  // Защита от повторной отправки одних и тех же данных: не чаще раза в 30 секунд на пользователя
  if (user.id) {
    const cache = CacheService.getScriptCache(), key = 'sub_' + user.id;
    if (cache.get(key)) return { ok: true, type: t.name, sentToChat: true, duplicate: true };
    cache.put(key, '1', 30);
  }

  // 1. В чат с ботом
  let sent = '';
  if (auth && user.id && CONFIG.BOT_TOKEN) {
    try {
      if (req.card) {
        const blob = Utilities.newBlob(Utilities.base64Decode(req.card), 'image/jpeg', 'card.jpg');
        tgApi_('sendPhoto', { chat_id: String(user.id), photo: blob,
          caption: `${t.emoji} <b>Твой тип: ${esc_(t.name)}</b>`, parse_mode: 'HTML' });
      }
      const r = tgApi_('sendMessage', {
        chat_id: String(user.id), text: resultText_(res.type), parse_mode: 'HTML',
        reply_markup: CONFIG.STEPS_URL ? JSON.stringify({ inline_keyboard: [[{ text: 'Получить 5 шагов', url: CONFIG.STEPS_URL }]] }) : '',
      });
      sent = r.ok ? 'да' : ('ошибка: ' + (r.description || ''));
    } catch (err) { sent = 'ошибка: ' + err; }
  }

  // 2. В таблицу
  const scores = CODES.map(k => `${k}:${res.scores[k]}`).join(' ');
  const link = user.username ? 'https://t.me/' + user.username : (user.id ? 'tg://user?id=' + user.id : '');
  const row = [new Date(), user.id ? String(user.id) : '', user.username ? '@' + user.username : '',
    clip_(user.first_name), clip_(user.last_name), clip_(user.language_code), link,
    t.name, scores, answers.join(''),
    auth ? (auth.start_param || 'telegram') : 'браузер', clip_(req.platform), sent, ''];
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  // Апостроф в начале — чтобы таблица считала «+7…», «@user», «=…» текстом, а не формулой
  try { sheet_().appendRow(row.map(v => typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v)); }
  finally { lock.releaseLock(); }

  return { ok: true, type: t.name, sentToChat: sent === 'да' };
}

function handlePdf_(req, auth) {
  if (!auth || !auth.user.id) return { ok: false, error: 'telegram_only' };
  if (!req.pdf) return { ok: false, error: 'no_pdf' };
  const name = String(req.filename || 'Результат теста.pdf').replace(/[\\/:*?"<>|]/g, '').slice(0, 80);
  const blob = Utilities.newBlob(Utilities.base64Decode(req.pdf), 'application/pdf', name);
  const r = tgApi_('sendDocument', { chat_id: String(auth.user.id), document: blob, caption: 'Твой результат теста в PDF 📎' });
  return r.ok ? { ok: true } : { ok: false, error: r.description || 'telegram_error' };
}

/* ======================= Подсчёт ======================= */
// 1–11 вопрос: 1 балл, 12-й: 2 балла. Ничья → лидер, выбранный позже других.
function scoreAnswers_(answers) {
  const scores = {}, last = {};
  CODES.forEach(k => { scores[k] = 0; last[k] = -1; });
  answers.forEach((k, i) => { scores[k] += (i === 11 ? 2 : 1); last[k] = i; });
  const max = Math.max.apply(null, CODES.map(k => scores[k]));
  const leaders = CODES.filter(k => scores[k] === max).sort((a, b) => last[b] - last[a]);
  return { type: leaders[0], scores: scores };
}

function resultText_(code) {
  const t = TYPES[code];
  return [
    `${t.emoji} <b>${esc_(t.name)}</b>`,
    `<i>${esc_(t.image)}</i>`,
    '',
    '<b>Узнаёшь?</b>',
    t.recog.map(r => '• ' + esc_(r)).join('\n'),
    '',
    `<b>Фишка:</b> ${esc_(t.trick)}`,
    '',
    `<b>${esc_(t.taskLabel)}:</b> ${esc_(t.task)}`,
    '',
    'И да: «всё есть, а мне хреново» — это не неблагодарность, это информация.',
    '',
    'Ты только что сделала первый шаг моего метода: нашла своё «хреново». Ещё четыре шага в PDF, забирай 👇',
    '',
    '<i>Авторский тест для самоисследования, не диагноз.</i>',
  ].join('\n');
}

/* ======================= Напоминание через 2 дня ======================= */
function sendReminders() {
  if (!CONFIG.MEETING_URL || !CONFIG.BOT_TOKEN) return;
  const sh = sheet_();
  const data = sh.getDataRange().getValues();
  const now = Date.now(), col = HEADERS.indexOf('Напоминание');
  const done = {}; // одно напоминание на человека
  for (let i = 1; i < data.length; i++) if (data[i][col]) done[data[i][1]] = true;
  for (let i = 1; i < data.length; i++) {
    const r = data[i], id = String(r[1] || ''), when = r[0] instanceof Date ? r[0].getTime() : 0;
    if (!id || r[col] || done[id] || !when) continue;
    if (now - when < CONFIG.REMINDER_AFTER_HOURS * 3600e3) continue;
    if (now - when > (CONFIG.REMINDER_AFTER_HOURS + 72) * 3600e3) { sh.getRange(i + 1, col + 1).setValue('пропущено'); continue; }
    const text = `Привет! Два дня назад ты прошла тест, и у тебя вышел тип «${esc_(r[HEADERS.indexOf('Тип')])}». Как тебе шаг 3 из «5 шагов»? Получилось увидеть, что тебя держит?\n\n` +
      'Обычно именно здесь большинство и останавливается: свой паттерн изнутри почти не виден. Если хочешь посмотреть на него вместе, приходи на бесплатную встречу «С чего начать?». 20–30 минут онлайн.';
    const res = tgApi_('sendMessage', { chat_id: id, text: text, parse_mode: 'HTML',
      reply_markup: JSON.stringify({ inline_keyboard: [[{ text: 'Записаться на встречу', url: CONFIG.MEETING_URL }]] }) });
    sh.getRange(i + 1, col + 1).setValue(res.ok ? new Date() : 'ошибка: ' + (res.description || ''));
    done[id] = true;
  }
}

/* ======================= Установка ======================= */
// Запустите один раз вручную: создаст лист с заголовками и триггер напоминаний.
function setup() {
  const sh = sheet_();
  if (sh.getLastRow() === 0) {
    sh.appendRow(HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold').setBackground('#FBE3E3');
  }
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'sendReminders').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sendReminders').timeBased().everyHours(1).create();
  if (CONFIG.BOT_TOKEN) console.log(JSON.stringify(tgApi_('getMe', {})));
}

/* ======================= Утилиты ======================= */
function verifyInitData_(initData) {
  if (!CONFIG.BOT_TOKEN) throw new Error('BOT_TOKEN не задан в CONFIG');
  const params = {};
  String(initData).split('&').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) params[decodeURIComponent(p.slice(0, i))] = decodeURIComponent(p.slice(i + 1).replace(/\+/g, ' '));
  });
  const hash = params.hash; delete params.hash;
  if (!hash) return null;
  const dcs = Object.keys(params).sort().map(k => k + '=' + params[k]).join('\n');
  const secret = Utilities.computeHmacSha256Signature(Utilities.newBlob(CONFIG.BOT_TOKEN).getBytes(), Utilities.newBlob('WebAppData').getBytes());
  const sig = Utilities.computeHmacSha256Signature(Utilities.newBlob(dcs).getBytes(), secret);
  const hex = sig.map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
  if (hex !== hash) return null;
  const age = Date.now() / 1000 - Number(params.auth_date || 0);
  if (age > CONFIG.INIT_DATA_MAX_AGE_HOURS * 3600) return null;
  return { user: params.user ? JSON.parse(params.user) : {}, start_param: params.start_param || '' };
}

function tgApi_(method, payload) {
  Object.keys(payload).forEach(k => { if (payload[k] === '' || payload[k] == null) delete payload[k]; });
  const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + CONFIG.BOT_TOKEN + '/' + method,
    { method: 'post', payload: payload, muteHttpExceptions: true });
  return JSON.parse(res.getContentText());
}

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(CONFIG.SHEET_NAME) || ss.insertSheet(CONFIG.SHEET_NAME);
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function esc_(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function clip_(s) { return s == null ? '' : String(s).trim().slice(0, 200); }
