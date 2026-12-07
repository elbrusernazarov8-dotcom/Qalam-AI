const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    password: { type: String, required: true, minlength: 8, select: false },
    credits: { type: Number, default: 50, min: 0 },
    isPro: { type: Boolean, default: false },
    proExpiresAt: { type: Date, default: null },
    isAdmin: { type: Boolean, default: false },
    chatDay: { type: String, default: '' },
    chatCount: { type: Number, default: 0, min: 0 }
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);
