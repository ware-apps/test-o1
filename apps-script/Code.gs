/**
 * @OnlyCurrentDoc
 * Доступ скрипта ограничен ОДНОЙ таблицей — той, к которой он привязан. Остальные ваши документы ему недоступны.
 */

/**
 * Бэкенд Telegram Mini App «Почему тебе так хреново?»
 * Google Apps Script, привязанный к Google-таблице.
 *
 * Что делает:
 *  1. Принимает результат теста из Mini App, проверяет подпись Telegram (initData).
 *  2. Сам пересчитывает баллы по ключу и записывает строку в лист из CONFIG.SHEET_NAME («Участники Test-O1»).
 *  3. Присылает пользователю в чат с ботом карточку-картинку и расшифровку с кнопкой «Получить 5 шагов».
 *  4. Вместе с результатом присылает PDF-файл в чат.
 *  5. (Необязательно) через 2 дня отправляет напоминание с приглашением на встречу.
 *  6. Отвечает на «Старт» в чате с ботом приветствием и кнопкой «Узнать свою причину» (после запуска setWebhook()).
 *
 * Установка — в README.md. Коротко: заполнить CONFIG → запустить setup() → Развернуть → Веб-приложение.
 */

const CONFIG = {
  BOT_TOKEN: '',            // токен бота от @BotFather, например '1234567890:AA...'
  SHEET_NAME: 'Участники Test-O1', // лист, куда пишутся результаты (создастся сам, если его нет)
  STEPS_URL: '',            // ссылка на PDF «5 шагов»; пусто — берётся файл с сайта: <сайт>/share/5_steps.pdf
  MEETING_URL: '',          // ссылка на запись на встречу «С чего начать?» (для напоминания через 2 дня)
  REMINDER_AFTER_HOURS: 48, // через сколько часов слать напоминание (если MEETING_URL заполнен)
  ALLOW_WITHOUT_TELEGRAM: false, // true — принимать результаты без подписи Telegram (из обычного браузера). Небезопасно: любой сможет слать фальшивые записи
  INIT_DATA_MAX_AGE_HOURS: 24,
  SITE_URL: 'https://ware-apps.github.io/test-o1/', // адрес сайта с тестом (нужен для кнопки «Узнать свою причину» в ответ на «Старт»)
  CARDS_DIR: 'cards/',      // папка с картинками карточек на сайте
  // Адрес этого веб-приложения (/exec, тот же, что API_URL в index.html) — для setWebhook()
  WEBAPP_URL: 'https://script.google.com/macros/s/AKfycbxOXq-SC549KXyjn7bukXlHBEVOGCNjAWqq5SCHtKghvz44RzKJsLLCix-kJFFiT7pQ/exec',
};
const LATIN = { 'В': 'V', 'Г': 'G', 'Ч': 'C', 'Ф': 'F', 'Б': 'B', 'З': 'Z' };

// Контактные данные берутся из Telegram (initData), участница ничего не заполняет
const HEADERS = ['Дата', 'Telegram ID', 'Username', 'Имя', 'Фамилия', 'Язык', 'Ссылка на профиль',
  'Тип', 'Баллы', 'Ответы (1–12)', 'Источник', 'Платформа', 'Отправлено в чат', 'Напоминание'];

const CODES = ['В', 'Г', 'Ч', 'Ф', 'Б', 'З'];
const TYPES = {
  'В': { img: 'vershina.jpg', name: 'Взявшая вершину', emoji: '🏔️',
    image: 'Ты забралась на вершину, огляделась, а там туман и ветер. Где обещанный вид?',
    recog: ['Повысили, порадовалась до пятницы', 'Поздравляют, а ты: «Ну да, ну да»', 'Новая цель нужна как таблетка от пустоты'],
    trick: 'от цели ты ждала не результата, а чувства «ну вот, теперь я молодец». А чувство в комплект не входило. Ты не сломалась, просто старый моторчик «достичь» отработал своё.',
    // Необязательные поля (как в index.html): выделенная фраза, метки и плитки «Твоя сила» / «Не поможет» — для PDF
    hl: ['Ты не сломалась, просто старый моторчик «достичь» отработал своё.'],
    tags: ['Цель достигнута', 'Радости нет', 'Ищешь новую цель'],
    plus: 'Умеешь ставить цели и доводить до конца. Это никуда не делось.',
    minus: 'Ещё одна вершина повыше. Пустоту ей не заполнить.',
    taskLabel: 'Задание на январь', task: 'спроси себя не «куда дальше?», а «что я хотела почувствовать?».' },
  'Г': { img: 'geroinya.jpg', name: 'Героиня чужого сценария', emoji: '🎭',
    image: 'Ты отлично играешь свою роль. Аплодисменты, цветы… Только сценарий писала не ты.',
    recog: ['«Как у всех: работа, семья, всё по плану»', 'Чего ждут другие, знаешь сразу. Чего хочешь ты, надо подумать. Долго', 'Иногда проскакивает: «Хорошо… но не моё»'],
    trick: 'когда-то подстроиться под чужие ожидания было лучшим решением: так тебя любили и хвалили. Ты не ошиблась, ты выросла. Теперь пора расслышать свой голос среди чужих.',
    hl: ['Ты не ошиблась, ты выросла.'],
    tags: ['Всё по плану', 'Ждёшь одобрения', '«Хорошо, но не моё»'],
    plus: 'Ты чутко слышишь других. Эта же чуткость поможет услышать себя.',
    minus: 'Ещё одна роль «как надо», даже самая правильная.',
    taskLabel: 'Задание', task: 'неделю лови каждое «надо» и спрашивай: «А это чей голос?»' },
  'Ч': { img: 'chemodan.jpg', name: 'Собранный чемодан', emoji: '🧳',
    image: 'Чемодан собран давно, билет есть. А ты всё сидишь на нём в прихожей.',
    recog: ['«В следующем году точно займусь своим». Говоришь лет пять', 'Начинать, так всерьёз: уволиться, вложиться, рискнуть всем', 'Сначала ремонт. Потом родители. Потом лето…'],
    trick: '«всё или ничего» звучит смело, а работает как тормоз. Шаг получается таким огромным, что его очень удобно откладывать.',
    hl: ['Шаг получается таким огромным, что его очень удобно откладывать.'],
    tags: ['Всё решено', 'Ждёшь момента', '«С понедельника»'],
    plus: 'Ты точно знаешь, чего хочешь. Это редкость.',
    minus: 'Ждать идеального момента и копить на «всё сразу».',
    taskLabel: 'Задание', task: 'найди шаг размером с пятничный вечер, а не с переезд.' },
  'Ф': { img: 'final.jpg', name: 'После финала', emoji: '💐',
    image: 'Спектакль закончился, зрители разошлись. А ты стоишь на сцене с букетом и не понимаешь, куда теперь.',
    recog: ['Дома тихо. Слишком тихо', '«Наконец поживёшь для себя!» А как это?', 'Свободное время есть, а радости от него нет'],
    trick: 'роль не просто занимала время, она отвечала на вопрос «кто я?». Теперь нужен новый ответ, и на этот раз для себя.',
    hl: ['Теперь нужен новый ответ, и на этот раз для себя.'],
    tags: ['Роль завершена', 'Дома тихо', '«А теперь что?»'],
    plus: 'Ты умеешь заботиться всерьёз. Теперь эту силу можно направить на себя.',
    minus: 'Срочно найти, о ком ещё заботиться.',
    taskLabel: 'Задание', task: 'вспомни, что ты любила делать до этой роли. Да-да, ещё до неё.' },
  'Б': { img: 'bunt.jpg', name: 'Тихий бунт', emoji: '🍵',
    image: 'Все лезут вверх по лестнице, а ты тихонько слезла и пошла в сад пить чай.',
    recog: ['Каталог домиков за городом интереснее карьерных планов', 'Мечтаешь о том, что мама назвала бы «шагом назад»', 'Представляешь разговор с близкими и откладываешь его'],
    trick: 'желание «меньше» — не лень и не слабость. Возможно, это самое честное, чего ты сейчас хочешь. Трудно не решиться, а разрешить себе.',
    hl: ['Трудно не решиться, а разрешить себе.'],
    tags: ['Хочется проще', 'Стыдно признаться', 'Молчишь своим'],
    plus: 'Ты честно слышишь, чего хочешь. Многим до этого далеко.',
    minus: 'Убеждать себя, что это просто усталость.',
    taskLabel: 'Задание', task: 'опиши свой идеальный вторник в той жизни. Без «а это вообще реально?».' },
  'З': { img: 'znayushaya.jpg', name: 'Знающая наизусть', emoji: '📚',
    image: 'Про себя ты знаешь всё: детство, мама, триггеры, тип привязанности. Можешь читать лекции. А жизнь почему-то не в курсе.',
    recog: ['Третья книга по психологии за месяц', '«Я понимаю, почему так делаю», и делаешь так же', 'Новые инсайты уже не вдохновляют, а утомляют'],
    trick: 'понять и изменить — два разных вида спорта. На вопрос «почему я такая?» можно отвечать бесконечно. Сдвиг начинается с другого вопроса: «что я сделаю иначе в среду?»',
    hl: ['Сдвиг начинается с другого вопроса: «что я сделаю иначе в среду?»'],
    tags: ['Всё понимаю', 'Ничего не меняется', 'Ещё один курс'],
    plus: 'Ты отлично себя знаешь и не боишься смотреть внутрь.',
    minus: 'Ещё одна книга или курс про себя.',
    taskLabel: 'Задание', task: 'выбери одну ситуацию, которая повторяется, и сделай в ней одно маленькое «не как обычно».' },
};

/* ======================= Точки входа ======================= */

function doPost(e) {
  try {
    // Сообщения из чата с ботом (вебхук Telegram, см. setWebhook): адрес содержит секрет ?hook=...
    if (e.parameter && e.parameter.hook) {
      if (!CONFIG.BOT_TOKEN) note_('нет BOT_TOKEN');
      else if (e.parameter.hook !== hookSecret_()) note_('неверный секрет в адресе вебхука — запустите setWebhook() ещё раз');
      else {
        try { handleUpdate_(JSON.parse(e.postData.contents)); }
        catch (err) { console.error(err); note_('ошибка скрипта: ' + (err && err.message || err)); }
      }
      // Ответ через HtmlService: Telegram получает «200 OK» сразу. Ответ ContentService (json_) Apps Script отдаёт
      // переадресацией «302», Telegram считает это ошибкой, повторяет сообщения и копит очередь — новый «Старт» застревает
      return HtmlService.createHtmlOutput('ok');
    }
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

// Проверка настроек: откройте ссылку /exec в браузере — увидите, всё ли настроено
function doGet() {
  const out = { ok: true, service: 'khrenovo-test', token: !!CONFIG.BOT_TOKEN, steps_url: stepsUrl_(siteUrl_('')) || 'берётся с сайта: <сайт>/share/5_steps.pdf', meeting_url: !!CONFIG.MEETING_URL };
  if (CONFIG.BOT_TOKEN) {
    const me = tgApi_('getMe', {});
    out.bot = me.ok ? '@' + me.result.username : ('ошибка токена: ' + (me.description || ''));
  }
  try { out.sheet = sheet_().getName(); } catch (err) { out.sheet = 'ошибка: ' + err; }
  if (CONFIG.BOT_TOKEN) {   // подключён ли ответ на «Старт» (вебхук)
    const w = tgApi_('getWebhookInfo', {});
    const url = w.ok ? String(w.result.url || '') : '';
    out.start_reply = !url ? 'не подключён — запустите setWebhook()' : (url.indexOf('script.google.com') >= 0 ? 'подключён' : 'бот подключён к другому сервису: ' + url.replace(/\?.*$/, ''));
    if (url && CONFIG.WEBAPP_URL && url.replace(/\?.*$/, '') !== CONFIG.WEBAPP_URL) out.start_reply += ' (но на другой адрес /exec — запустите setWebhook())';
    else if (url && url.indexOf('hook=' + hookSecret_()) < 0) out.start_reply += ' (но со старым секретом — запустите setWebhook())';
    if (w.ok && w.result.last_error_message) out.webhook_last_error = w.result.last_error_message + ' (' + new Date(w.result.last_error_date * 1000).toISOString() + ')';
    if (w.ok) out.webhook_pending = w.result.pending_update_count;
    out.last_start = PropertiesService.getScriptProperties().getProperty('last_start') || 'ещё не было';
  }
  return json_(out);
}

/* ======================= Ответ на «Старт» ======================= */
// Приветствие после «Старт» и надпись на кнопке. Меняйте текст здесь (\n — перенос строки).
const START_TEXT = 'Вроде всё есть, а радости нет? Почему же так?\n\n' +
  'У этого может быть 6 разных причин. Это скрытые паттерны, которые незаметно управляют твоими решениями и состоянием.\n\n' +
  'Ответь на 12 вопросов — это займёт 5 минут. В конце ты получишь:\n' +
  '— свой тип и то, что на самом деле с тобой происходит;\n' +
  '— свою сильную сторону и то, что точно не поможет;\n' +
  '— первое задание, с которого можно начать уже на этой неделе;\n' +
  '— бонус: PDF «5 шагов к жизни, которую хочется жить».\n\n' +
  'Тест создала Ольга Ельчинская, коуч и психолог-консультант.';
const START_BUTTON = 'Узнать свою причину';

function handleUpdate_(u) {
  const m = u && u.message;
  if (!m || !m.chat || m.chat.type !== 'private' || typeof m.text !== 'string') return;
  // Telegram может прислать то же сообщение ещё раз (повтор после сбоя) — отвечаем один раз
  const cache = CacheService.getScriptCache(), key = 'upd_' + u.update_id;
  if (cache.get(key)) return;
  cache.put(key, '1', 21600);
  const cmd = m.text.match(/^\/start(?:@\w+)?(?:\s+(\S+))?/);
  if (!cmd) return;   // на другие сообщения бот не отвечает
  const site = siteUrl_('');
  if (!site) { note_('не задан CONFIG.SITE_URL — некуда вести кнопку'); return; }
  // Метка из ссылки t.me/<бот>?start=<метка> передаётся в тест и попадёт в колонку «Источник»
  const src = cleanSrc_(cmd[1]);
  const r = tgApi_('sendMessage', { chat_id: String(m.chat.id), text: START_TEXT,
    reply_markup: JSON.stringify({ inline_keyboard: [[{ text: START_BUTTON, web_app: { url: site + (src ? '?src=' + src : '') } }]] }) });
  note_(r.ok ? 'ответ отправлен' + (src ? ' (метка ' + src + ')' : '') : 'Telegram отклонил ответ: ' + (r.description || 'неизвестная ошибка'));
}
// Итог последнего «Старт» — виден по ссылке /exec в поле last_start
function note_(s) {
  console.log('Старт: ' + s);
  PropertiesService.getScriptProperties().setProperty('last_start', Utilities.formatDate(new Date(), 'Europe/Moscow', 'dd.MM.yyyy HH:mm:ss') + ' — ' + s);
}

// Подключить ответ на «Старт»: запустите один раз вручную ПОСЛЕ развертывания (и после «Новое развертывание», если менялся адрес /exec).
// Повторный запуск безопасен: он же сбрасывает застрявшую очередь сообщений (drop_pending_updates)
function setWebhook() {
  const url = CONFIG.WEBAPP_URL || ScriptApp.getService().getUrl();
  if (!/\/exec$/.test(url || '')) throw new Error('Укажите CONFIG.WEBAPP_URL — адрес веб-приложения, оканчивается на /exec');
  const prev = tgApi_('getWebhookInfo', {});
  if (prev.ok && prev.result.url && prev.result.url.indexOf('script.google.com') < 0)
    throw new Error('Бот уже подключён к другому сервису (' + prev.result.url + '). Если подключить скрипт, тот сервис перестанет получать сообщения. Отключите его там или вызовите deleteWebhook()');
  const r = tgApi_('setWebhook', { url: url + '?hook=' + hookSecret_(), allowed_updates: JSON.stringify(['message']), drop_pending_updates: 'true' });
  console.log(JSON.stringify(r));
}
// Отключить ответ на «Старт»
function deleteWebhook() { console.log(JSON.stringify(tgApi_('deleteWebhook', {}))); }
// Секрет в адресе вебхука, чтобы чужие запросы не выдавали себя за Telegram (берётся из токена бота)
function hookSecret_() {
  return Utilities.computeHmacSha256Signature('webhook', CONFIG.BOT_TOKEN)
    .map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('').slice(0, 32);
}
function cleanSrc_(s) { return String(s || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64); }

/* ======================= Обработчики ======================= */

function handleSubmit_(req, auth) {
  const answers = (req.answers || []).map(String);
  if (answers.length !== 12 || answers.some(a => CODES.indexOf(a) < 0)) return { ok: false, error: 'bad_answers' };
  const res = scoreAnswers_(answers);
  const t = TYPES[res.type];
  const user = auth ? auth.user : {};
  // Защита от повторной отправки одних и тех же данных: не чаще раза в 30 секунд на пользователя
  if (req.resend && user.id) {   // повтор после того, как участница разрешила боту писать ей
    const r = sendResultToChat_(user, res.type, siteUrl_(req.siteUrl), Number(req.seconds) || 0, req.card);
    return { ok: true, type: t.name, sentToChat: r.ok, chatError: r.ok ? '' : r.error };
  }
  if (user.id) {
    const cache = CacheService.getScriptCache(), key = 'sub_' + user.id;
    if (cache.get(key)) return { ok: true, type: t.name, sentToChat: true, duplicate: true };
    cache.put(key, '1', 30);
  }

  // 1. В таблицу (сначала, чтобы участник сохранился, даже если Telegram ответит ошибкой)
  const link = user.username ? 'https://t.me/' + user.username : (user.id ? 'tg://user?id=' + user.id : '');
  const scores = CODES.map(k => `${k}:${res.scores[k]}`).join(' ');
  const row = [new Date(), user.id ? String(user.id) : '', user.username ? '@' + user.username : '',
    clip_(user.first_name), clip_(user.last_name), clip_(user.language_code), link,
    t.name, scores, answers.join(''),
    // Источник: метка из ссылки t.me/<бот>?start=... (передаётся через кнопку бота «Узнать свою причину» как ?src=...), старые ссылки ?startapp=... тоже учитываются
    auth ? (auth.start_param || cleanSrc_(req.src) || 'telegram') : 'браузер', clip_(req.platform), '', ''];
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let rowNum;
  // Апостроф в начале — чтобы таблица считала «+7…», «@user», «=…» текстом, а не формулой
  try { const sh = sheet_(); sh.appendRow(row.map(v => typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v)); rowNum = sh.getLastRow(); }
  finally { lock.releaseLock(); }

  // 2. В чат с ботом: карточка с подписью → PDF → сообщение с кнопками
  let sent = '', error = '';
  if (auth && user.id && CONFIG.BOT_TOKEN) {
    const r = sendResultToChat_(user, res.type, siteUrl_(req.siteUrl), Number(req.seconds) || 0, req.card);
    sent = r.ok ? 'да' : 'ошибка: ' + r.error;
    error = r.ok ? '' : r.error;
    sheet_().getRange(rowNum, HEADERS.indexOf('Отправлено в чат') + 1).setValue(sent);
  } else if (auth && !CONFIG.BOT_TOKEN) {
    error = 'в скрипте не задан BOT_TOKEN';
  }
  return { ok: true, type: t.name, sentToChat: sent === 'да', chatError: error };
}

// Повторно прислать PDF по запросу action: "pdf" (кнопку в приложении убрали в v3, обработчик оставлен)
function handlePdf_(req, auth) {
  if (!auth || !auth.user.id) return { ok: false, error: 'telegram_only' };
  const code = CODES.indexOf(req.type) >= 0 ? req.type : null;
  if (!code) return { ok: false, error: 'bad_type' };
  const r = tgApi_('sendDocument', { chat_id: String(auth.user.id),
    document: buildPdf_(code, siteUrl_(req.siteUrl), req.card), caption: 'Твой результат в PDF 📎' });
  return r.ok ? { ok: true } : { ok: false, error: r.description || 'telegram_error' };
}

function sendResultToChat_(user, code, site, seconds, cardB64) {
  const t = TYPES[code], chat = String(user.id);
  const img = cardImage_(code, site, cardB64);
  const caption = resultCaption_(code, seconds);
  let r = img
    ? tgApi_('sendPhoto', { chat_id: chat, photo: img, caption: caption, parse_mode: 'HTML' })
    : tgApi_('sendMessage', { chat_id: chat, text: caption, parse_mode: 'HTML' });
  if (!r.ok) return { ok: false, error: r.description || 'telegram_error' };

  tgApi_('sendMessage', { chat_id: chat, text: resultDetails_(code), parse_mode: 'HTML' });

  try {
    tgApi_('sendDocument', { chat_id: chat, document: buildPdf_(code, site, cardB64),
      caption: 'Твой результат в PDF 📎 Сохрани, чтобы вернуться к заданию' });
  } catch (err) { console.error('PDF', err); }

  const kb = [];
  const steps = stepsUrl_(site);
  if (steps) kb.push([{ text: '🎁 Получить 5 шагов', url: steps }]);
  if (site) kb.push([{ text: 'Открыть результат', web_app: { url: site + '?r=' + LATIN[code] } }]);
  const bot = botUsername_();
  // Делимся страницей share.html: у неё в превью веер карточек; без сайта — прямой ссылкой на бота
  // Метка bot_share попадёт в колонку «Источник» у тех, кто пришёл по этой кнопке
  const shareUrl = site ? site + 'share.html?src=bot_share' : 'https://t.me/' + bot + '?start=bot_share';
  if (bot || site) kb.push([{ text: 'Поделиться с подругой', url: 'https://t.me/share/url?url=' + encodeURIComponent(shareUrl) +
    '&text=' + encodeURIComponent(shareText_(t)) }]);
  tgApi_('sendMessage', { chat_id: chat, parse_mode: 'HTML',
    text: 'Ты только что сделала первый шаг моего метода: нашла свою причину. Ещё четыре шага в PDF, забирай 👇\n\nСохрани карточку и поделись в сторис — пусть подруги тоже узнают свою причину ⤵️',
    reply_markup: kb.length ? JSON.stringify({ inline_keyboard: kb }) : '' });
  return { ok: true };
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

/* ======================= Тексты для чата ======================= */
function resultCaption_(code, seconds) {
  const t = TYPES[code];
  const head = seconds > 0 ? `<b>Тест пройден!</b> Ты справилась ${durationText_(seconds)}` : '<b>Тест пройден!</b>';
  return [
    head, '',
    'Твоё «хреново»',
    `<b>${esc_(t.name.toUpperCase())}</b>`,
    `<i>${esc_(t.image)}</i>`, '',
    `💠 <i>Узнаёшь?</i> — ${t.recog.map(esc_).join(' • ')}`,
  ].join('\n');
}
function resultDetails_(code) {
  const t = TYPES[code];
  return [
    `💠 <b>Фишка</b> — ${esc_(t.trick)}`, '',
    `💠 <b>${esc_(t.taskLabel)}</b> — ${esc_(t.task)}`, '',
    'И да: «всё есть, а мне хреново» — это не неблагодарность, это информация.', '',
    '<i>Авторский тест для самоисследования, не диагноз.</i>',
  ].join('\n');
}
// Сообщение для подруги (такое же, как в index.html → shareText)
function shareText_(t) {
  return 'Прошла тест — у меня «' + t.name + '». Попало прямо в точку. А почему тебе так хреново?';
}
function durationText_(sec) {
  if (sec < 60) return 'меньше чем за минуту';
  const m = Math.round(sec / 60), d = m % 10, dd = m % 100;
  const w = (d === 1 && dd !== 11) ? 'минуту' : (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) ? 'минуты' : 'минут';
  return 'за ' + m + ' ' + w;
}

/* ======================= Картинка и PDF ======================= */
// Картинка карточки: сначала ваш файл cards/<имя>.jpg с сайта, иначе карточка, нарисованная приложением
function cardImage_(code, site, cardB64) {
  if (site && TYPES[code].img) {
    try {
      const r = UrlFetchApp.fetch(site + CONFIG.CARDS_DIR + TYPES[code].img, { muteHttpExceptions: true, followRedirects: true });
      const ct = String(r.getHeaders()['Content-Type'] || r.getHeaders()['content-type'] || '');
      if (r.getResponseCode() === 200 && /^image\//.test(ct)) return r.getBlob().setName('card.jpg');
    } catch (err) { console.error('card fetch', err); }
  }
  if (cardB64) return Utilities.newBlob(Utilities.base64Decode(cardB64), 'image/jpeg', 'card.jpg');
  return null;
}

function buildPdf_(code, site, cardB64) {
  const t = TYPES[code];
  const img = cardImage_(code, site, cardB64);
  const imgTag = img ? `<img src="data:${img.getContentType()};base64,${Utilities.base64Encode(img.getBytes())}" width="240" style="border:1px solid #e3dfe0">` : '';
  const date = Utilities.formatDate(new Date(), 'Europe/Moscow', 'dd.MM.yyyy');
  // Стиль экрана результата. Конвертер Google понимает только простую вёрстку: таблицы, цвета, рамки — без flex и веб-шрифтов
  const SERIF = "font-family:Georgia,'Times New Roman',serif;font-weight:normal";
  const LBL = 'font-size:7.5pt;font-weight:bold;letter-spacing:2px;text-transform:uppercase';
  const task = String(cap_(t.task)).replace(/([?!])»\.$/, '$1»');
  // Главная фраза — в плашке (фон #efdfe2, текст бордо)
  let trick = esc_(cap_(t.trick));
  (t.hl || []).forEach(p => { const e = esc_(p); if (p && trick.indexOf(e) >= 0) trick = trick.replace(e, `<span style="background:#efdfe2;color:#6e1f2e;font-weight:bold">${e}</span>`); });
  const tags = (t.tags || []).map((s, i, a) => i === a.length - 1
    ? `<span style="background:#6e1f2e;color:#ffffff;border:1px solid #6e1f2e;padding:2px 8px;font-size:9pt">${esc_(s)}</span>`
    : `<span style="background:#fbfaf8;border:1px solid #e3dfe0;padding:2px 8px;font-size:9pt">${esc_(s)}</span>`).join(' ');
  const html = `<html><head><meta charset="utf-8"><style>@page{margin:14mm 14mm}</style></head>
    <body style="font-family:Arial,sans-serif;color:#1c1a1d;font-size:11pt;line-height:1.45;background:#f7f5f2">
    <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:18px"><tr>
      <td style="${SERIF};font-size:14pt">Почему тебе так <i>хреново</i>?</td>
      <td align="right" style="${LBL};color:#615c63;white-space:nowrap">${date}</td></tr></table>
    <table width="100%" cellpadding="0" cellspacing="0"><tr>
      ${imgTag ? `<td width="264" valign="top">${imgTag}</td>` : ''}
      <td valign="top">
        <div style="${LBL};color:#615c63;margin-bottom:4px">Твой тип</div>
        <div style="${SERIF};font-size:26pt;line-height:1.1;margin:0 0 10px">${esc_(t.name)}</div>
        ${tags ? `<div style="margin:0 0 10px;line-height:2">${tags}</div>` : ''}
        <div style="${SERIF};font-size:14.5pt;line-height:1.3;padding-bottom:12px;border-bottom:1px solid #e3dfe0">${esc_(t.image)}</div>
        <div style="${LBL};color:#615c63;margin:14px 0 4px">Узнаёшь?</div>
        <table cellpadding="0" cellspacing="0">${t.recog.map(r =>
          `<tr><td valign="top" width="22" style="color:#c8102e;font-weight:bold;padding:3px 0">—</td><td style="padding:3px 0">${esc_(r)}</td></tr>`).join('')}</table>
      </td></tr></table>
    <div style="${LBL};color:#615c63;margin:26px 0 6px">Что с тобой происходит</div>
    <div style="font-size:12pt;line-height:1.6">${trick}</div>
    ${t.plus && t.minus ? `<table width="100%" cellpadding="0" cellspacing="0" style="margin-top:18px"><tr>
      <td width="49%" valign="top" style="background:#ffffff;border:1px solid #6e1f2e;padding:12px 14px">
        <div style="${LBL};color:#c8102e;margin-bottom:5px">+ Твоя сила</div><div style="font-size:10.5pt">${esc_(t.plus)}</div></td>
      <td width="2%"></td>
      <td width="49%" valign="top" style="background:#efece8;padding:12px 14px">
        <div style="${LBL};color:#615c63;margin-bottom:5px">× Не поможет</div><div style="font-size:10.5pt">${esc_(t.minus)}</div></td>
      </tr></table>` : ''}
    <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:18px"><tr>
      <td style="background:#dfe9f2;padding:16px 20px 18px">
        <div style="${LBL};color:#33607f;margin-bottom:6px">${esc_(t.taskLabel)}</div>
        <div style="font-size:13pt;font-weight:bold;line-height:1.4">${esc_(task)}</div></td></tr></table>
    <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:26px"><tr>
      <td style="background:#f1e6e8;border-top:2px solid #6e1f2e;padding:22px 24px 20px">
        <div style="width:22px;border-top:2px solid #c8102e;margin-bottom:12px;font-size:1px">&nbsp;</div>
        <div style="${SERIF};font-size:18pt;line-height:1.25;margin-bottom:10px">«Всё есть, а мне хреново» — это не неблагодарность. Это информация.</div>
        <div style="font-size:10.5pt;color:#615c63">Ты только что сделала первый шаг моего метода: нашла свою причину. Ещё четыре шага — в PDF «5 шагов к жизни, которую хочется жить».</div>
        ${stepsUrl_(site) ? `<div style="font-size:10pt;color:#6e1f2e;font-weight:bold;margin-top:6px">Забрать 5 шагов: <a href="${esc_(stepsUrl_(site))}" style="color:#6e1f2e">${esc_(stepsUrl_(site))}</a></div>` : ''}
        <div style="font-size:8pt;color:#615c63;margin-top:14px">Авторский тест для самоисследования, не диагноз</div></td></tr></table>
    </body></html>`;
  return Utilities.newBlob(html, 'text/html', 'result.html').getAs('application/pdf')
    // Имя файла только латиницей: кириллицу и «—» Apps Script передаёт так, что Telegram может не узнать в файле PDF
    .setName('khrenovo-' + t.img.replace(/\.\w+$/, '') + '.pdf');
}

/* ======================= Вспомогательное ======================= */
function siteUrl_(u) {
  u = String(u || '');
  if (CONFIG.SITE_URL) u = CONFIG.SITE_URL;
  if (!/^https:\/\/[^\s"'<>]+$/.test(u)) return '';
  u = u.split('#')[0].split('?')[0];
  return u.endsWith('/') ? u : u.replace(/[^/]*$/, '');
}
function botUsername_() {
  const cache = CacheService.getScriptCache();
  let u = cache.get('bot_username');
  if (!u) { const me = tgApi_('getMe', {}); u = me.ok ? me.result.username : ''; if (u) cache.put('bot_username', u, 21600); }
  return u;
}
// Ссылка на PDF «5 шагов»: из CONFIG.STEPS_URL, иначе файл share/5_steps.pdf на сайте с тестом
function stepsUrl_(site) { return CONFIG.STEPS_URL || (site ? site + 'share/5_steps.pdf' : ''); }
function cap_(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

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
  sheet_();   // создаст лист с заголовками, если его нет или он пустой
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
  const sh = ss.getSheetByName(CONFIG.SHEET_NAME) || ss.insertSheet(CONFIG.SHEET_NAME);
  if (sh.getLastRow() === 0) {   // новый или пустой лист — сразу ставим заголовки
    sh.appendRow(HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold').setBackground('#FBE3E3');
  }
  return sh;
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function esc_(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function clip_(s) { return s == null ? '' : String(s).trim().slice(0, 200); }
