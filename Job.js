const mongoose = require('mongoose');

// Video ishlari bazada saqlanadi: server qayta ishga tushsa yoki Render uxlab uyg'ongan bo'lsa ham yo'qolmaydi.
const jobSchema = new mongoose.Schema({
    _id: { type: String },                       // UUID
    userId: { type: String, required: true },
    status: { type: String, enum: ['running', 'done', 'error'], default: 'running' },
    provider: { type: String },                  // 'runway' | 'google'
    model: { type: String },
    duration: { type: Number },
    taskId: { type: String },                    // Runway task ID: qayta tiklash uchun
    outputUrl: { type: String },                 // Runway tayyor video havolasi (taxminan 24 soat yashaydi)
    charged: { type: Number, default: 0 },       // yechilgan kredit
    freeCounted: { type: Boolean, default: false },
    proCounted: { type: Boolean, default: false },
    budgetDay: { type: String, default: null },
    usd: { type: Number, default: 0 },
    error: { type: String },                     // foydalanuvchiga ko'rsatiladigan xabar
    detail: { type: String },                    // texnik sabab (faqat adminga)
    remainingCredits: { type: Number },
    expireAt: { type: Date }                     // tugagan ish shu vaqtda bazadan o'chadi
}, { timestamps: true });

// Bitta foydalanuvchida bir vaqtda faqat bitta 'running' ish bo'lishi mumkin (poyga holatidan himoya)
jobSchema.index({ userId: 1 }, { unique: true, partialFilterExpression: { status: 'running' } });
// 'running' ishlarda expireAt yo'q, shuning uchun ular o'chib ketmaydi
jobSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('Job', jobSchema);
