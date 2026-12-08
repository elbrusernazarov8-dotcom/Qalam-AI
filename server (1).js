require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const path = require('path');
const { GoogleGenAI } = require('@google/genai');
const OpenAI = require('openai');
const User = require('./models/User');
const Stat = require('./models/Stat');
const Job = require('./models/Job');
const Chat = require('./models/Chat');
const claude = require('./claude');
const { PLANS, RATIOS, VIDEO_FREE, VIDEO_DAILY_BUDGET_USD, videoModels, publicPricing } = require('./pricing');

const app = express();

// Muhit o'zgaruvchilarini tekshirish
const PORT = process.env.PORT || 3000;
const { MONGO_URI, JWT_SECRET, GOOGLE_CLOUD_PROJECT, OPENAI_API_KEY } = process.env;

if (!MONGO_URI || !JWT_SECRET || JWT_SECRET.length < 32) {
    console.error("XATO: MONGO_URI yoki JWT_SECRET (32+ belgi) yetishmayapti!");
    process.exit(1);
}
// Video ixtiyoriy: Runway ham, Google ham sozlanmagan bo'lsa, server o'chmaydi, faqat video bo'limi yopiladi
if (process.env.VIDEO_PROVIDER === 'google' && !GOOGLE_CLOUD_PROJECT) {
    console.error("XATO: VIDEO_PROVIDER=google, lekin GOOGLE_CLOUD_PROJECT yo'q!");
    process.exit(1);
}
if (!OPENAI_API_KEY && !process.env.ANTHROPIC_API_KEY) console.warn("OGOHLANTIRISH: OPENAI_API_KEY ham, ANTHROPIC_API_KEY ham yo'q, AI chat o'chiq bo'ladi.");

const openai = OPENAI_API_KEY ? new OpenAI({ apiKey: OPENAI_API_KEY, timeout: 120000, maxRetries: 2 }) : null;
const aiVeo = GOOGLE_CLOUD_PROJECT ? new GoogleGenAI({ vertexai: true, project: GOOGLE_CLOUD_PROJECT, location: 'us-central1' }) : null;

// Middleware
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy',
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
    next();
});
app.use(express.json({ limit: '200kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Render health check uchun: AI yoki bazaga so'rov yubormaydi
app.get('/healthz', (req, res) => {
    const db = mongoose.connection.readyState === 1;
    res.status(db ? 200 : 503).json({ ok: db });
});

// Rate Limiting (Brute-force va DDoS himoyasi)
const AUTH_XATO = { success: false, code: 'RATE', error: "Juda ko'p urinish. 15 daqiqadan keyin qayta urining." };
// Login: faqat muvaffaqiyatsiz urinishlar sanaladi, oddiy foydalanuvchi bloklanmaydi
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, skipSuccessfulRequests: true, message: AUTH_XATO });
// Ro'yxatdan o'tish: bitta IP'dan soatiga 5 ta hisob (bepul kredit uchun spam hisoblarga qarshi)
const registerLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 5, message: AUTH_XATO });

const apiLimiter = rateLimit({
    windowMs: 1 * 60 * 1000, // 1 daqiqa
    max: 30,
    message: { success: false, error: "So'rovlar limiti oshdi. Biroz kuting." }
});

// JWT: algoritm qat'iy belgilangan, tokenVersion orqali bekor qilish mumkin
const signToken = (u) => jwt.sign({ id: String(u._id), v: u.tokenVersion || 0 }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '7d' });

async function verifyToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (!token) return res.status(401).json({ success: false, error: "Avtorizatsiya talab qilinadi" });

    let decoded;
    try {
        decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    } catch {
        return res.status(401).json({ success: false, error: "Yaroqsiz yoki eskirgan token" });
    }
    try {
        const u = await User.findById(decoded.id).select('tokenVersion').lean();
        // Hisob o'chirilgan yoki parol tiklangan bo'lsa, eski token ishlamaydi
        if (!u || (u.tokenVersion || 0) !== (decoded.v || 0)) {
            return res.status(401).json({ success: false, error: "Sessiya tugagan, qayta kiring (token)" });
        }
        req.user = decoded;
        next();
    } catch {
        res.status(500).json({ success: false, error: 'Server xatosi' });
    }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// Mavjud bo'lmagan email bilan ham bcrypt ishlaydi: javob vaqti orqali email borligini bilib bo'lmaydi
const DUMMY_HASH = bcrypt.hashSync('qalam-ai-dummy-password', 12);

// Kreditni oldindan, bitta atomar amalda yechish
async function kreditYech(id, narx, faqatPro) {
    const user = await User.findById(id);
    if (!user) return { kod: 404, xato: "Foydalanuvchi topilmadi" };
    if (user.isAdmin) return { user, yechildi: 0 };
    const proShart = faqatPro ? { isPro: true, proExpiresAt: { $gt: new Date() } } : {};
    if (faqatPro && !(user.isPro && user.proExpiresAt > new Date())) {
        return { kod: 403, requirePro: true, xato: "Video faqat faol Pro obunada" };
    }
    const yangi = await User.findOneAndUpdate(
        { _id: id, credits: { $gte: narx }, ...proShart },
        { $inc: { credits: -narx } },
        { new: true }
    );
    if (!yangi) return { kod: 403, xato: `Kredit yetarli emas, ${narx} kerak` };
    return { user: yangi, yechildi: narx };
}

async function kreditQaytar(id, summa) {
    if (summa) await User.updateOne({ _id: id }, { $inc: { credits: summa } }).catch(console.error);
}

// 1. Ro'yxatdan o'tish (Register)
app.post('/api/register', registerLimiter, async (req, res) => {
    try {
        const { email, password } = req.body || {};
        // NoSQL Injection himoyasi
        if (typeof email !== 'string' || typeof password !== 'string') {
            return res.status(400).json({ success: false, error: "Noto'g'ri ma'lumot formati" });
        }
        const cleanEmail = email.toLowerCase().trim();
        if (cleanEmail.length > 254 || !EMAIL_RE.test(cleanEmail)) {
            return res.status(400).json({ success: false, error: "Email manzili noto'g'ri" });
        }
        if (password.length < 8 || password.length > 72) {
            return res.status(400).json({ success: false, error: "Parol 8 dan 72 belgigacha bo'lishi shart" });
        }
        if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
            return res.status(400).json({ success: false, error: "Parolda kamida bitta harf va bitta raqam bo'lsin" });
        }

        const existingUser = await User.findOne({ email: cleanEmail });
        if (existingUser) {
            return res.status(400).json({ success: false, error: "Bu email allaqachon ro'yxatdan o'tgan" });
        }

        const hashedPassword = await bcrypt.hash(password, 12);
        const newUser = await User.create({
            email: cleanEmail,
            password: hashedPassword,
            credits: PLANS.free.welcomeCredits,
            // Tekin Pro sinov muddati: tugagach avtomatik bepul tarifga o'tadi
            isPro: PLANS.pro.trialDays > 0,
            proExpiresAt: PLANS.pro.trialDays > 0 ? new Date(Date.now() + PLANS.pro.trialDays * 86400000) : null
        });

        const token = signToken(newUser);
        res.status(201).json({ success: true, token, credits: newUser.credits, isPro: newUser.isPro });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(400).json({ success: false, error: "Bu email band" });
        }
        res.status(500).json({ success: false, error: "Server xatosi yuz berdi" });
    }
});

// 2. Kirish (Login)
app.post('/api/login', loginLimiter, async (req, res) => {
    try {
        const { email, password } = req.body || {};
        if (typeof email !== 'string' || typeof password !== 'string' || email.length > 254 || password.length > 72) {
            return res.status(400).json({ success: false, error: "Noto'g'ri format" });
        }

        const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+password');
        const isMatch = await bcrypt.compare(password, user ? user.password : DUMMY_HASH);
        if (!user || !isMatch) return res.status(400).json({ success: false, error: "Email yoki parol noto'g'ri" });

        const token = signToken(user);
        res.json({ success: true, token, credits: user.credits, isPro: user.isPro });
    } catch (error) {
        res.status(500).json({ success: false, error: "Tizimga kirishda xatolik" });
    }
});

// 3. AI: Claude (Anthropic) va GPT (OpenAI). Foydalanuvchi o'zi tanlaydi.
//    Tez chat: Claude Haiku 5.5 / GPT-6 Luna (~7 so'm/xabar)
//    Deep Thinking: Claude Sonnet 5.5 / GPT-6.2 Sol (~460 so'm/xabar)
// Ro'yxat tartibi = afzallik. Qimmat modellar (Opus, Astra) ataylab oxirida yoki yo'q.
const GPT_DEEP = ['gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-6.1-terra', 'gpt-5.6-terra', 'gpt-5.4', 'gpt-5.2'];
const GPT_FAST = ['gpt-6-luna', 'gpt-5.6-luna', 'gpt-5.4-mini', 'gpt-5-mini', ...GPT_DEEP];
const CLAUDE_DEEP = ['claude-sonnet-5-5', 'claude-sonnet-5', 'claude-sonnet-4-6'];
const CLAUDE_FAST = ['claude-haiku-5-5', 'claude-haiku-4-5', ...CLAUDE_DEEP];

const bosh = () => ({ ok: false, checkedAt: 0, deepModel: null, fastModel: null });
const aiState = { gpt: bosh(), claude: bosh() };
const aiTesting = { gpt: null, claude: null };
const pickModel = (ids, list, env) => (env && ids.has(env) ? env : list.find((id) => ids.has(id)) || null);

async function gptTest() {
    const s = { ...bosh(), checkedAt: Date.now() };
    try {
        if (!openai) throw new Error("OPENAI_API_KEY yo'q");
        const ids = new Set();
        for await (const m of openai.models.list()) ids.add(m.id);
        s.deepModel = pickModel(ids, GPT_DEEP, process.env.OPENAI_MODEL);
        s.fastModel = pickModel(ids, GPT_FAST, process.env.OPENAI_FAST_MODEL);
        if (!s.deepModel || !s.fastModel) throw new Error('Hisobda mos GPT modeli topilmadi');
        await openaiCreate({ model: s.fastModel, input: 'ping', max_output_tokens: 64, reasoning: { effort: 'low' }, store: false });
        s.ok = true;
    } catch (error) {
        if (openai) console.error('GPT test xatosi:', error.status || '', error.message);
    }
    return s;
}

async function claudeTest() {
    const s = { ...bosh(), checkedAt: Date.now() };
    try {
        if (!claude.enabled) throw new Error("ANTHROPIC_API_KEY yo'q");
        const ids = await claude.listModels();
        s.deepModel = pickModel(ids, CLAUDE_DEEP, process.env.CLAUDE_MODEL);
        s.fastModel = pickModel(ids, CLAUDE_FAST, process.env.CLAUDE_FAST_MODEL);
        if (!s.deepModel || !s.fastModel) throw new Error('Hisobda mos Claude modeli topilmadi');
        s.ok = true;
    } catch (error) {
        if (claude.enabled) console.error('Claude test xatosi:', error.status || '', error.message);
    }
    return s;
}

function ensureOne(name) {
    const st = aiState[name];
    if (Date.now() - st.checkedAt < (st.ok ? 10 * 60 * 1000 : 60 * 1000)) return Promise.resolve(st);
    if (!aiTesting[name]) {
        aiTesting[name] = (name === 'gpt' ? gptTest() : claudeTest())
            .then((s) => { aiState[name] = s; return s; })
            .finally(() => { aiTesting[name] = null; });
    }
    return aiTesting[name];
}

async function ensureAI() {
    const [gpt, cl] = await Promise.all([ensureOne('gpt'), ensureOne('claude')]);
    return { ok: gpt.ok || cl.ok, gpt, claude: cl };
}

// So'ralgan provayder ishlamasa, ikkinchisiga o'tiladi
function chooseProvider(st, want) {
    if (want === 'gpt' && st.gpt.ok) return 'gpt';
    if (want === 'claude' && st.claude.ok) return 'claude';
    if (st.claude.ok) return 'claude';
    if (st.gpt.ok) return 'gpt';
    return null;
}

// Telefon brauzerida ochib tekshirish mumkin: /api/ai/health
app.get('/api/ai/health', async (req, res) => {
    const s = await ensureAI();
    const view = (x) => ({ ok: x.ok, deepModel: x.deepModel, fastModel: x.fastModel });
    res.json({ ok: s.ok, claude: view(s.claude), gpt: view(s.gpt) });
});

const chatLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 15,
    keyGenerator: (req) => String(req.user.id), // verifyToken'dan keyin ishlaydi
    message: { success: false, code: 'RATE', error: "So'rovlar limiti oshdi. Biroz kuting." }
});

const proFaol = (u) => Boolean(u.isAdmin || (u.isPro && u.proExpiresAt && u.proExpiresAt > new Date()));
const planOf = (u) => (proFaol(u) ? PLANS.pro : PLANS.free);

// Kunlik limitlar (O'zbekiston vaqti, UTC+5 bo'yicha kun almashadi). Admin uchun cheksiz.
const bugun = () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);

async function kunniYangila(user) {
    const kun = bugun();
    await User.updateOne({ _id: user._id, chatDay: { $ne: kun } }, { $set: { chatDay: kun, chatCount: 0, deepCount: 0 } });
}

// Qaytaradi: sanalgan maydon nomi ('chatCount' / 'deepCount'), false (admin) yoki null (limit tugadi)
async function chatHisob(user, deep = false) {
    if (user.isAdmin) return false;
    const field = deep ? 'deepCount' : 'chatCount';
    const limit = deep ? planOf(user).deepDaily : planOf(user).chatDaily;
    await kunniYangila(user);
    const r = await User.findOneAndUpdate({ _id: user._id, [field]: { $lt: limit } }, { $inc: { [field]: 1 } }, { new: true });
    return r ? field : null;
}
const chatQaytar = (user, field) => (field
    ? User.updateOne({ _id: user._id, [field]: { $gt: 0 } }, { $inc: { [field]: -1 } }).catch(console.error)
    : Promise.resolve());
const DAILY_XATO = { success: false, code: 'DAILY', error: "Bugungi chat limiti tugadi. Ertaga qayta urinib ko'ring yoki Pro oling." };
const DEEP_DAILY_XATO = { success: false, code: 'DEEP_DAILY', error: "Bugungi Deep Thinking limiti tugadi. Oddiy rejimda davom eting." };

const qoldiq = (limit, used) => Math.max(0, limit - used);

// Joriy foydalanuvchi holati: kredit, Pro, bugungi qoldiqlar (sahifa ochilganda yangilanadi)
app.get('/api/me', verifyToken, apiLimiter, async (req, res) => {
    try {
        const u = await User.findById(req.user.id).select('email credits isPro proExpiresAt isAdmin chatDay chatCount deepCount videoDay videoCount proVideoMonth proVideoCount');
        if (!u) return res.status(404).json({ success: false, code: 'NO_USER', error: 'Foydalanuvchi topilmadi' });
        const plan = planOf(u);
        const kun = bugun();
        const bugungi = u.chatDay === kun;
        const st = await ensureAI();
        res.json({
            success: true,
            email: u.email,
            credits: u.credits,
            isPro: proFaol(u),
            isAdmin: Boolean(u.isAdmin),
            proExpiresAt: u.isPro && u.proExpiresAt ? u.proExpiresAt : null,
            chatLeft: u.isAdmin ? null : qoldiq(plan.chatDaily, bugungi ? u.chatCount : 0),
            deepLeft: u.isAdmin ? null : qoldiq(plan.deepDaily, bugungi ? u.deepCount || 0 : 0),
            videoLeft: u.isAdmin || !VIDEO_FREE ? null : qoldiq(plan.videoDaily, u.videoDay === kun ? u.videoCount || 0 : 0),
            proVideoLeft: !VIDEO_FREE && proFaol(u) && !u.isAdmin && PLANS.pro.videoMonthly
                ? qoldiq(PLANS.pro.videoMonthly, u.proVideoMonth === kun.slice(0, 7) ? u.proVideoCount || 0 : 0) : null,
            providers: { claude: st.claude.ok, gpt: st.gpt.ok }
        });
    } catch (error) {
        res.status(500).json({ success: false, error: 'Server xatosi' });
    }
});

const LANG_RULE = {
    uz: "Respond in Uzbek (Latin script) unless the user clearly writes in another language.",
    kaa: "Respond in Karakalpak (Qaraqalpaq tili) written in the Latin alphabet (á, ǵ, ı, ń, ó, ú, sh, ch). Use simple, correct words and do not switch to Uzbek or Russian unless the user does."
};

function chatInstructions(mode, deep, lang) {
    if (mode === 'builder') {
        return "You are an experienced frontend developer. Return ONE complete working HTML file for the requested app. Return raw HTML only, with no markdown fences.";
    }
    return `You are Qalam AI "AI Chat Pro".
- Friendly, natural, intelligent and professional. Be concise for simple questions and clear for complex ones.
- Never invent facts or claim capabilities you do not have. If you are not sure about recent events, say so.
- Help with video and image prompt engineering, JavaScript/Node.js/Python code, writing, translation and problem solving.
- Put code in fenced code blocks. Use short headings only for long answers.
${deep ? "- DEEP THINKING: analyze the problem carefully, consider alternatives, check your answer for consistency, and end with a clear conclusion. Share a brief reasoning summary, never your private chain-of-thought.\n" : ""}- ${LANG_RULE[lang]}`;
}

// messages: bo'sh bo'lmagan massiv, faqat user/assistant rollari, oxirgisi user xabari
function parseMessages(body) {
    const msgs = body.messages;
    if (!Array.isArray(msgs) || msgs.length === 0 || msgs.length > 24) return null;
    const clean = [];
    for (const m of msgs) {
        if (!m || (m.role !== 'user' && m.role !== 'assistant')) return null; // 'system' va boshqalar rad etiladi
        if (typeof m.content !== 'string' || !m.content.trim() || m.content.length > 8000) return null;
        // Claude ketma-ket bir xil rolni qabul qilmaydi: birlashtiramiz
        const last = clean[clean.length - 1];
        if (last && last.role === m.role) last.content += `\n\n${m.content}`;
        else clean.push({ role: m.role, content: m.content });
    }
    if (clean[0].role !== 'user') clean.shift(); // Claude birinchi xabar user bo'lishini talab qiladi
    return clean.length && clean[clean.length - 1].role === 'user' ? clean : null;
}

function parseChat(body) {
    const messages = parseMessages(body);
    if (!messages) return null;
    return {
        messages,
        mode: body.mode === 'builder' ? 'builder' : 'chat',
        deep: body.deep === true,
        lang: body.lang === 'kaa' ? 'kaa' : 'uz',
        provider: body.provider === 'gpt' ? 'gpt' : body.provider === 'claude' ? 'claude' : null
    };
}

// Ba'zi modellar reasoning parametrini rad etsa, usiz qayta uriniladi
async function openaiCreate(params, signal) {
    try {
        return await openai.responses.create(params, { signal });
    } catch (e) {
        if (e.status === 400 && params.reasoning && /reasoning|effort/i.test(e.message || '')) {
            const { reasoning, ...rest } = params;
            return openai.responses.create(rest, { signal });
        }
        throw e;
    }
}

const aiXato = (e) => (e.status === 429
    ? { status: 429, code: 'RATE', error: "AI band yoki limit tugadi. Birozdan keyin urinib ko'ring." }
    : { status: 500, code: 'AI_ERR', error: 'AI javob berishda xatolik yuz berdi' });

// Ikkala provayder uchun bir xil oqim: { type: 'text' } va oxirida { type: 'stop', truncated }
async function* gptStream({ model, system, messages, deep, signal }) {
    const stream = await openaiCreate({
        model, instructions: system, input: messages,
        reasoning: { effort: deep ? 'high' : 'low' },
        max_output_tokens: deep ? 16000 : 6000,
        store: false, stream: true
    }, signal);
    let truncated = false;
    for await (const ev of stream) {
        if (ev.type === 'response.output_text.delta') yield { type: 'text', text: ev.delta };
        else if (ev.type === 'response.incomplete') truncated = true;
        else if (ev.type === 'response.failed' || ev.type === 'error') throw new Error(ev.message || ev.response?.error?.message || 'AI xatosi');
    }
    yield { type: 'stop', truncated };
}

const CHAT_KEEP_MS = 90 * 24 * 60 * 60 * 1000;

app.get('/api/chat-history', verifyToken, apiLimiter, async (req, res) => {
    try {
        const c = await Chat.findOne({ userId: String(req.user.id) }).lean();
        res.json({ success: true, messages: (c?.messages || []).map((m) => ({ role: m.role, content: m.content })) });
    } catch (error) {
        res.status(500).json({ success: false, error: 'Server xatosi' });
    }
});

app.post('/api/chat-history/clear', verifyToken, apiLimiter, async (req, res) => {
    try {
        await Chat.deleteOne({ userId: String(req.user.id) });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: 'Server xatosi' });
    }
});

app.post('/api/chat', verifyToken, chatLimiter, async (req, res) => {
    const input = parseChat(req.body || {});
    if (!input) return res.status(400).json({ success: false, code: 'BAD_INPUT', error: "Xabarlar formati noto'g'ri" });

    const ctrl = new AbortController();
    res.on('close', () => { if (!res.writableEnded) ctrl.abort(); });
    const send = (o) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(o)}\n\n`); };
    let started = false;
    let heartbeat = null;
    let counted = false;
    let chatUser = null;

    try {
        const user = await User.findById(req.user.id).select('isPro proExpiresAt isAdmin');
        if (!user) return res.status(404).json({ success: false, code: 'NO_USER', error: 'Foydalanuvchi topilmadi' });
        chatUser = user;
        if (input.deep && !proFaol(user)) {
            return res.status(403).json({ success: false, code: 'PRO_REQUIRED', requirePro: true, error: 'Deep Thinking faqat faol Pro obunada' });
        }
        const st = await ensureAI();
        const provider = chooseProvider(st, input.provider);
        if (!provider) return res.status(503).json({ success: false, code: 'AI_DOWN', error: 'AI hozircha ulanmagan' });
        const model = input.deep ? st[provider].deepModel : st[provider].fastModel;
        counted = await chatHisob(user, input.deep);
        if (counted === null) return res.status(429).json(input.deep ? DEEP_DAILY_XATO : DAILY_XATO);

        const args = { model, system: chatInstructions(input.mode, input.deep, input.lang), messages: input.messages, deep: input.deep, signal: ctrl.signal };
        const gen = provider === 'claude'
            ? claude.stream({ ...args, maxTokens: input.deep ? 16000 : 6000 })
            : gptStream(args);
        // Birinchi bo'lak kelguncha sarlavha yuborilmaydi: xato bo'lsa, oddiy JSON qaytadi va limit qaytariladi
        let first = await gen.next();

        res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no'
        });
        started = true;
        res.flushHeaders();
        heartbeat = setInterval(() => { if (!res.writableEnded) res.write(': ping\n\n'); }, 15000);

        let text = '';
        let truncated = false;
        for (; !first.done; first = await gen.next()) {
            const ev = first.value;
            if (ev.type === 'text') { text += ev.text; send({ t: 'delta', d: ev.text }); }
            else if (ev.type === 'stop') truncated = ev.truncated;
        }
        if (!text) throw new Error("Bo'sh javob");
        // Suhbat bazaga yoziladi (xato bo'lsa ham javob buzilmaydi)
        const lastUser = input.messages[input.messages.length - 1];
        if (lastUser && lastUser.role === 'user') {
            await Chat.updateOne(
                { userId: String(req.user.id) },
                {
                    $push: { messages: { $each: [{ role: 'user', content: String(lastUser.content).slice(0, 8000) }, { role: 'assistant', content: text.slice(0, 40000) }], $slice: -60 } },
                    $set: { expireAt: new Date(Date.now() + CHAT_KEEP_MS) }
                },
                { upsert: true }
            ).catch((e) => console.error('Chat saqlash xatosi:', e.message));
        }
        send({ t: 'done', provider, model, deep: input.deep, truncated });
        res.end();
    } catch (error) {
        if (counted && !started) await chatQaytar(chatUser, counted); // oqim boshlanmagan bo'lsa, limit qaytariladi
        if (ctrl.signal.aborted) return res.end();
        console.error('Chat xatosi:', error.status || '', error.message);
        const x = aiXato(error);
        if (!started) return res.status(x.status).json({ success: false, code: x.code, error: x.error });
        send({ t: 'error', code: x.code, m: x.error });
        res.end();
    } finally {
        clearInterval(heartbeat);
    }
});

// Avtomatik professional video / rasm prompt (tez model, kunlik chat limitidan)
const PE_SCHEMA = {
    type: 'object', additionalProperties: false,
    required: ['title', 'prompt', 'negative_prompt', 'aspect_ratio', 'tips'],
    properties: {
        title: { type: 'string' },
        prompt: { type: 'string' },
        negative_prompt: { type: 'string' },
        aspect_ratio: { type: 'string', enum: ['9:16', '16:9', '1:1'] },
        tips: { type: 'array', items: { type: 'string' } }
    }
};

app.post('/api/prompt-engineer', verifyToken, chatLimiter, async (req, res) => {
    let peUser = null;
    let peCounted = false;
    try {
        const { idea, kind, lang } = req.body || {};
        const sek = [6, 15, 30].includes(Number(req.body?.duration)) ? Number(req.body.duration) : 6;
        if (typeof idea !== 'string' || !idea.trim() || idea.length > 1500) {
            return res.status(400).json({ success: false, code: 'BAD_INPUT', error: "G'oya noto'g'ri yoki juda uzun" });
        }
        const isVideo = kind !== 'image';
        const tilKodi = lang === 'kaa' ? 'kaa' : 'uz';
        const st = await ensureAI();
        const provider = chooseProvider(st, req.body?.provider === 'gpt' ? 'gpt' : 'claude');
        if (!provider) return res.status(503).json({ success: false, code: 'AI_DOWN', error: 'AI hozircha ulanmagan' });
        peUser = await User.findById(req.user.id).select('isPro proExpiresAt isAdmin');
        if (!peUser) return res.status(404).json({ success: false, code: 'NO_USER', error: 'Foydalanuvchi topilmadi' });
        peCounted = await chatHisob(peUser);
        if (peCounted === null) return res.status(429).json(DAILY_XATO);

        const system = `You are a professional prompt engineer for ${isVideo ? 'Seedance/Veo-class text-to-video' : 'text-to-image'} models.
Turn the user's idea into ONE production-ready prompt in English, at most ${isVideo && sek > 6 ? 1800 : 900} characters.
${isVideo
    ? 'Include: subject, action, setting, camera movement and lens, lighting, color palette, visual style, and sound/audio cues. ' + (sek > 6 ? `The video is ${sek} seconds long: structure the prompt as timestamped beats (e.g. "0-5s: ...") with a clear story arc, and end with an Audio line.` : 'Describe a single continuous 6-second shot.')
    : 'Include: subject, composition, camera/lens, lighting, color palette, style and key details.'}
Also give a short negative_prompt, the best aspect_ratio, and exactly 3 short tips.
Write "title" and "tips" in ${tilKodi === 'kaa' ? 'Karakalpak (Latin script)' : 'Uzbek (Latin script)'}. "prompt" and "negative_prompt" stay English.`;

        let raw;
        if (provider === 'gpt') {
            const r = await openaiCreate({
                model: st.gpt.fastModel, instructions: system, input: idea.trim(),
                reasoning: { effort: 'low' }, max_output_tokens: 1500,
                text: { format: { type: 'json_schema', name: 'prompt_pack', strict: true, schema: PE_SCHEMA } },
                store: false
            });
            raw = r.output_text;
        } else {
            raw = await claude.complete({
                model: st.claude.fastModel,
                system: `${system}\nReturn ONLY a JSON object with keys: title, prompt, negative_prompt, aspect_ratio ("9:16" | "16:9" | "1:1"), tips (array of 3 strings). No markdown, no extra text.`,
                messages: [{ role: 'user', content: idea.trim() }],
                maxTokens: 1500
            });
        }
        const m = String(raw || '').match(/\{[\s\S]*\}/);
        const pack = JSON.parse(m ? m[0] : raw);
        if (typeof pack.prompt !== 'string' || !pack.prompt) throw new Error("Bo'sh prompt");
        res.json({
            success: true, kind: isVideo ? 'video' : 'image', provider,
            pack: {
                title: String(pack.title || '').slice(0, 120),
                prompt: pack.prompt.slice(0, isVideo && sek > 6 ? 2000 : 1000),
                negative_prompt: String(pack.negative_prompt || '').slice(0, 300),
                aspect_ratio: ['9:16', '16:9', '1:1'].includes(pack.aspect_ratio) ? pack.aspect_ratio : '9:16',
                tips: (Array.isArray(pack.tips) ? pack.tips : []).slice(0, 3).map((t) => String(t).slice(0, 200))
            }
        });
    } catch (error) {
        if (peCounted) await chatQaytar(peUser, peCounted);
        console.error('Prompt xatosi:', error.status || '', error.message);
        const x = aiXato(error);
        res.status(x.status).json({ success: false, code: x.code, error: x.error });
    }
});

// 4. Video: Runway Dev (Seedance 2.5 / Flash) yoki Google Veo. Uzoq ishlar uchun job tizimi.
const { RUNWAYML_API_SECRET } = process.env;
// 'runway' | 'google' | 'none' (hech biri sozlanmagan bo'lsa video o'chiq, chat ishlayveradi)
const VIDEO_PROVIDER = process.env.VIDEO_PROVIDER || (RUNWAYML_API_SECRET ? 'runway' : (GOOGLE_CLOUD_PROJECT ? 'google' : 'none'));
const VIDEO_ENABLED = VIDEO_PROVIDER === 'runway' || VIDEO_PROVIDER === 'google';
if (!VIDEO_ENABLED) console.warn("OGOHLANTIRISH: video provayder sozlanmagan, video bo'limi o'chiq.");
// Bir vaqtda serverda ishlaydigan videolar soni (Render xotirasi to'lib qolmasligi uchun)
const MAX_VIDEO_JOBS = Number(process.env.MAX_VIDEO_JOBS) || 3;
const videoPromptMax = () => (VIDEO_PROVIDER === 'runway' ? 2000 : 1000);
const RUNWAY_URL = 'https://api.dev.runwayml.com/v1';
const RUNWAY_HEADERS = () => ({ Authorization: `Bearer ${RUNWAYML_API_SECRET}`, 'X-Runway-Version': '2024-11-06', 'Content-Type': 'application/json' });
if (VIDEO_PROVIDER === 'runway' && !RUNWAYML_API_SECRET) {
    console.error("XATO: VIDEO_PROVIDER=runway, lekin RUNWAYML_API_SECRET yo'q!");
    process.exit(1);
}
const VIDEO_MODEL_LIST = videoModels(VIDEO_PROVIDER);

class VideoXato extends Error {}

async function veoVideo(prompt, aspectRatio, cfg) {
    let operation = await aiVeo.models.generateVideos({
        model: cfg.model,
        prompt,
        config: {
            aspectRatio,
            durationSeconds: 6,
            resolution: '720p',
            generateAudio: true,
            numberOfVideos: 1,
            personGeneration: 'allow_adult'
        }
    });
    const boshi = Date.now();
    while (!operation.done) {
        if (Date.now() - boshi > 10 * 60 * 1000) throw new VideoXato('Video vaqti tugadi');
        await new Promise((ok) => setTimeout(ok, 10000));
        operation = await aiVeo.operations.getVideosOperation({ operation });
    }
    if (operation.error) throw new Error(operation.error.message || 'Veo xatosi');
    const video = operation.response?.generatedVideos?.[0]?.video;
    if (!video?.videoBytes) throw new Error('Video yaratilmadi');
    return Buffer.from(video.videoBytes, 'base64');
}

async function runwayCreate(prompt, aspectRatio, duration, cfg) {
    const create = await fetch(`${RUNWAY_URL}/text_to_video`, {
        method: 'POST',
        headers: RUNWAY_HEADERS(),
        body: JSON.stringify({
            model: cfg.model,
            promptText: prompt,
            ratio: (RATIOS[cfg.res] || RATIOS['720p'])[aspectRatio === '16:9' ? '16:9' : '9:16'],
            duration,
            audio: true
        }),
        signal: AbortSignal.timeout(30000)
    });
    if (!create.ok) throw new Error(`Runway create ${create.status}: ${(await create.text()).slice(0, 300)}`);
    const { id } = await create.json();
    if (!id) throw new Error('Runway task ID yo\'q');
    return id;
}

// Task tugaguncha kutadi va tayyor video havolasini qaytaradi (qayta tiklashda ham shu ishlatiladi)
async function runwayWait(taskId, boshi) {
    for (;;) {
        if (Date.now() - boshi > 20 * 60 * 1000) throw new VideoXato('Video vaqti tugadi');
        await new Promise((ok) => setTimeout(ok, 5000));
        let r;
        try {
            r = await fetch(`${RUNWAY_URL}/tasks/${taskId}`, { headers: RUNWAY_HEADERS(), signal: AbortSignal.timeout(30000) });
        } catch { continue; } // tarmoq uzilishi: yana urinib ko'ramiz
        if (!r.ok) {
            if (r.status >= 500 || r.status === 429) continue; // vaqtinchalik xato
            throw new Error(`Runway task ${r.status}`);
        }
        const task = await r.json();
        if (task.status === 'SUCCEEDED') {
            const url = task.output?.[0];
            if (typeof url !== 'string' || !url.startsWith('https://')) throw new Error('Runway output URL yo\'q');
            return url;
        }
        if (task.status === 'FAILED' || task.status === 'CANCELLED') {
            const code = String(task.failureCode || '');
            console.error('Runway failed:', code, String(task.failure || '').slice(0, 300));
            throw new VideoXato(code.startsWith('SAFETY') ? "Tavsif xavfsizlik filtridan o'tmadi. Boshqacha yozib ko'ring." : 'Video yaratilmadi');
        }
    }
}

async function runwayDownload(url) {
    const file = await fetch(url, { signal: AbortSignal.timeout(120000) });
    if (!file.ok) throw new Error(`Video yuklab olinmadi ${file.status}`);
    return Buffer.from(await file.arrayBuffer());
}

// --- Tekin video: foydalanuvchi kunlik limiti va saytning kunlik byudjeti ---
async function videoHisob(user) {
    if (user.isAdmin) return true;
    const kun = bugun();
    await User.updateOne({ _id: user._id, videoDay: { $ne: kun } }, { $set: { videoDay: kun, videoCount: 0 } });
    const r = await User.findOneAndUpdate(
        { _id: user._id, videoCount: { $lt: planOf(user).videoDaily } },
        { $inc: { videoCount: 1 } }, { new: true });
    return Boolean(r);
}
// Pro: oyiga PRO_VIDEO_MONTHLY ta tekin video (kalendar oyi, Toshkent vaqti)
const shuOy = () => bugun().slice(0, 7);
async function proVideoHisob(user) {
    const limit = PLANS.pro.videoMonthly;
    if (!limit || !proFaol(user) || user.isAdmin) return false;
    const oy = shuOy();
    await User.updateOne({ _id: user._id, proVideoMonth: { $ne: oy } }, { $set: { proVideoMonth: oy, proVideoCount: 0 } });
    const r = await User.findOneAndUpdate({ _id: user._id, proVideoCount: { $lt: limit } }, { $inc: { proVideoCount: 1 } }, { new: true });
    return Boolean(r);
}
const proVideoQaytar = (userId) => User.updateOne({ _id: userId, proVideoCount: { $gt: 0 } }, { $inc: { proVideoCount: -1 } }).catch(console.error);
const videoQaytar = (userId) => User.updateOne({ _id: userId, videoCount: { $gt: 0 } }, { $inc: { videoCount: -1 } }).catch(console.error);

// Byudjetdan oldindan band qilinadi; video chiqmasa qaytariladi
async function byudjetBand(usd) {
    const day = bugun();
    await Stat.updateOne({ day }, { $setOnInsert: { day, videoUsd: 0, videos: 0 } }, { upsert: true }).catch(() => {});
    const r = await Stat.findOneAndUpdate(
        { day, videoUsd: { $lte: VIDEO_DAILY_BUDGET_USD - usd } },
        { $inc: { videoUsd: usd, videos: 1 } }, { new: true });
    return r ? day : null;
}
const byudjetQaytar = (day, usd) => (day ? Stat.updateOne({ day }, { $inc: { videoUsd: -usd, videos: -1 } }).catch(console.error) : null);

// Ishlar bazada (Job modeli) saqlanadi. Xotirada faqat tayyor video fayli turadi (20 daqiqa),
// server qayta ishga tushsa Runway havolasidan qayta yuklab olinadi.
const videoBuffers = new Map(); // jobId -> { buf, t }
setInterval(() => {
    for (const [id, v] of videoBuffers) if (Date.now() - v.t > 20 * 60 * 1000) videoBuffers.delete(id);
}, 60 * 1000).unref();
const JOB_DONE_KEEP_MS = 2 * 60 * 60 * 1000;          // tayyor ish yozuvi 2 soat turadi
const JOB_ERROR_KEEP_MS = 7 * 24 * 60 * 60 * 1000;    // xatoli ish adminga ko'rinishi uchun 7 kun turadi

const pollLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    keyGenerator: (req) => String(req.user.id),
    message: { success: false, code: 'RATE', error: "So'rovlar limiti oshdi. Biroz kuting." }
});

// Muvaffaqiyatsiz bo'lsa: kredit, kunlik limit va byudjet qaytariladi
async function qaytarish(job) {
    await kreditQaytar(job.userId, job.charged);
    if (job.freeCounted) await videoQaytar(job.userId);
    if (job.proCounted) await proVideoQaytar(job.userId);
    await byudjetQaytar(job.budgetDay, job.usd);
}

// 'running' dan yakuniy holatga faqat BIR marta o'tish mumkin (qaytarish ikki marta bajarilmaydi)
const jobTugat = (id, fields, keepMs) => Job.findOneAndUpdate(
    { _id: id, status: 'running' },
    { $set: { ...fields, expireAt: new Date(Date.now() + keepMs) } },
    { new: true });

const videoIzoh = () => (VIDEO_FREE ? 'Limitingiz qaytarildi' : 'Kredit qaytarildi');

// args: yangi ish uchun { prompt, ratio, duration, cfg }; qayta tiklash uchun resume = { taskId }
async function runVideoJob(id, args, resume) {
    let doc = null;
    try {
        let url = null;
        let buf;
        if (VIDEO_PROVIDER === 'runway') {
            let taskId = resume?.taskId;
            if (!taskId) {
                taskId = await runwayCreate(args.prompt, args.ratio, args.duration, args.cfg);
                await Job.updateOne({ _id: id }, { $set: { taskId } });
            }
            url = await runwayWait(taskId, Date.now());
            buf = await runwayDownload(url);
        } else {
            buf = await veoVideo(args.prompt, args.ratio, args.cfg);
        }
        doc = await jobTugat(id, { status: 'done', ...(url ? { outputUrl: url } : {}) }, JOB_DONE_KEEP_MS);
        if (doc) videoBuffers.set(id, { buf, t: Date.now() });
    } catch (error) {
        console.error('Video xatosi:', error.message);
        const izoh = videoIzoh();
        const msg = error instanceof VideoXato ? `${error.message.replace(/\.$/, '')}. ${izoh}.` : `Video yaratishda xatolik. ${izoh}.`;
        doc = await jobTugat(id, { status: 'error', error: msg, detail: String(error.message).slice(0, 300) }, JOB_ERROR_KEEP_MS).catch(() => null);
        if (doc) await qaytarish(doc);
    }
    if (doc) {
        const u = await User.findById(doc.userId).select('credits').catch(() => null);
        await Job.updateOne({ _id: id }, { $set: { remainingCredits: u?.credits } }).catch(() => {});
    }
}

// Server ishga tushganda: tugamagan ishlarni davom ettiramiz yoki (davom ettirib bo'lmasa) kreditni qaytaramiz
async function jobTiklash() {
    const ishlar = await Job.find({ status: 'running' });
    for (const j of ishlar) {
        if (VIDEO_PROVIDER === 'runway' && j.provider === 'runway' && j.taskId) {
            console.log(`Video ${j._id} davom ettirilmoqda`);
            runVideoJob(j._id, null, { taskId: j.taskId }).catch((e) => console.error('Tiklash xatosi:', e.message));
        } else {
            const d = await jobTugat(j._id, { status: 'error', error: `Server qayta ishga tushdi, video yaratilmadi. ${videoIzoh()}.`, detail: 'restart: taskId yo\'q' }, JOB_ERROR_KEEP_MS);
            if (d) await qaytarish(d);
        }
    }
}

app.get('/api/video-config', (req, res) => {
    const models = VIDEO_MODEL_LIST.map((m) => ({
        id: m.id, name: m.name, desc: m.desc,
        prices: m.prices.map(({ seconds, credits }) => ({ seconds, credits }))
    }));
    res.json({
        success: true,
        enabled: VIDEO_ENABLED && models.length > 0,
        free: VIDEO_FREE,
        provider: VIDEO_PROVIDER,
        maxPrompt: videoPromptMax(),
        models,
        // eski frontend bilan moslik uchun: birinchi modelning davomiyliklari
        durations: models[0] ? models[0].prices : []
    });
});

// Tariflar, paketlar va video narxlari (Tariflar bo'limi uchun)
app.get('/api/plans', (req, res) => {
    res.json({ success: true, ...publicPricing(VIDEO_PROVIDER) });
});

app.post('/api/generate-video', verifyToken, apiLimiter, async (req, res) => {
    if (!VIDEO_ENABLED || !VIDEO_MODEL_LIST.length) return res.status(503).json({ success: false, code: 'VIDEO_OFF', error: "Video xizmati hozircha o'chiq" });
    const id = require('crypto').randomUUID();
    const job = { userId: String(req.user.id), charged: 0, freeCounted: false, proCounted: false, budgetDay: null, usd: 0 };
    let claimed = false;
    const bosh = async () => { if (claimed) { claimed = false; await Job.deleteOne({ _id: id }).catch(() => {}); } };
    try {
        const { prompt, aspectRatio } = req.body || {};
        const duration = req.body.durationSeconds === undefined ? 6 : Number(req.body.durationSeconds);
        const cfg = VIDEO_MODEL_LIST.find((m) => m.id === req.body.model) || VIDEO_MODEL_LIST[0];
        const price = cfg.prices.find((p) => p.seconds === duration);
        if (!prompt || typeof prompt !== 'string' || !prompt.trim() || prompt.length > videoPromptMax()) {
            return res.status(400).json({ success: false, code: 'BAD_INPUT', error: "Video tavsifi noto'g'ri yoki juda uzun" });
        }
        if (!price) return res.status(400).json({ success: false, code: 'BAD_INPUT', error: 'Bu davomiylik mavjud emas' });
        const safeRatio = aspectRatio === '16:9' ? '16:9' : '9:16';

        if ((await Job.countDocuments({ status: 'running' })) >= MAX_VIDEO_JOBS) {
            return res.status(503).json({ success: false, code: 'SERVER_BUSY', error: "Server band: hozir boshqa videolar yaratilmoqda. 1-2 daqiqadan keyin urinib ko'ring." });
        }
        // Bitta foydalanuvchiga bitta ish: bazadagi unikal indeks buni kafolatlaydi (ikki so'rov bir vaqtda kelsa ham)
        try {
            await Job.create({ _id: id, userId: job.userId, provider: VIDEO_PROVIDER, model: cfg.id, duration });
            claimed = true;
        } catch (e) {
            if (e && e.code === 11000) return res.status(409).json({ success: false, code: 'BUSY', error: "Avvalgi video hali tayyor bo'lmadi" });
            throw e;
        }

        const user = await User.findById(job.userId);
        if (!user) { await bosh(); return res.status(404).json({ success: false, code: 'NO_USER', error: 'Foydalanuvchi topilmadi' }); }

        if (VIDEO_FREE) {
            if (!(await videoHisob(user))) {
                await bosh();
                return res.status(429).json({ success: false, code: 'VIDEO_DAILY', error: "Bugungi tekin video limiti tugadi. Ertaga yana urinib ko'ring." });
            }
            job.freeCounted = !user.isAdmin;
        } else if (await proVideoHisob(user)) {
            job.proCounted = true; // Pro: oylik tekin video, kredit yechilmaydi
        } else {
            const k = await kreditYech(job.userId, price.credits, false);
            if (k.kod) { await bosh(); return res.status(k.kod).json({ success: false, code: 'NO_CREDITS', error: k.xato }); }
            job.charged = k.yechildi;
        }
        // Yechilgan narsa darhol bazaga yoziladi: server shu paytda o'chib qolsa ham kredit qaytarilishi mumkin
        await Job.updateOne({ _id: id }, { $set: { charged: job.charged, freeCounted: job.freeCounted, proCounted: job.proCounted } });

        // Saytning kunlik video byudjeti (admin ham kiradi: pul baribir sizdan ketadi)
        job.usd = price.usd;
        job.budgetDay = await byudjetBand(price.usd);
        if (!job.budgetDay) {
            await qaytarish({ ...job, budgetDay: null });
            await bosh();
            return res.status(503).json({ success: false, code: 'BUDGET', error: "Bugungi video limiti butun sayt bo'yicha tugadi. Ertaga qayta urinib ko'ring." });
        }
        await Job.updateOne({ _id: id }, { $set: { budgetDay: job.budgetDay, usd: job.usd } });

        runVideoJob(id, { prompt, ratio: safeRatio, duration, cfg }).catch((e) => console.error('Video ishi xatosi:', e.message)); // fon rejimida
        res.json({ success: true, jobId: id, remainingCredits: user.credits - job.charged, duration, model: cfg.id });
    } catch (error) {
        console.error('Video xatosi:', error.message);
        if (!res.headersSent) {
            await qaytarish(job).catch(console.error);
            await bosh();
            res.status(500).json({ success: false, error: 'Video yaratishda xatolik' });
        }
    }
});

async function ownJob(req, res) {
    const id = String(req.params.id);
    const job = /^[0-9a-f-]{36}$/.test(id) ? await Job.findOne({ _id: id, userId: String(req.user.id) }).lean() : null;
    if (!job) { res.status(404).json({ success: false, code: 'NO_JOB', error: 'Video topilmadi yoki muddati o\'tgan' }); return null; }
    return job;
}

app.get('/api/video-job/:id', verifyToken, pollLimiter, async (req, res) => {
    try {
        const job = await ownJob(req, res);
        if (!job) return;
        res.json({ success: true, status: job.status, error: job.error, remainingCredits: job.remainingCredits });
    } catch (error) {
        res.status(500).json({ success: false, error: 'Server xatosi' });
    }
});

app.get('/api/video-file/:id', verifyToken, pollLimiter, async (req, res) => {
    try {
        const job = await ownJob(req, res);
        if (!job) return;
        if (job.status !== 'done') return res.status(409).json({ success: false, error: 'Video hali tayyor emas' });
        let buf = videoBuffers.get(job._id)?.buf;
        if (!buf && job.outputUrl) { // server qayta ishga tushgan: Runway havolasidan qayta yuklaymiz
            try { buf = await runwayDownload(job.outputUrl); videoBuffers.set(job._id, { buf, t: Date.now() }); } catch (e) { console.error('Qayta yuklash xatosi:', e.message); }
        }
        if (!buf) return res.status(404).json({ success: false, code: 'NO_JOB', error: 'Video topilmadi yoki muddati o\'tgan' });
        res.setHeader('Content-Type', 'video/mp4');
        res.setHeader('Content-Length', buf.length);
        res.setHeader('Cache-Control', 'private, no-store');
        res.end(buf);
    } catch (error) {
        res.status(500).json({ success: false, error: 'Server xatosi' });
    }
});

// 5. Admin API: Pro berish, kredit, parol tiklash (isAdmin faqat Atlas'da qo'lda qo'yiladi)
const adminLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    keyGenerator: (req) => String(req.user.id),
    message: { success: false, error: "So'rovlar limiti oshdi. Biroz kuting." }
});

async function verifyAdmin(req, res, next) {
    try {
        const u = await User.findById(req.user.id).select('isAdmin');
        if (!u || !u.isAdmin) return res.status(403).json({ success: false, error: 'Faqat admin uchun' });
        next();
    } catch (error) {
        res.status(500).json({ success: false, error: 'Server xatosi' });
    }
}
const adminOnly = [verifyToken, adminLimiter, verifyAdmin];

const userView = (u) => ({
    email: u.email, credits: u.credits, isPro: Boolean(u.isPro && u.proExpiresAt && u.proExpiresAt > new Date()),
    proExpiresAt: u.proExpiresAt || null, isAdmin: Boolean(u.isAdmin), chatCount: u.chatDay === bugun() ? u.chatCount : 0,
    deepCount: u.chatDay === bugun() ? u.deepCount || 0 : 0, videoCount: u.videoDay === bugun() ? u.videoCount || 0 : 0, createdAt: u.createdAt
});
const emailOf = (v) => (typeof v === 'string' && v.length <= 254 ? v.toLowerCase().trim() : null);
const isInt = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;

app.get('/api/admin/stats', ...adminOnly, async (req, res) => {
    try {
        const [total, pro, today] = await Promise.all([
            User.countDocuments({}),
            User.countDocuments({ isPro: true, proExpiresAt: { $gt: new Date() } }),
            Stat.findOne({ day: bugun() }).lean()
        ]);
        res.json({
            success: true, total, pro,
            videosToday: today?.videos || 0,
            videoUsdToday: Math.round((today?.videoUsd || 0) * 100) / 100,
            videoBudgetUsd: VIDEO_DAILY_BUDGET_USD
        });
    } catch (error) {
        res.status(500).json({ success: false, error: 'Server xatosi' });
    }
});

// Oxirgi video ishlari va xatolarning texnik sababi (xatolilar 7 kun, tayyorlari 2 soat saqlanadi)
app.get('/api/admin/jobs', ...adminOnly, async (req, res) => {
    try {
        const list = await Job.find({}).sort({ createdAt: -1 }).limit(20).lean();
        const users = await User.find({ _id: { $in: list.map((j) => j.userId) } }).select('email').lean();
        const email = Object.fromEntries(users.map((u) => [String(u._id), u.email]));
        res.json({
            success: true,
            jobs: list.map((j) => ({
                id: String(j._id).slice(0, 8), email: email[j.userId] || '?', status: j.status, model: j.model || '',
                duration: j.duration || 0, createdAt: j.createdAt, detail: j.detail || ''
            }))
        });
    } catch (error) {
        res.status(500).json({ success: false, error: 'Server xatosi' });
    }
});

app.post('/api/admin/find', ...adminOnly, async (req, res) => {
    try {
        const email = emailOf(req.body.email);
        if (!email) return res.status(400).json({ success: false, error: "Email noto'g'ri" });
        const u = await User.findOne({ email });
        if (!u) return res.status(404).json({ success: false, error: 'Foydalanuvchi topilmadi' });
        res.json({ success: true, user: userView(u) });
    } catch (error) {
        res.status(500).json({ success: false, error: 'Server xatosi' });
    }
});

// Pro muddatini uzaytirish (oylik = 30, yillik = 365 kun) va/yoki kredit qo'shish
app.post('/api/admin/grant', ...adminOnly, async (req, res) => {
    try {
        const email = emailOf(req.body.email);
        const days = req.body.days === undefined ? 0 : req.body.days;
        const credits = req.body.credits === undefined ? 0 : req.body.credits;
        if (!email || !isInt(days, 0, 800) || !isInt(credits, 0, 1000000) || (days === 0 && credits === 0)) {
            return res.status(400).json({ success: false, error: "Ma'lumot noto'g'ri" });
        }
        const u = await User.findOne({ email });
        if (!u) return res.status(404).json({ success: false, error: 'Foydalanuvchi topilmadi' });

        const set = {};
        if (days > 0) {
            const now = Date.now();
            const base = u.isPro && u.proExpiresAt && u.proExpiresAt.getTime() > now ? u.proExpiresAt.getTime() : now;
            set.isPro = true;
            set.proExpiresAt = new Date(base + days * 86400000);
        }
        // Pro berilganda oylik video kredit ham qo'shiladi (30 kun = 200 kr, 365 kun = 2400 kr)
        const bonus = days > 0 && !VIDEO_FREE && req.body.bonus !== false ? Math.round(days / 30) * PLANS.pro.monthlyCredits : 0;
        const jami = credits + bonus;
        const upd = { ...(Object.keys(set).length ? { $set: set } : {}), ...(jami ? { $inc: { credits: jami } } : {}) };
        const yangi = await User.findOneAndUpdate({ _id: u._id }, upd, { new: true });
        console.log(`ADMIN ${req.user.id}: ${email} +${days} kun, +${credits} kredit, +${bonus} Pro bonus`);
        res.json({ success: true, user: userView(yangi) });
    } catch (error) {
        res.status(500).json({ success: false, error: 'Server xatosi' });
    }
});

app.post('/api/admin/revoke-pro', ...adminOnly, async (req, res) => {
    try {
        const email = emailOf(req.body.email);
        if (!email) return res.status(400).json({ success: false, error: "Email noto'g'ri" });
        const yangi = await User.findOneAndUpdate({ email }, { $set: { isPro: false, proExpiresAt: null } }, { new: true });
        if (!yangi) return res.status(404).json({ success: false, error: 'Foydalanuvchi topilmadi' });
        console.log(`ADMIN ${req.user.id}: ${email} Pro bekor qilindi`);
        res.json({ success: true, user: userView(yangi) });
    } catch (error) {
        res.status(500).json({ success: false, error: 'Server xatosi' });
    }
});

// Email yo'q bo'lgani uchun parolni admin tiklaydi
app.post('/api/admin/reset-password', ...adminOnly, async (req, res) => {
    try {
        const email = emailOf(req.body.email);
        const pw = req.body.newPassword;
        if (!email || typeof pw !== 'string' || pw.length < 8 || pw.length > 72) {
            return res.status(400).json({ success: false, error: "Email yoki parol noto'g'ri (8-72 belgi)" });
        }
        // tokenVersion oshadi: foydalanuvchining barcha eski sessiyalari (o'g'irlangan token ham) bekor bo'ladi
        const yangi = await User.findOneAndUpdate({ email }, { $set: { password: await bcrypt.hash(pw, 12) }, $inc: { tokenVersion: 1 } }, { new: true });
        if (!yangi) return res.status(404).json({ success: false, error: 'Foydalanuvchi topilmadi' });
        console.log(`ADMIN ${req.user.id}: ${email} paroli tiklandi`);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: 'Server xatosi' });
    }
});

// Noma'lum API yo'li: HTML emas, JSON qaytadi
app.use('/api', (req, res) => res.status(404).json({ success: false, code: 'NOT_FOUND', error: "Bunday API yo'q" }));

// Buzuq JSON yoki juda katta so'rov: Express'ning HTML xato sahifasi o'rniga JSON
app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.type === 'entity.parse.failed') return res.status(400).json({ success: false, code: 'BAD_INPUT', error: "So'rov formati noto'g'ri" });
    if (err.type === 'entity.too.large') return res.status(413).json({ success: false, code: 'BAD_INPUT', error: "So'rov juda katta" });
    console.error('Kutilmagan xato:', err.message);
    res.status(500).json({ success: false, error: 'Server xatosi' });
});

let server = null;
mongoose.connect(MONGO_URI)
    .then(() => {
        server = app.listen(PORT, '0.0.0.0', () => {
            console.log(`Qalam AI serveri ${PORT}-portda ishlamoqda`);
            jobTiklash().catch((e) => console.error('Ishlarni tiklash xatosi:', e.message));
            ensureAI().then((s) => console.log(`AI: Claude ${s.claude.ok ? `${s.claude.fastModel} / ${s.claude.deepModel}` : "yo'q"}, GPT ${s.gpt.ok ? `${s.gpt.fastModel} / ${s.gpt.deepModel}` : "yo'q"}`));
        });
    })
    .catch((err) => { console.error("MongoDB ulanish xatosi:", err.message); process.exit(1); });

// Render yangi versiyani joylaganda SIGTERM yuboradi: ochiq so'rovlar tugashiga imkon beriladi
let yopilmoqda = false;
function shutdown(sig) {
    if (yopilmoqda) return;
    yopilmoqda = true;
    console.log(`${sig} olindi, server yopilmoqda...`);
    const tugat = () => mongoose.connection.close().catch(() => {}).finally(() => process.exit(0));
    if (server) server.close(tugat); else tugat();
    setTimeout(() => process.exit(0), 10000).unref(); // uzoq chat oqimlari kutib qolmasligi uchun
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (e) => console.error('Ushlanmagan xato:', e?.message || e));
