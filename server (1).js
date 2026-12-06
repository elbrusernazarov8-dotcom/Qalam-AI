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

const app = express();

// Muhit o'zgaruvchilarini tekshirish
const PORT = process.env.PORT || 3000;
const { MONGO_URI, JWT_SECRET, GOOGLE_CLOUD_PROJECT, OPENAI_API_KEY } = process.env;

if (!MONGO_URI || !JWT_SECRET || JWT_SECRET.length < 32) {
    console.error("XATO: MONGO_URI yoki JWT_SECRET (32+ belgi) yetishmayapti!");
    process.exit(1);
}
// Google loyihasi faqat Veo (Google video) ishlatilganda kerak, Runway uchun shart emas
if ((process.env.VIDEO_PROVIDER === 'google' || !process.env.RUNWAYML_API_SECRET) && !GOOGLE_CLOUD_PROJECT) {
    console.error("XATO: GOOGLE_CLOUD_PROJECT yetishmayapti (yoki RUNWAYML_API_SECRET qo'shing)!");
    process.exit(1);
}
if (!OPENAI_API_KEY) console.warn("OGOHLANTIRISH: OPENAI_API_KEY yo'q, AI chat o'chiq bo'ladi.");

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

// Rate Limiting (Brute-force va DDoS himoyasi)
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 daqiqa
    max: 10, // Maksimal 10 ta urinish
    message: { success: false, error: "Juda ko'p urinish. 15 daqiqadan keyin qayta urining." }
});

const apiLimiter = rateLimit({
    windowMs: 1 * 60 * 1000, // 1 daqiqa
    max: 30,
    message: { success: false, error: "So'rovlar limiti oshdi. Biroz kuting." }
});

// JWT Tekshirish Middleware
function verifyToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) return res.status(401).json({ success: false, error: "Avtorizatsiya talab qilinadi" });

    jwt.verify(token, JWT_SECRET, (err, decoded) => {
        if (err) return res.status(403).json({ success: false, error: "Yaroqsiz yoki eskirgan token" });
        req.user = decoded;
        next();
    });
}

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
app.post('/api/register', authLimiter, async (req, res) => {
    try {
        const { email, password } = req.body;
        // NoSQL Injection himoyasi
        if (typeof email !== 'string' || typeof password !== 'string') {
            return res.status(400).json({ success: false, error: "Noto'g'ri ma'lumot formati" });
        }
        if (password.length < 8 || password.length > 72) {
            return res.status(400).json({ success: false, error: "Parol 8 dan 72 belgigacha bo'lishi shart" });
        }

        const existingUser = await User.findOne({ email: email.toLowerCase().trim() });
        if (existingUser) {
            return res.status(400).json({ success: false, error: "Bu email allaqachon ro'yxatdan o'tgan" });
        }

        const hashedPassword = await bcrypt.hash(password, 12);
        const newUser = await User.create({
            email: email.toLowerCase().trim(),
            password: hashedPassword,
            credits: 50,
            isPro: false
        });

        const token = jwt.sign({ id: newUser._id }, JWT_SECRET, { expiresIn: '7d' });
        res.status(201).json({ success: true, token, credits: newUser.credits, isPro: newUser.isPro });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(400).json({ success: false, error: "Bu email band" });
        }
        res.status(500).json({ success: false, error: "Server xatosi yuz berdi" });
    }
});

// 2. Kirish (Login)
app.post('/api/login', authLimiter, async (req, res) => {
    try {
        const { email, password } = req.body;
        if (typeof email !== 'string' || typeof password !== 'string') {
            return res.status(400).json({ success: false, error: "Noto'g'ri format" });
        }

        const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+password');
        if (!user) return res.status(400).json({ success: false, error: "Email yoki parol noto'g'ri" });

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) return res.status(400).json({ success: false, error: "Email yoki parol noto'g'ri" });

        const token = jwt.sign({ id: user._id }, JWT_SECRET, { expiresIn: '7d' });
        res.json({ success: true, token, credits: user.credits, isPro: user.isPro });
    } catch (error) {
        res.status(500).json({ success: false, error: "Tizimga kirishda xatolik" });
    }
});

// 3. OpenAI: model tanlash, health, chat (streaming), prompt-engineer
// GPT-6 faqat hisobda aniq ID bilan mavjud bo'lsa ishlatiladi, aks holda eng yangi qo'llab-quvvatlanadigan GPT.
const FLAGSHIP = ['gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna',
    'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.5', 'gpt-5.4', 'gpt-5.2'];
const EFFICIENT = ['gpt-6-luna', 'gpt-5.6-luna', ...FLAGSHIP];

let aiState = { ok: false, checkedAt: 0, deepModel: null, fastModel: null, gpt6: false };
let aiTesting = null;

async function aiTest() {
    const state = { ok: false, checkedAt: Date.now(), deepModel: null, fastModel: null, gpt6: false };
    try {
        if (!openai) throw new Error('OPENAI_API_KEY yo\'q');
        const ids = new Set();
        for await (const m of openai.models.list()) ids.add(m.id);
        const pick = (list, env) => (env && ids.has(env) ? env : list.find((id) => ids.has(id)) || null);
        if (process.env.OPENAI_MODEL && !ids.has(process.env.OPENAI_MODEL)) console.warn(`OGOHLANTIRISH: OPENAI_MODEL=${process.env.OPENAI_MODEL} hisobda yo'q, avtomatik tanlanadi.`);
        state.deepModel = pick(FLAGSHIP, process.env.OPENAI_MODEL);
        state.fastModel = pick(EFFICIENT, process.env.OPENAI_FAST_MODEL);
        if (!state.deepModel || !state.fastModel) throw new Error('Hisobda mos GPT modeli topilmadi');
        state.gpt6 = /^gpt-6/.test(state.deepModel);
        // Haqiqiy test so'rovi: kalit, hisob va model ishlashini tasdiqlaydi
        await openaiCreate({
            model: state.fastModel, input: 'ping', max_output_tokens: 64, reasoning: { effort: 'low' }, store: false
        });
        state.ok = true;
    } catch (error) {
        console.error('AI test xatosi:', error.status || '', error.message);
    }
    aiState = state;
    return state;
}

function ensureAI() {
    const fresh = Date.now() - aiState.checkedAt < (aiState.ok ? 10 * 60 * 1000 : 60 * 1000);
    if (fresh) return Promise.resolve(aiState);
    if (!aiTesting) aiTesting = aiTest().finally(() => { aiTesting = null; });
    return aiTesting;
}

// Telefon brauzerida ochib tekshirish mumkin: /api/ai/health
app.get('/api/ai/health', async (req, res) => {
    const s = await ensureAI();
    res.json({ ok: s.ok, provider: 'openai', deepModel: s.deepModel, fastModel: s.fastModel, gpt6: s.gpt6, checkedAt: new Date(s.checkedAt).toISOString() });
});

const chatLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 15,
    keyGenerator: (req) => String(req.user.id), // verifyToken'dan keyin ishlaydi
    message: { success: false, code: 'RATE', error: "So'rovlar limiti oshdi. Biroz kuting." }
});

const proFaol = (u) => Boolean(u.isAdmin || (u.isPro && u.proExpiresAt && u.proExpiresAt > new Date()));

// Kunlik chat limiti (O'zbekiston vaqti, UTC+5 bo'yicha kun almashadi). Admin uchun cheksiz.
const FREE_CHAT_DAILY = Number(process.env.FREE_CHAT_DAILY) || 30;
const PRO_CHAT_DAILY = Number(process.env.PRO_CHAT_DAILY) || 500;
const bugun = () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);

async function chatHisob(user) {
    if (user.isAdmin) return false; // sanalmaydi, qaytarish ham kerak emas
    const limit = proFaol(user) ? PRO_CHAT_DAILY : FREE_CHAT_DAILY;
    const kun = bugun();
    await User.updateOne({ _id: user._id, chatDay: { $ne: kun } }, { $set: { chatDay: kun, chatCount: 0 } });
    const r = await User.findOneAndUpdate({ _id: user._id, chatCount: { $lt: limit } }, { $inc: { chatCount: 1 } }, { new: true });
    return r ? true : null; // true = sanaldi, null = limit tugadi
}
const chatQaytar = (user) => User.updateOne({ _id: user._id, chatCount: { $gt: 0 } }, { $inc: { chatCount: -1 } }).catch(console.error);
const DAILY_XATO = { success: false, code: 'DAILY', error: "Bugungi chat limiti tugadi. Ertaga qayta urinib ko'ring yoki Pro oling." };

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
- Never invent facts or claim capabilities you do not have.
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
        clean.push({ role: m.role, content: m.content });
    }
    return clean[clean.length - 1].role === 'user' ? clean : null;
}

function parseChat(body) {
    const messages = parseMessages(body);
    if (!messages) return null;
    return {
        messages,
        mode: body.mode === 'builder' ? 'builder' : 'chat',
        deep: body.deep === true,
        lang: body.lang === 'kaa' ? 'kaa' : 'uz'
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
        if (!st.ok) return res.status(503).json({ success: false, code: 'AI_DOWN', error: 'AI hozircha ulanmagan' });
        const model = input.deep ? st.deepModel : st.fastModel;
        counted = await chatHisob(user);
        if (counted === null) return res.status(429).json(DAILY_XATO);

        const stream = await openaiCreate({
            model,
            instructions: chatInstructions(input.mode, input.deep, input.lang),
            input: input.messages,
            reasoning: { effort: input.deep ? 'high' : 'low' },
            max_output_tokens: input.deep ? 16000 : 6000,
            store: false,
            stream: true
        }, ctrl.signal);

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
        for await (const ev of stream) {
            if (ev.type === 'response.output_text.delta') {
                text += ev.delta;
                send({ t: 'delta', d: ev.delta });
            } else if (ev.type === 'response.incomplete') {
                truncated = true;
            } else if (ev.type === 'response.failed' || ev.type === 'error') {
                throw new Error(ev.message || ev.response?.error?.message || 'AI xatosi');
            }
        }
        if (!text) throw new Error("Bo'sh javob");
        send({ t: 'done', model, deep: input.deep, truncated });
        res.end();
    } catch (error) {
        if (counted && !started) await chatQaytar(chatUser); // oqim boshlanmagan bo'lsa, limit qaytariladi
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

// Avtomatik professional video / rasm prompt (bepul, rate limit bilan)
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
        if (!st.ok) return res.status(503).json({ success: false, code: 'AI_DOWN', error: 'AI hozircha ulanmagan' });
        peUser = await User.findById(req.user.id).select('isPro proExpiresAt isAdmin');
        if (!peUser) return res.status(404).json({ success: false, code: 'NO_USER', error: 'Foydalanuvchi topilmadi' });
        peCounted = await chatHisob(peUser);
        if (peCounted === null) return res.status(429).json(DAILY_XATO);

        const r = await openaiCreate({
            model: st.fastModel,
            instructions: `You are a professional prompt engineer for ${isVideo ? 'Veo-class text-to-video' : 'text-to-image'} models.
Turn the user's idea into ONE production-ready prompt in English, at most ${isVideo && sek > 6 ? 1800 : 900} characters.
${isVideo
    ? 'Include: subject, action, setting, camera movement and lens, lighting, color palette, visual style, and sound/audio cues. ' + (sek > 6 ? `The video is ${sek} seconds long: structure the prompt as timestamped beats (e.g. "0-5s: ...") with a clear story arc, and end with an Audio line.` : 'Describe a single continuous 6-second shot.')
    : 'Include: subject, composition, camera/lens, lighting, color palette, style and key details.'}
Also give a short negative_prompt, the best aspect_ratio, and exactly 3 short tips.
Write "title" and "tips" in ${tilKodi === 'kaa' ? 'Karakalpak (Latin script)' : 'Uzbek (Latin script)'}. "prompt" and "negative_prompt" stay English.`,
            input: idea.trim(),
            reasoning: { effort: 'low' },
            max_output_tokens: 1500,
            text: { format: { type: 'json_schema', name: 'prompt_pack', strict: true, schema: PE_SCHEMA } },
            store: false
        });
        const pack = JSON.parse(r.output_text);
        if (typeof pack.prompt !== 'string' || !pack.prompt) throw new Error("Bo'sh prompt");
        res.json({
            success: true, kind: isVideo ? 'video' : 'image', model: st.fastModel,
            pack: {
                title: String(pack.title || '').slice(0, 120),
                prompt: pack.prompt.slice(0, isVideo && sek > 6 ? 2000 : 1000),
                negative_prompt: String(pack.negative_prompt || '').slice(0, 300),
                aspect_ratio: pack.aspect_ratio,
                tips: (pack.tips || []).slice(0, 3).map((t) => String(t).slice(0, 200))
            }
        });
    } catch (error) {
        if (peCounted) await chatQaytar(peUser);
        console.error('Prompt xatosi:', error.status || '', error.message);
        const x = aiXato(error);
        res.status(x.status).json({ success: false, code: x.code, error: x.error });
    }
});

// 4. Video: Runway Dev (Seedance 2.5 va boshqalar) yoki Google Veo. Uzoq ishlar uchun job tizimi.
const { RUNWAYML_API_SECRET } = process.env;
const VIDEO_PROVIDER = process.env.VIDEO_PROVIDER || (RUNWAYML_API_SECRET ? 'runway' : 'google');
const VIDEO_MODEL = process.env.VIDEO_MODEL || 'seedance2_5';
const RUNWAY_URL = 'https://api.dev.runwayml.com/v1';
const RUNWAY_HEADERS = () => ({ Authorization: `Bearer ${RUNWAYML_API_SECRET}`, 'X-Runway-Version': '2024-11-06', 'Content-Type': 'application/json' });
const VIDEO_COSTS = { 6: 40, 15: 100, 30: 200 }; // davomiylik (soniya) -> kredit
const allowedDurations = () => (VIDEO_PROVIDER === 'runway' ? [6, 15, 30] : [6]);
if (VIDEO_PROVIDER === 'runway' && !RUNWAYML_API_SECRET) {
    console.error("XATO: VIDEO_PROVIDER=runway, lekin RUNWAYML_API_SECRET yo'q!");
    process.exit(1);
}

class VideoXato extends Error {}

async function veoVideo(prompt, aspectRatio) {
    let operation = await aiVeo.models.generateVideos({
        model: 'veo-3.1-fast-generate-001',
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

async function runwayVideo(prompt, aspectRatio, duration) {
    const create = await fetch(`${RUNWAY_URL}/text_to_video`, {
        method: 'POST',
        headers: RUNWAY_HEADERS(),
        body: JSON.stringify({
            model: VIDEO_MODEL,
            promptText: prompt,
            ratio: aspectRatio === '16:9' ? '1280:720' : '720:1280',
            duration,
            audio: true
        }),
        signal: AbortSignal.timeout(30000)
    });
    if (!create.ok) throw new Error(`Runway create ${create.status}: ${(await create.text()).slice(0, 300)}`);
    const { id } = await create.json();
    if (!id) throw new Error('Runway task ID yo\'q');

    const boshi = Date.now();
    for (;;) {
        if (Date.now() - boshi > 20 * 60 * 1000) throw new VideoXato('Video vaqti tugadi');
        await new Promise((ok) => setTimeout(ok, 5000));
        const r = await fetch(`${RUNWAY_URL}/tasks/${id}`, { headers: RUNWAY_HEADERS(), signal: AbortSignal.timeout(30000) });
        if (!r.ok) {
            if (r.status >= 500 || r.status === 429) continue; // vaqtinchalik xato
            throw new Error(`Runway task ${r.status}`);
        }
        const task = await r.json();
        if (task.status === 'SUCCEEDED') {
            const url = task.output?.[0];
            if (typeof url !== 'string' || !url.startsWith('https://')) throw new Error('Runway output URL yo\'q');
            const file = await fetch(url, { signal: AbortSignal.timeout(120000) });
            if (!file.ok) throw new Error(`Video yuklab olinmadi ${file.status}`);
            return Buffer.from(await file.arrayBuffer());
        }
        if (task.status === 'FAILED' || task.status === 'CANCELLED') {
            const code = String(task.failureCode || '');
            console.error('Runway failed:', code, String(task.failure || '').slice(0, 300));
            throw new VideoXato(code.startsWith('SAFETY') ? "Tavsif xavfsizlik filtridan o'tmadi. Boshqacha yozib ko'ring." : 'Video yaratilmadi');
        }
    }
}

// Ishlar xotirada saqlanadi (server qayta ishga tushsa yo'qoladi). Tugagan video 20 daqiqa turadi.
const videoJobs = new Map();
setInterval(() => {
    for (const [id, j] of videoJobs) if (j.status !== 'running' && Date.now() - j.updated > 20 * 60 * 1000) videoJobs.delete(id);
}, 60 * 1000).unref();

const pollLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    keyGenerator: (req) => String(req.user.id),
    message: { success: false, code: 'RATE', error: "So'rovlar limiti oshdi. Biroz kuting." }
});

async function runVideoJob(id, job, prompt, ratio, duration) {
    try {
        job.buffer = VIDEO_PROVIDER === 'runway' ? await runwayVideo(prompt, ratio, duration) : await veoVideo(prompt, ratio);
        job.status = 'done';
    } catch (error) {
        console.error('Video xatosi:', error.message);
        await kreditQaytar(job.userId, job.charged);
        job.status = 'error';
        job.error = error instanceof VideoXato ? `${error.message.replace(/\.$/, "")}. Kredit qaytarildi.` : 'Video yaratishda xatolik, kredit qaytarildi';
    }
    const u = await User.findById(job.userId).select('credits').catch(() => null);
    job.remainingCredits = u?.credits;
    job.updated = Date.now();
}

app.get('/api/video-config', (req, res) => {
    res.json({ success: true, provider: VIDEO_PROVIDER, durations: allowedDurations().map((s) => ({ seconds: s, credits: VIDEO_COSTS[s] })) });
});

app.post('/api/generate-video', verifyToken, apiLimiter, async (req, res) => {
    let yechildi = 0;
    try {
        const { prompt, aspectRatio } = req.body;
        const duration = req.body.durationSeconds === undefined ? 6 : Number(req.body.durationSeconds);
        const maxLen = VIDEO_PROVIDER === 'runway' ? 2000 : 1000;
        if (!prompt || typeof prompt !== 'string' || prompt.length > maxLen) {
            return res.status(400).json({ success: false, code: 'BAD_INPUT', error: "Video tavsifi noto'g'ri yoki juda uzun" });
        }
        if (!allowedDurations().includes(duration)) {
            return res.status(400).json({ success: false, code: 'BAD_INPUT', error: "Bu davomiylik mavjud emas" });
        }
        const safeRatio = aspectRatio === '16:9' ? '16:9' : '9:16';

        for (const j of videoJobs.values()) {
            if (j.userId === String(req.user.id) && j.status === 'running') {
                return res.status(409).json({ success: false, code: 'BUSY', error: "Avvalgi video hali tayyor bo'lmadi" });
            }
        }

        const k = await kreditYech(req.user.id, VIDEO_COSTS[duration], true);
        if (k.kod) return res.status(k.kod).json({ success: false, requirePro: k.requirePro, error: k.xato });
        yechildi = k.yechildi;

        const id = require('crypto').randomUUID();
        const job = { userId: String(req.user.id), status: 'running', charged: yechildi, updated: Date.now() };
        videoJobs.set(id, job);
        runVideoJob(id, job, prompt, safeRatio, duration); // fon rejimida
        res.json({ success: true, jobId: id, remainingCredits: k.user.credits, duration });
    } catch (error) {
        await kreditQaytar(req.user.id, yechildi);
        console.error('Video xatosi:', error.message);
        res.status(500).json({ success: false, error: 'Video yaratishda xatolik, kredit qaytarildi' });
    }
});

function ownJob(req, res) {
    const job = videoJobs.get(req.params.id);
    if (!job || job.userId !== String(req.user.id)) { res.status(404).json({ success: false, code: 'NO_JOB', error: 'Video topilmadi yoki muddati o\'tgan' }); return null; }
    return job;
}

app.get('/api/video-job/:id', verifyToken, pollLimiter, (req, res) => {
    const job = ownJob(req, res);
    if (!job) return;
    res.json({ success: true, status: job.status, error: job.error, remainingCredits: job.remainingCredits });
});

app.get('/api/video-file/:id', verifyToken, pollLimiter, (req, res) => {
    const job = ownJob(req, res);
    if (!job) return;
    if (job.status !== 'done') return res.status(409).json({ success: false, error: 'Video hali tayyor emas' });
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Length', job.buffer.length);
    res.setHeader('Cache-Control', 'private, no-store');
    res.end(job.buffer);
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
    proExpiresAt: u.proExpiresAt || null, isAdmin: Boolean(u.isAdmin), chatCount: u.chatDay === bugun() ? u.chatCount : 0, createdAt: u.createdAt
});
const emailOf = (v) => (typeof v === 'string' && v.length <= 254 ? v.toLowerCase().trim() : null);
const isInt = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;

app.get('/api/admin/stats', ...adminOnly, async (req, res) => {
    try {
        const [total, pro] = await Promise.all([
            User.countDocuments({}),
            User.countDocuments({ isPro: true, proExpiresAt: { $gt: new Date() } })
        ]);
        res.json({ success: true, total, pro });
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
        const upd = { ...(Object.keys(set).length ? { $set: set } : {}), ...(credits ? { $inc: { credits } } : {}) };
        const yangi = await User.findOneAndUpdate({ _id: u._id }, upd, { new: true });
        console.log(`ADMIN ${req.user.id}: ${email} +${days} kun, +${credits} kredit`);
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
        const yangi = await User.findOneAndUpdate({ email }, { $set: { password: await bcrypt.hash(pw, 12) } }, { new: true });
        if (!yangi) return res.status(404).json({ success: false, error: 'Foydalanuvchi topilmadi' });
        console.log(`ADMIN ${req.user.id}: ${email} paroli tiklandi`);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: 'Server xatosi' });
    }
});

mongoose.connect(MONGO_URI)
    .then(() => app.listen(PORT, '0.0.0.0', () => {
        console.log(`Qalam AI serveri ${PORT}-portda ishlamoqda`);
        ensureAI().then((s) => console.log(s.ok ? `AI tayyor: ${s.deepModel} / ${s.fastModel}` : 'AI test muvaffaqiyatsiz (OPENAI_API_KEY va hisobni tekshiring)'));
    }))
    .catch((err) => { console.error("MongoDB ulanish xatosi:", err.message); process.exit(1); });
