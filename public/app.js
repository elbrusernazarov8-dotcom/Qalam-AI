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
        passPh: 'Parol (kamida 8 belgi)', login: 'Kirish', register: "Ro'yxatdan o'tish", logout: 'Chiqish', credits: 'Kredit',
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
        DAILY: "Bugungi chat limiti tugadi. Ertaga qayta urinib ko'ring yoki Pro oling.", BUSY: "Avvalgi video hali tayyor bo'lmadi", NO_JOB: "Video topilmadi yoki muddati o'tgan", jobWait: 'Video yaratilmoqda...'
    },
    kaa: {
        subtitle: 'Kiberpank stilindegi qısqa metrajlı (9:16) videolardı jasalma intellekt járdeminde jaratıń.',
        passPh: 'Parol (keminde 8 belgi)', login: 'Kiriw', register: 'Dizimnen ótiw', logout: 'Shıǵıw', credits: 'Kredit',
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
        DAILY: 'Búgingi chat limiti pitti. Erteń qayta urınıp kóriń yamasa Pro alıń.', BUSY: 'Aldıńǵı video áli tayın bolmadı', NO_JOB: 'Video tabılmadı yamasa múddeti ótken', jobWait: 'Video jaratılmaqta...'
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

function renderCredits() {
    const credits = store.get('credits');
    $('creditsText').textContent = credits === null ? '' : `${t('credits')}: ${credits}`;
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
    try {
        const data = await api(path, { email: $('emailInput').value, password: $('passwordInput').value });
        store.set('token', data.token);
        store.set('credits', data.credits);
        $('passwordInput').value = '';
        setStatus('');
        render();
    } catch (error) {
        setStatus(error.message, true);
    } finally {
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

let vidDurs = [{ seconds: 6, credits: 40 }];
let vidDur = Number(store.get('vidDur')) || 6;

function renderDur() {
    if (!vidDurs.some((d) => d.seconds === vidDur)) vidDur = vidDurs[0].seconds;
    const box = $('durBox');
    box.replaceChildren();
    box.hidden = vidDurs.length < 2;
    vidDurs.forEach((d) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `chip${d.seconds === vidDur ? ' active' : ''}`;
        b.textContent = t('durLabel', d.seconds);
        b.disabled = busy;
        b.addEventListener('click', () => { vidDur = d.seconds; store.set('vidDur', String(vidDur)); renderDur(); });
        box.append(b);
    });
    const cur = vidDurs.find((d) => d.seconds === vidDur);
    $('generateBtn').textContent = t('generate', cur.credits);
}

async function loadVideoConfig() {
    try {
        const res = await fetch('/api/video-config');
        const data = await res.json();
        if (data?.success && Array.isArray(data.durations) && data.durations.length) vidDurs = data.durations;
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
        const data = await api('/api/generate-video', { prompt, aspectRatio: '9:16', durationSeconds: vidDur });
        store.set('credits', data.remainingCredits);
        store.set('videoJob', data.jobId);
        renderCredits();
        await waitJob(data.jobId, Date.now());
    } catch (error) {
        if (error.code === 'NO_JOB') store.del('videoJob');
        setStatus(error.message, true);
    } finally {
        setVideoBusy(false);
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
    ['video', 'chat', 'prompt'].forEach((n) => { $(`tab-${n}`).hidden = n !== name; });
    setStatus('');
    if (name === 'chat') scrollChat(true);
}

/* ---------- AI Chat Pro ---------- */
let chat = [];
let chatBusy = false;
let chatCtrl = null;
try { chat = JSON.parse(store.get('chat') || '[]').filter((m) => m && typeof m.content === 'string'); } catch { chat = []; }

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
    badge.textContent = m.deep ? 'GPT · Deep Thinking' : 'GPT';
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
    $('chatInput').disabled = $('deepToggle').disabled = $('clearChat').disabled = v;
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
    const aiMsg = { role: 'assistant', content: '', deep };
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
        const done = await streamChat({ messages: [...history, { role: 'user', content: text }], deep, lang }, (d) => {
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
    }
}

function clearChat() {
    chat = [];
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
        const data = await api('/api/prompt-engineer', { idea, kind: peKind, lang, duration: vidDur });
        setPeStatus('');
        renderPack(data.pack, data.kind);
    } catch (e) {
        setPeStatus(e.message, true);
    } finally {
        $('peBtn').disabled = false;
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
window.addEventListener('beforeunload', (e) => { if (busy || chatBusy) e.preventDefault(); });

applyLang();
render();
loadVideoConfig().then(resumeVideoJob);
