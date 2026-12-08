const $ = (id) => document.getElementById(id);
let videoUrl = null;
let busy = false;

// localStorage yopiq bo'lsa ham ilova ishlayveradi
const store = {
    mem: {},
    get(k) { try { return localStorage.getItem(k); } catch { return this.mem[k] || null; } },
    set(k, v) { this.mem[k] = v; try { localStorage.setItem(k, v); } catch {} },
    del(k) { delete this.mem[k]; try { localStorage.removeItem(k); } catch {} }
};

/* ---------- Tillar: O'zbekcha (uz) va Qoraqalpoqcha (kaa, lotin) ---------- */
const I18N = {
    uz: {
        subtitle: "Kiberpunk uslubidagi qisqa metrajli (9:16) videolarni sun'iy intellekt yordamida yarating.",
        passPh: 'Parol (8+ belgi, harf va raqam)', login: 'Kirish', register: "Ro'yxatdan o'tish", logout: 'Chiqish', credits: 'Kredit',
        tabVideo: 'Video', tabChat: 'AI Chat Pro', tabPrompt: 'Prompt',
        videoPh: 'Video uchun tavsif yozing (masalan: Cyberpunk street at night, neon lights...)',
        generate: 'Videoni Yaratish ({0} kredit)', durLabel: '{0} s', wait: 'Kutilmoqda...', needVideoPrompt: 'Avval video tavsifini yozing',
        generating: 'Video yaratilmoqda... {0} soniya. Sahifani yopmang.', ready: 'Video tayyor! Saqlab qolish uchun yuklab oling.',
        download: 'MP4 yuklab olish',
        chatPh: 'Savolingizni yozing...', send: 'Yuborish', stop: "To'xtatish", copy: 'Nusxalash', copied: 'Nusxalandi', clear: 'Tozalash',
        deep: 'Deep Thinking', thinking: "O'ylanmoqda...", chatEmpty: 'Savolingizni yozing, AI javob beradi.',
        ideaPh: "G'oyangizni qisqa yozing", kindVideo: 'Video', kindImage: 'Rasm', peMake: 'Prompt yaratish',
        peUse: "Videoga qo'llash", peUsed: 'Prompt video bo\'limiga qo\'yildi', peNeg: 'Negative prompt', peTips: 'Maslahatlar', peAspect: 'Format',
        peNeedIdea: "Avval g'oyani yozing", truncated: 'Javob uzunligi sababli qisqartirildi.',
        errNet: 'Server bilan aloqa uzildi. Internetni tekshiring.', errGeneric: 'Xatolik yuz berdi', cut: 'Javob uzilib qoldi',
        PRO_REQUIRED: 'Deep Thinking faqat faol Pro obunada ishlaydi',
        RATE: "So'rovlar ko'p yoki limit tugadi. Biroz kutib, qayta urinib ko'ring.",
        AI_DOWN: 'AI hozircha ulanmagan', AI_ERR: 'AI javob berishda xatolik yuz berdi', BAD_INPUT: "Matn noto'g'ri yoki juda uzun",
        DAILY: "Bugungi chat limiti tugadi. Ertaga qayta urinib ko'ring yoki Pro oling.", BUSY: "Avvalgi video hali tayyor bo'lmadi", NO_JOB: "Video topilmadi yoki muddati o'tgan", jobWait: 'Video yaratilmoqda...',
        waking: "Server uyg'onmoqda, bu 30-60 soniya olishi mumkin...", proUntil: 'Pro: {0} gacha', freePlan: 'Bepul', chatLeft: 'Bugun chat: {0} ta qoldi',
        deepProOnly: 'Deep Thinking faqat Pro obunada', VIDEO_OFF: "Video xizmati hozircha o'chiq", SERVER_BUSY: "Server band, 1-2 daqiqadan keyin urinib ko'ring", NOT_FOUND: 'Topilmadi',
        tabPlans: 'Tariflar', deepLeft: 'Deep: {0} ta', generateFree: 'Videoni yaratish · tekin', videoLeft: 'Bugun tekin video: {0} ta qoldi',
        DEEP_DAILY: "Bugungi Deep Thinking limiti tugadi. Oddiy rejimda davom eting.", VIDEO_DAILY: "Bugungi tekin video limiti tugadi. Ertaga yana urinib ko'ring.",
        BUDGET: "Bugungi video limiti butun sayt bo'yicha tugadi. Ertaga qayta urinib ko'ring.", NO_CREDITS: 'Kredit yetarli emas. Tariflar bo\'limiga qarang.',
        plFree: 'Bepul', plPro: 'Pro', plMonth: "{0} so'm / oy", plYear: "yoki {0} so'm / yil", plChat: 'Kuniga {0} ta chat', plDeep: 'Kuniga {0} ta Deep Thinking',
        plNoDeep: "Deep Thinking yo'q", plVideoFree: 'Kuniga {0} ta tekin video', plCredits: "Oyiga {0} video kredit", plWelcome: "Boshida {0} kredit sovg'a",
        plVideo: 'Video modellar', plFreeBadge: 'tekin', plPacks: 'Kredit paketlari', plPackRow: "{0} kredit: {1} so'm",
        plPay: "To'lov: pul o'tkazib, emailingizni yozing. Admin hisobingizga Pro yoki kredit qo'shadi.", plContact: "Admin bilan bog'lanish", plYourEmail: 'Sizning emailingiz: {0}',
        plSec: '{0} s', plCr: '{0} kr', plTrial: "Yangi foydalanuvchiga {0} kun tekin", plProVideo: 'Oyiga {0} ta tekin video (istalgan model)', plProAll: 'Hammasi tekin', proVideoLeft: 'Pro: bu oy {0} ta tekin video qoldi', generatePro: 'Videoni yaratish · Pro tekin'
    },
    kaa: {
        subtitle: 'Kiberpank stilindegi qısqa metrajlı (9:16) videolardı jasalma intellekt járdeminde jaratıń.',
        passPh: 'Parol (8+ belgi, hárip hám san)', login: 'Kiriw', register: 'Dizimnen ótiw', logout: 'Shıǵıw', credits: 'Kredit',
        tabVideo: 'Video', tabChat: 'AI Chat Pro', tabPrompt: 'Prompt',
        videoPh: 'Video ushın sıpatlama jazıń (mısalı: Cyberpunk street at night, neon lights...)',
        generate: 'Videonı jaratıw ({0} kredit)', durLabel: '{0} s', wait: 'Kútilmekte...', needVideoPrompt: 'Aldın video sıpatlamasın jazıń',
        generating: 'Video jaratılmaqta... {0} sekund. Betti jabpań.', ready: 'Video tayın! Saqlap qoyıw ushın júklep alıń.',
        download: 'MP4 júklep alıw',
        chatPh: 'Sorawıńızdı jazıń...', send: 'Jiberiw', stop: 'Toqtatıw', copy: 'Kóshirip alıw', copied: 'Kóshirildi', clear: 'Tazalaw',
        deep: 'Deep Thinking', thinking: 'Oylanbaqta...', chatEmpty: 'Sorawıńızdı jazıń, AI juwap beredi.',
        ideaPh: 'Ideyańızdı qısqa jazıń', kindVideo: 'Video', kindImage: 'Súwret', peMake: 'Prompt jaratıw',
        peUse: 'Videoǵa qollanıw', peUsed: 'Prompt video bólimine qoyıldı', peNeg: 'Negative prompt', peTips: 'Keńesler', peAspect: 'Formatı',
        peNeedIdea: 'Aldın ideyańızdı jazıń', truncated: 'Juwap uzınlıǵı sebepli qısqartıldı.',
        errNet: 'Server menen baylanıs úzildi. Internetti tekserip kóriń.', errGeneric: 'Qátelik júz berdi', cut: 'Juwap úzilip qaldı',
        PRO_REQUIRED: 'Deep Thinking tek aktiv Pro abunada isleydi',
        RATE: 'Sorawlar kóp yamasa limit pitti. Azıraq kútip, qayta urınıp kóriń.',
        AI_DOWN: 'AI házirshe ulanbaǵan', AI_ERR: 'AI juwap beriwde qátelik júz berdi', BAD_INPUT: 'Tekst nadurıs yamasa júdá uzın',
        DAILY: 'Búgingi chat limiti pitti. Erteń qayta urınıp kóriń yamasa Pro alıń.', BUSY: 'Aldıńǵı video áli tayın bolmadı', NO_JOB: 'Video tabılmadı yamasa múddeti ótken', jobWait: 'Video jaratılmaqta...',
        waking: 'Server oyanbaqta, bul 30-60 sekund alıwı múmkin...', proUntil: 'Pro: {0} shekem', freePlan: 'Biypul', chatLeft: 'Búgin chat: {0} qaldı',
        deepProOnly: 'Deep Thinking tek Pro abunada', VIDEO_OFF: 'Video xızmeti házirshe óshirilgen', SERVER_BUSY: 'Server bánt, 1-2 minuttan soń urınıp kóriń', NOT_FOUND: 'Tabılmadı',
        tabPlans: 'Tarifler', deepLeft: 'Deep: {0}', generateFree: 'Videonı jaratıw · biypul', videoLeft: 'Búgin biypul video: {0} qaldı',
        DEEP_DAILY: 'Búgingi Deep Thinking limiti pitti. Ápiwayı rejimde dawam etiń.', VIDEO_DAILY: 'Búgingi biypul video limiti pitti. Erteń qayta urınıp kóriń.',
        BUDGET: 'Búgingi video limiti pútkil sayt boyınsha pitti. Erteń qayta urınıp kóriń.', NO_CREDITS: 'Kredit jetkiliksiz. Tarifler bólimine qarań.',
        plFree: 'Biypul', plPro: 'Pro', plMonth: "{0} so'm / ay", plYear: "yamasa {0} so'm / jıl", plChat: 'Kúnine {0} chat', plDeep: 'Kúnine {0} Deep Thinking',
        plNoDeep: 'Deep Thinking joq', plVideoFree: 'Kúnine {0} biypul video', plCredits: 'Ayına {0} video kredit', plWelcome: 'Basında {0} kredit sawǵa',
        plVideo: 'Video modeller', plFreeBadge: 'biypul', plPacks: 'Kredit paketleri', plPackRow: "{0} kredit: {1} so'm",
        plPay: "Tólem: pul ótkerip, emailıńızdı jazıń. Admin esabıńızǵa Pro yamasa kredit qosadı.", plContact: 'Admin menen baylanısıw', plYourEmail: 'Sizdiń emailıńız: {0}',
        plSec: '{0} s', plCr: '{0} kr', plTrial: 'Jańa paydalanıwshıǵa {0} kún biypul', plProVideo: 'Ayına {0} biypul video (qálegen model)', plProAll: 'Hámmesi biypul', proVideoLeft: 'Pro: bul ay {0} biypul video qaldı', generatePro: 'Videonı jaratıw · Pro biypul'
    }
};
let lang = store.get('lang') === 'kaa' ? 'kaa' : 'uz';
const t = (k, ...a) => (I18N[lang][k] ?? I18N.uz[k] ?? k).replace(/\{(\d+)\}/g, (_, i) => a[i]);

function applyLang() {
    document.documentElement.lang = lang;
    $('langBtn').textContent = lang === 'kaa' ? 'QQ' : 'UZ';
    document.querySelectorAll('[data-i]').forEach((el) => { el.textContent = t(el.dataset.i); });
    document.querySelectorAll('[data-i-ph]').forEach((el) => { el.placeholder = t(el.dataset.iPh); });
    renderCredits();
    renderDur();
    renderChat();
    $('sendBtn').textContent = chatBusy ? t('stop') : t('send');
}

function toggleLang() {
    lang = lang === 'uz' ? 'kaa' : 'uz';
    store.set('lang', lang);
    applyLang();
}

/* ---------- Umumiy ---------- */
function setStatus(text, isError = false) {
    $('statusText').textContent = text;
    $('statusText').classList.toggle('error', isError);
}

// Serverdan olingan hisob holati (kredit, Pro, chat qoldig'i)
let me = null;

function renderCredits() {
    const credits = store.get('credits'); // video va /api/me ikkalasi ham shu yerga yozadi
    const parts = [];
    if (credits !== null && credits !== undefined) parts.push(`${t('credits')}: ${credits}`);
    if (me) {
        if (me.isAdmin) parts.push('Admin');
        else if (me.isPro && me.proExpiresAt) parts.push(t('proUntil', new Date(me.proExpiresAt).toLocaleDateString()));
        else parts.push(t('freePlan'));
    }
    $('creditsText').textContent = parts.join(' · ');
    const has = (v) => v !== null && v !== undefined;
    const left = [];
    if (me && has(me.chatLeft)) left.push(t('chatLeft', me.chatLeft));
    if (me && has(me.deepLeft) && (me.isPro || me.isAdmin)) left.push(t('deepLeft', me.deepLeft));
    $('chatLeft').textContent = left.join(' · ');
    renderDeep();
    renderProviders();
    renderDur();
    renderPlans();
}

/* ---------- Chat modeli: Claude yoki GPT ---------- */
let provider = store.get('provider') === 'gpt' ? 'gpt' : 'claude';

function renderProviders() {
    const p = me?.providers || { claude: true, gpt: true };
    // Faqat ishlayotgan provayder ko'rsatiladi; ikkalasi ham bo'lsa, foydalanuvchi tanlaydi
    if (!p[provider] && p[provider === 'gpt' ? 'claude' : 'gpt']) provider = provider === 'gpt' ? 'claude' : 'gpt';
    const box = $('providerBox');
    box.hidden = !(p.claude && p.gpt);
    box.querySelectorAll('.chip').forEach((c) => {
        c.classList.toggle('active', c.dataset.provider === provider);
        c.disabled = chatBusy;
    });
}

// Pro bo'lmasa Deep Thinking o'chiriladi (xatoni kutib o'tirmasdan)
function renderDeep() {
    const allowed = !me || me.isPro || me.isAdmin;
    const box = $('deepToggle');
    if (!allowed) box.checked = false;
    box.disabled = chatBusy || !allowed;
    box.closest('label').title = allowed ? '' : t('deepProOnly');
}

async function refreshMe() {
    if (!store.get('token')) { me = null; return; }
    try {
        const data = await request('/api/me', { method: 'GET' });
        me = data;
        store.set('credits', data.credits);
    } catch {}
    renderCredits();
}

function render() {
    const loggedIn = Boolean(store.get('token'));
    $('authForm').hidden = loggedIn;
    $('studio').hidden = !loggedIn;
    renderCredits();
}

function clearVideo() {
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    videoUrl = null;
    $('resultContainer').replaceChildren();
}

function logout() {
    store.del('videoJob');
    store.del('token');
    store.del('credits');
    store.del('chat'); // umumiy telefonda suhbat boshqaga ko'rinmasligi uchun
    chat = [];
    historyLoaded = false;
    me = null;
    clearVideo();
    renderChat();
    render();
}

function apiError(code, message) {
    const e = new Error((code && I18N[lang][code]) || message || t('errGeneric'));
    e.code = code;
    return e;
}

// Token yo'q yoki eskirgan bo'lsa, qayta kirish
function authFailed(token, status, message) {
    if (token && (status === 401 || (status === 403 && /token/i.test(message || '')))) logout();
}

async function request(path, { method = 'POST', body, blob = false } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const token = store.get('token');
    if (token) headers.Authorization = `Bearer ${token}`;

    let res;
    try {
        res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch {
        throw new Error(t('errNet'));
    }
    if (blob && res.ok) return res.blob();
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
        const message = data?.error || `${t('errGeneric')} (${res.status})`;
        authFailed(token, res.status, message);
        throw apiError(data?.code, message);
    }
    return data;
}

const api = (path, body) => request(path, { body });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function auth(path) {
    if (!$('authForm').reportValidity()) return;
    $('loginBtn').disabled = $('registerBtn').disabled = true;
    setStatus(t('wait'));
    // Render bepul tarifida server uxlab qolsa, birinchi so'rov uzoq davom etadi
    const slow = setTimeout(() => setStatus(t('waking')), 4000);
    try {
        const data = await api(path, { email: $('emailInput').value, password: $('passwordInput').value });
        store.set('token', data.token);
        store.set('credits', data.credits);
        $('passwordInput').value = '';
        setStatus('');
        render();
        refreshMe();
        loadHistory();
    } catch (error) {
        setStatus(error.message, true);
    } finally {
        clearTimeout(slow);
        $('loginBtn').disabled = $('registerBtn').disabled = false;
    }
}

/* ---------- Nusxalash ---------- */
async function copyText(text, btn) {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch {}
    if (!ok) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        try { ok = document.execCommand('copy'); } catch {}
        ta.remove();
    }
    if (btn && ok) {
        const old = btn.textContent;
        btn.textContent = t('copied');
        setTimeout(() => { btn.textContent = old; }, 1500);
    }
}

function copyButton(getText) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'copy';
    b.textContent = t('copy');
    b.addEventListener('click', () => copyText(getText(), b));
    return b;
}

/* ---------- Video ---------- */
function showVideo(blob) {
    clearVideo();
    videoUrl = URL.createObjectURL(blob);

    const video = document.createElement('video');
    video.src = videoUrl;
    video.controls = true;
    video.playsInline = true;
    video.loop = true;

    const link = document.createElement('a');
    link.href = videoUrl;
    link.download = 'qalam-ai.mp4';
    link.textContent = t('download');

    $('resultContainer').append(video, link);
}

// Video modellar va davomiyliklar serverdan keladi (/api/video-config)
let vidModels = [{ id: 'default', name: '', desc: '', prices: [{ seconds: 6, credits: 0 }] }];
let vidModel = store.get('vidModel') || '';
let vidDur = Number(store.get('vidDur')) || 6;
let videoFree = true;

function chipRow(box, items, isActive, label, onPick) {
    box.replaceChildren();
    items.forEach((it) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `chip${isActive(it) ? ' active' : ''}`;
        b.append(label(it));
        b.disabled = busy;
        b.addEventListener('click', () => onPick(it));
        box.append(b);
    });
}

function renderDur() {
    if (!$('durBox')) return;
    const model = vidModels.find((m) => m.id === vidModel) || vidModels[0];
    vidModel = model.id;
    if (!model.prices.some((d) => d.seconds === vidDur)) vidDur = model.prices[0].seconds;

    const mbox = $('modelBox');
    mbox.hidden = vidModels.length < 2;
    chipRow(mbox, vidModels, (m) => m.id === vidModel, (m) => {
        const f = document.createDocumentFragment();
        const n = document.createElement('b');
        n.textContent = m.name;
        const d = document.createElement('small');
        d.textContent = m.desc;
        f.append(n, d);
        return f;
    }, (m) => { vidModel = m.id; store.set('vidModel', m.id); renderDur(); });

    const dbox = $('durBox');
    dbox.hidden = model.prices.length < 2;
    chipRow(dbox, model.prices, (d) => d.seconds === vidDur, (d) => t('durLabel', d.seconds),
        (d) => { vidDur = d.seconds; store.set('vidDur', String(vidDur)); renderDur(); });

    const cur = model.prices.find((d) => d.seconds === vidDur);
    const proFree = !videoFree && me && me.proVideoLeft > 0;
    $('generateBtn').textContent = videoFree ? t('generateFree') : proFree ? t('generatePro') : t('generate', cur.credits);
    const left = me && me.videoLeft !== null && me.videoLeft !== undefined && videoFree ? t('videoLeft', me.videoLeft)
        : me && me.proVideoLeft !== null && me.proVideoLeft !== undefined ? t('proVideoLeft', me.proVideoLeft) : '';
    $('videoLeft').textContent = left;
}

let videoEnabled = true;

async function loadVideoConfig() {
    try {
        const res = await fetch('/api/video-config');
        const data = await res.json();
        if (data?.success) {
            videoFree = data.free !== false;
            if (Array.isArray(data.models) && data.models.length) vidModels = data.models;
            else if (Array.isArray(data.durations) && data.durations.length) vidModels = [{ id: 'default', name: '', desc: '', prices: data.durations }];
            if (Number(data.maxPrompt) > 0) $('promptInput').maxLength = Number(data.maxPrompt);
            if (data.enabled === false) {
                // Video sozlanmagan: bo'lim yashiriladi, chat ochiladi
                videoEnabled = false;
                document.querySelector('.tab[data-tab="video"]').hidden = true;
                showTab('chat');
            }
        }
    } catch {}
    renderDur();
}

function setVideoBusy(v) {
    busy = v;
    $('generateBtn').disabled = $('logoutBtn').disabled = v;
    renderDur();
}

async function waitJob(id, start) {
    const tick = () => setStatus(`${t('generating', Math.floor((Date.now() - start) / 1000))}`);
    tick();
    const timer = setInterval(tick, 1000);
    let lock = null;
    try { lock = await navigator.wakeLock?.request('screen'); } catch {}
    let fails = 0;
    try {
        for (;;) {
            await sleep(4000);
            let j;
            try {
                j = await request(`/api/video-job/${id}`, { method: 'GET' });
                fails = 0;
            } catch (e) {
                if (e.code || ++fails >= 8) throw e; // vaqtinchalik tarmoq xatosi bo'lsa, davom etadi
                continue;
            }
            if (j.status === 'running') continue;
            if (j.remainingCredits != null) { store.set('credits', j.remainingCredits); renderCredits(); }
            store.del('videoJob');
            if (j.status === 'error') throw new Error(j.error || t('errGeneric'));
            showVideo(await request(`/api/video-file/${id}`, { method: 'GET', blob: true }));
            setStatus(t('ready'));
            return;
        }
    } finally {
        clearInterval(timer);
        lock?.release().catch(() => {});
    }
}

async function generate() {
    if (busy) return;
    const prompt = $('promptInput').value.trim();
    if (!prompt) return setStatus(t('needVideoPrompt'), true);

    setVideoBusy(true);
    try {
        const data = await api('/api/generate-video', { prompt, aspectRatio: '9:16', durationSeconds: vidDur, model: vidModel });
        store.set('credits', data.remainingCredits);
        store.set('videoJob', data.jobId);
        refreshMe();
        await waitJob(data.jobId, Date.now());
    } catch (error) {
        if (error.code === 'NO_JOB') store.del('videoJob');
        setStatus(error.message, true);
    } finally {
        setVideoBusy(false);
        refreshMe();
    }
}

// Sahifa yopilib qayta ochilsa, tugallanmagan videoni davom ettiradi
async function resumeVideoJob() {
    const id = store.get('videoJob');
    if (!id || !store.get('token') || busy) return;
    setVideoBusy(true);
    try {
        await waitJob(id, Date.now());
    } catch (error) {
        if (error.code === 'NO_JOB') store.del('videoJob');
        setStatus(error.message, true);
    } finally {
        setVideoBusy(false);
    }
}

/* ---------- Bo'limlar ---------- */
function showTab(name) {
    document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    ['video', 'chat', 'prompt', 'plans'].forEach((n) => { $(`tab-${n}`).hidden = n !== name; });
    setStatus('');
    if (name === 'chat') scrollChat(true);
    if (name === 'plans') loadPlans();
}

/* ---------- Tariflar ---------- */
let plans = null;
const fmt = (n) => Number(n).toLocaleString('uz-UZ').replace(/,/g, ' ');

async function loadPlans() {
    if (plans) return renderPlans();
    try {
        const res = await fetch('/api/plans');
        const data = await res.json();
        if (data?.success) plans = data;
    } catch {}
    renderPlans();
}

function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
}

function planCard(title, price, lines, highlight) {
    const c = el('div', `card plan${highlight ? ' hl' : ''}`);
    c.append(el('div', 'plan-name', title));
    if (price) c.append(el('div', 'plan-price', price));
    const ul = el('ul', 'pe-tips');
    lines.filter(Boolean).forEach((l) => ul.append(el('li', '', l)));
    c.append(ul);
    return c;
}

function renderPlans() {
    const box = $('plansBox');
    if (!box || !plans) return;
    const { free, pro } = plans.plans;
    const vf = plans.videoFree;
    const out = [];

    const grid = el('div', 'plan-grid');
    grid.append(
        planCard(t('plFree'), "0 so'm", [
            t('plChat', free.chatDaily), t('plNoDeep'),
            vf && free.videoDaily ? t('plVideoFree', free.videoDaily) : null,
            !vf && free.welcomeCredits ? t('plWelcome', free.welcomeCredits) : null
        ]),
        planCard(t('plPro'), t('plMonth', fmt(pro.priceMonthUZS)), [
            !vf && pro.videoMonthly ? t('plProAll') : null,
            pro.trialDays ? t('plTrial', pro.trialDays) : null,
            t('plYear', fmt(pro.priceYearUZS)),
            t('plChat', pro.chatDaily), t('plDeep', pro.deepDaily),
            vf && pro.videoDaily ? t('plVideoFree', pro.videoDaily) : null,
            !vf && pro.videoMonthly ? t('plProVideo', pro.videoMonthly) : null,
            !vf && pro.monthlyCredits ? t('plCredits', pro.monthlyCredits) : null
        ], true)
    );
    out.push(grid);

    if (plans.video?.length) {
        const v = el('div', 'card');
        v.append(el('div', 'plan-name', t('plVideo')));
        plans.video.forEach((m) => {
            const row = el('div', 'pe-field');
            row.append(el('b', '', `${m.name} · ${m.desc}`));
            const price = m.prices.map((p) => `${t('plSec', p.seconds)}: ${vf ? t('plFreeBadge') : t('plCr', p.credits)}`).join(' · ');
            row.append(el('div', '', price));
            v.append(row);
        });
        out.push(v);
    }

    if (!vf && plans.packs?.length) {
        const p = el('div', 'card');
        p.append(el('div', 'plan-name', t('plPacks')));
        const ul = el('ul', 'pe-tips');
        plans.packs.forEach((k) => ul.append(el('li', '', t('plPackRow', fmt(k.credits), fmt(k.uzs)))));
        p.append(ul);
        out.push(p);
    }

    const pay = el('div', 'card');
    pay.append(el('div', 'txt', t('plPay')));
    if (plans.payNote) pay.append(el('div', 'txt', plans.payNote));
    if (me?.email) pay.append(el('div', 'small', t('plYourEmail', me.email)));
    if (/^https:\/\//.test(plans.payContact || '')) {
        const a = el('a', 'neon-button pay-link', t('plContact'));
        a.href = plans.payContact;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        pay.append(a);
    } else if (plans.payContact) {
        pay.append(el('div', 'txt', plans.payContact));
    }
    out.push(pay);

    box.replaceChildren(...out);
}

/* ---------- AI Chat Pro ---------- */
let chat = [];
let chatBusy = false;
let chatCtrl = null;
try { chat = JSON.parse(store.get('chat') || '[]').filter((m) => m && typeof m.content === 'string'); } catch { chat = []; }

let historyLoaded = false;
// Boshqa qurilmada yoki brauzer tozalangandan keyin suhbat serverdan tiklanadi
async function loadHistory() {
    if (historyLoaded || chatBusy || !store.get('token')) return;
    try {
        const d = await request('/api/chat-history', { method: 'GET' });
        historyLoaded = true;
        if (chatBusy || !Array.isArray(d.messages) || !d.messages.length) return;
        chat = d.messages.filter((m) => m && typeof m.content === 'string').slice(-40);
        saveChat();
        renderChat();
        scrollChat(true);
    } catch {}
}

function saveChat() { store.set('chat', JSON.stringify(chat.slice(-40))); }

// Xavfsiz mini-markdown: faqat textContent ishlatiladi, HTML hech qachon qo'yilmaydi
function inlineMd(parent, text) {
    text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).forEach((p) => {
        if (!p) return;
        let n;
        if (p.length > 4 && p.startsWith('**') && p.endsWith('**')) {
            n = document.createElement('strong');
            n.textContent = p.slice(2, -2);
        } else if (p.length > 2 && p[0] === '`' && p.endsWith('`')) {
            n = document.createElement('code');
            n.className = 'inline';
            n.textContent = p.slice(1, -1);
        } else {
            n = document.createTextNode(p);
        }
        parent.append(n);
    });
}

function renderMarkdown(el, text) {
    let list = null;
    let para = null;
    for (const raw of text.split('\n')) {
        const line = raw.replace(/\s+$/, '');
        let m;
        if (!line.trim()) { list = null; para = null; continue; }
        if ((m = line.match(/^(#{1,3})\s+(.*)$/))) {
            list = null; para = null;
            const h = document.createElement('div');
            h.className = `md-h md-h${m[1].length}`;
            inlineMd(h, m[2]);
            el.append(h);
        } else if ((m = line.match(/^\s*[-*•]\s+(.*)$/)) || (m = line.match(/^\s*(\d+)[.)]\s+(.*)$/))) {
            const ordered = m.length === 3;
            const tag = ordered ? 'OL' : 'UL';
            if (!list || list.tagName !== tag) {
                list = document.createElement(tag.toLowerCase());
                if (ordered) list.start = Number(m[1]) || 1;
                el.append(list);
            }
            para = null;
            const li = document.createElement('li');
            inlineMd(li, ordered ? m[2] : m[1]);
            list.append(li);
        } else {
            list = null;
            if (!para) {
                para = document.createElement('div');
                para.className = 'txt';
                el.append(para);
            } else {
                para.append('\n');
            }
            inlineMd(para, line);
        }
    }
}

function renderBody(el, text) {
    el.replaceChildren();
    text.split('```').forEach((part, i) => {
        if (i % 2 === 0) {
            const clean = part.replace(/^\n+|\n+$/g, '');
            if (!clean) return;
            renderMarkdown(el, clean);
        } else {
            const nl = part.indexOf('\n');
            const name = nl >= 0 ? part.slice(0, nl).trim() : '';
            const code = (nl >= 0 ? part.slice(nl + 1) : part).replace(/\n$/, '');
            const box = document.createElement('div');
            box.className = 'code';
            const head = document.createElement('div');
            head.className = 'code-head';
            const label = document.createElement('span');
            label.textContent = name || 'code';
            head.append(label, copyButton(() => code));
            const pre = document.createElement('pre');
            const c = document.createElement('code');
            c.textContent = code;
            pre.append(c);
            box.append(head, pre);
            el.append(box);
        }
    });
}

function buildMessage(m) {
    const row = document.createElement('div');
    row.className = `msg ${m.role === 'user' ? 'user' : 'ai'}`;
    if (m.role === 'user') {
        const b = document.createElement('div');
        b.className = 'bubble';
        b.textContent = m.content;
        row.append(b);
        return { row };
    }
    const card = document.createElement('div');
    card.className = 'card';
    const head = document.createElement('div');
    head.className = 'card-head';
    const badge = document.createElement('span');
    badge.className = 'badge';
    const name = (m.provider || 'gpt') === 'claude' ? 'Claude' : 'GPT';
    badge.textContent = m.deep ? `${name} · Deep Thinking` : name;
    head.append(badge, copyButton(() => m.content));
    const body = document.createElement('div');
    body.className = 'card-body';
    card.append(head, body);
    row.append(card);
    return { row, body };
}

function scrollChat(force) {
    const log = $('chatLog');
    if (force || log.scrollHeight - log.scrollTop - log.clientHeight < 80) log.scrollTop = log.scrollHeight;
}

function renderChat() {
    const log = $('chatLog');
    log.replaceChildren();
    if (!chat.length) {
        const e = document.createElement('div');
        e.className = 'empty';
        e.textContent = t('chatEmpty');
        log.append(e);
        return;
    }
    chat.forEach((m) => {
        const { row, body } = buildMessage(m);
        if (body) renderBody(body, m.content);
        log.append(row);
    });
    scrollChat(true);
}

function setChatStatus(text, isError = false) {
    $('chatStatus').textContent = text;
    $('chatStatus').classList.toggle('error', isError);
}

async function streamChat(body, onDelta, signal) {
    const headers = { 'Content-Type': 'application/json' };
    const token = store.get('token');
    if (token) headers.Authorization = `Bearer ${token}`;

    let res;
    try {
        res = await fetch('/api/chat', { method: 'POST', headers, body: JSON.stringify(body), signal });
    } catch (e) {
        if (e.name === 'AbortError') throw e;
        throw new Error(t('errNet'));
    }
    if (!res.ok || !res.body) {
        const data = await res.json().catch(() => null);
        const message = data?.error || `${t('errGeneric')} (${res.status})`;
        authFailed(token, res.status, message);
        throw apiError(data?.code, message);
    }

    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    let done = null;
    for (;;) {
        let chunk;
        try { chunk = await reader.read(); } catch (e) {
            if (e.name === 'AbortError') throw e;
            throw new Error(t('cut'));
        }
        if (chunk.done) break;
        buf += dec.decode(chunk.value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i);
            buf = buf.slice(i + 2);
            for (const line of block.split('\n')) {
                if (!line.startsWith('data: ')) continue;
                let ev;
                try { ev = JSON.parse(line.slice(6)); } catch { continue; }
                if (ev.t === 'delta') onDelta(ev.d);
                else if (ev.t === 'done') done = ev;
                else if (ev.t === 'error') throw apiError(ev.code, ev.m);
            }
        }
    }
    if (!done) throw new Error(t('cut'));
    return done;
}

function setChatBusy(v) {
    chatBusy = v;
    $('sendBtn').textContent = v ? t('stop') : t('send');
    $('chatInput').disabled = $('clearChat').disabled = v;
    renderDeep();
    renderProviders();
}

async function sendChat() {
    if (chatBusy) { chatCtrl?.abort(); return; }
    const text = $('chatInput').value.trim();
    if (!text) return;
    const deep = $('deepToggle').checked;
    const history = chat.slice(-12).map(({ role, content }) => ({ role, content: content.slice(0, 8000) }));

    setChatStatus('');
    if (!chat.length) $('chatLog').replaceChildren();
    const userMsg = { role: 'user', content: text };
    const aiMsg = { role: 'assistant', content: '', deep, provider };
    const u = buildMessage(userMsg);
    const a = buildMessage(aiMsg);
    const think = document.createElement('div');
    think.className = 'txt thinking';
    think.textContent = t('thinking');
    a.body.append(think);
    $('chatLog').append(u.row, a.row);
    scrollChat(true);
    $('chatInput').value = '';

    chatCtrl = new AbortController();
    setChatBusy(true);
    let raf = 0;
    const paint = () => { raf = 0; renderBody(a.body, aiMsg.content); scrollChat(false); };
    let lock = null;
    try { lock = await navigator.wakeLock?.request('screen'); } catch {}

    try {
        const done = await streamChat({ messages: [...history, { role: 'user', content: text }], deep, lang, provider }, (d) => {
            aiMsg.content += d;
            if (!raf) raf = requestAnimationFrame(paint);
        }, chatCtrl.signal);
        if (done.truncated) setChatStatus(t('truncated'));
    } catch (e) {
        if (e.name !== 'AbortError') {
            setChatStatus(e.message, true);
            if (e.code === 'PRO_REQUIRED') $('deepToggle').checked = false;
        }
    } finally {
        if (raf) cancelAnimationFrame(raf);
        lock?.release().catch(() => {});
        if (aiMsg.content) {
            renderBody(a.body, aiMsg.content);
            chat.push(userMsg, aiMsg);
            saveChat();
        } else {
            // javob kelmadi: yozilgan matn qaytariladi
            u.row.remove();
            a.row.remove();
            $('chatInput').value = text;
            if (!chat.length) renderChat();
        }
        setChatBusy(false);
        chatCtrl = null;
        scrollChat(true);
        refreshMe(); // chat qoldig'ini yangilash
    }
}

function clearChat() {
    chat = [];
    if (store.get('token')) request('/api/chat-history/clear', { body: {} }).catch(() => {});
    saveChat();
    setChatStatus('');
    renderChat();
}

/* ---------- Avtomatik prompt (video / rasm) ---------- */
let peKind = 'video';

function peField(label, text) {
    const d = document.createElement('div');
    d.className = 'pe-field';
    const b = document.createElement('b');
    b.textContent = label;
    const p = document.createElement('div');
    p.textContent = text;
    d.append(b, p);
    return d;
}

function renderPack(pack, kind) {
    const card = document.createElement('div');
    card.className = 'card';
    const head = document.createElement('div');
    head.className = 'card-head';
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = pack.title || 'Prompt';
    head.append(badge, copyButton(() => pack.prompt));
    card.append(head, peField('Prompt', pack.prompt));
    if (pack.negative_prompt) card.append(peField(t('peNeg'), pack.negative_prompt));
    card.append(peField(t('peAspect'), pack.aspect_ratio));
    if (pack.tips?.length) {
        const d = document.createElement('div');
        d.className = 'pe-field';
        const b = document.createElement('b');
        b.textContent = t('peTips');
        const ul = document.createElement('ul');
        ul.className = 'pe-tips';
        pack.tips.forEach((tip) => { const li = document.createElement('li'); li.textContent = tip; ul.append(li); });
        d.append(b, ul);
        card.append(d);
    }
    if (kind === 'video') {
        const actions = document.createElement('div');
        actions.className = 'pe-actions';
        const use = document.createElement('button');
        use.type = 'button';
        use.className = 'neon-button';
        use.textContent = t('peUse');
        use.addEventListener('click', () => {
            $('promptInput').value = pack.prompt.slice(0, 2000);
            showTab('video');
            setStatus(t('peUsed'));
        });
        actions.append(use);
        card.append(actions);
    }
    $('peResult').replaceChildren(card);
}

async function makePrompt() {
    const idea = $('ideaInput').value.trim();
    if (!idea) return setPeStatus(t('peNeedIdea'), true);
    $('peBtn').disabled = true;
    setPeStatus(t('wait'));
    try {
        const data = await api('/api/prompt-engineer', { idea, kind: peKind, lang, duration: vidDur, provider });
        setPeStatus('');
        renderPack(data.pack, videoEnabled ? data.kind : 'image');
    } catch (e) {
        setPeStatus(e.message, true);
    } finally {
        $('peBtn').disabled = false;
        refreshMe();
    }
}

function setPeStatus(text, isError = false) {
    $('peStatus').textContent = text;
    $('peStatus').classList.toggle('error', isError);
}

/* ---------- Hodisalar ---------- */
$('authForm').addEventListener('submit', (e) => { e.preventDefault(); auth('/api/login'); });
$('registerBtn').addEventListener('click', () => auth('/api/register'));
$('logoutBtn').addEventListener('click', () => { logout(); setStatus(''); });
$('generateBtn').addEventListener('click', generate);
$('langBtn').addEventListener('click', toggleLang);
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
$('sendBtn').addEventListener('click', sendChat);
$('clearChat').addEventListener('click', clearChat);
$('chatInput').addEventListener('keydown', (e) => {
    // Kompyuterda Enter yuboradi, Shift+Enter yangi qator. Telefonda Enter yangi qator.
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && window.matchMedia('(hover: hover)').matches) {
        e.preventDefault();
        sendChat();
    }
});
$('deepToggle').checked = store.get('deep') === '1';
$('deepToggle').addEventListener('change', () => store.set('deep', $('deepToggle').checked ? '1' : '0'));
document.querySelectorAll('#tab-prompt .chip').forEach((b) => b.addEventListener('click', () => {
    peKind = b.dataset.kind;
    document.querySelectorAll('#tab-prompt .chip').forEach((c) => c.classList.toggle('active', c === b));
}));
$('peBtn').addEventListener('click', makePrompt);
document.querySelectorAll('#providerBox .chip').forEach((b) => b.addEventListener('click', () => {
    provider = b.dataset.provider;
    store.set('provider', provider);
    renderProviders();
}));
window.addEventListener('beforeunload', (e) => { if (busy || chatBusy) e.preventDefault(); });

applyLang();
render();
refreshMe();
loadHistory();
loadVideoConfig().then(resumeVideoJob);
