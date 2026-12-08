const mongoose = require('mongoose');

// Har bir foydalanuvchining so'nggi suhbati (bitta suhbat). Server o'zi yozadi, klientga ishonilmaydi.
const chatSchema = new mongoose.Schema({
    userId: { type: String, required: true, unique: true },
    messages: [{
        _id: false,
        role: { type: String, enum: ['user', 'assistant'], required: true },
        content: { type: String, required: true, maxlength: 40000 }
    }],
    expireAt: { type: Date, required: true } // 90 kun faollik bo'lmasa avtomatik o'chadi
}, { timestamps: true });

chatSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('Chat', chatSchema);
