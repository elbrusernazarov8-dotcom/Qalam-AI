const $ = (id) => document.getElementById(id);
let token = null;
try { token = localStorage.getItem('token'); } catch {}
let current = null;

function say(text, isError = false) {
    $('aStatus').textContent = text;
    $('aStatus').classList.toggle('error', isError);
}

async function call(path, body) {
    let res;
    try {
        res = await fetch(path, {
            method: body === undefined ? 'GET' : 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: body === undefined ? undefined : JSON.stringify(body)
        });
    } catch {
        throw new Error('Server bilan aloqa yo\'q');
    }
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) throw new Error(data?.error || `Xatolik (${res.status})`);
    return data;
}

function show(u) {
    current = u.email;
    $('aCard').hidden = false;
    $('aUEmail').textContent = u.email + (u.isAdmin ? ' (admin)' : '');
    $('aUPro').textContent = u.isPro ? `Faol, ${new Date(u.proExpiresAt).toLocaleDateString()} gacha` : 'Yo\'q';
    $('aUCredits').textContent = String(u.credits);
    $('aUChat').textContent = String(u.chatCount);
}

async function run(fn) {
    say('...');
    try { await fn(); } catch (e) { say(e.message, true); }
}

async function init() {
    if (!token) { $('adminLogin').hidden = false; return; }
    try {
        const s = await call('/api/admin/stats');
        $('adminStats').textContent = `Foydalanuvchilar: ${s.total} | Faol Pro: ${s.pro}`;
        $('adminPanel').hidden = false;
    } catch (e) {
        $('adminLogin').hidden = false;
        $('adminLogin').querySelector('p').textContent = e.message;
    }
}

$('aFind').addEventListener('click', () => run(async () => {
    const d = await call('/api/admin/find', { email: $('aEmail').value });
    show(d.user); say('');
}));
document.querySelectorAll('[data-days]').forEach((b) => b.addEventListener('click', () => run(async () => {
    if (!current) throw new Error('Avval foydalanuvchini toping');
    const d = await call('/api/admin/grant', { email: current, days: Number(b.dataset.days) });
    show(d.user); say('Pro yangilandi');
})));
$('aAddCredits').addEventListener('click', () => run(async () => {
    if (!current) throw new Error('Avval foydalanuvchini toping');
    const d = await call('/api/admin/grant', { email: current, credits: Number($('aCredits').value) });
    show(d.user); $('aCredits').value = ''; say('Kredit qo\'shildi');
}));
$('aRevoke').addEventListener('click', () => run(async () => {
    if (!current) throw new Error('Avval foydalanuvchini toping');
    const d = await call('/api/admin/revoke-pro', { email: current });
    show(d.user); say('Pro bekor qilindi');
}));
$('aReset').addEventListener('click', () => run(async () => {
    if (!current) throw new Error('Avval foydalanuvchini toping');
    await call('/api/admin/reset-password', { email: current, newPassword: $('aPass').value });
    $('aPass').value = ''; say('Parol tiklandi. Foydalanuvchiga yangi parolni yuboring.');
}));

init();
