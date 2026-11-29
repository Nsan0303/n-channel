'use strict';
const crypto = require('node:crypto');
const auth = require('http-auth');

const basic = auth.basic({
  realm: 'Nchannel',
  file: process.env.HTPASSWD_FILE || './users.htpasswd'
});

const secret = process.env.SESSION_SECRET;
if (!secret || secret.length < 16) {
  throw new Error('SESSION_SECRET (16文字以上) を環境変数に設定してください');
}

const adminUsers = (process.env.ADMIN_USERS || 'admin')
  .split(',').map((s) => s.trim()).filter(Boolean);

// bcrypt 照合を閲覧のたびに行わないよう、検証済みの Authorization ヘッダーを短時間キャッシュする
const verifiedCache = new Map();
const CACHE_TTL = 5 * 60 * 1000;

function cacheKey(header) {
  return crypto.createHash('sha256').update(header).digest('hex');
}

// 認証は任意。認証済みなら req.user を設定する
function identify(req) {
  return new Promise((resolve) => {
    const header = req.headers['authorization'];
    if (!header) return resolve(null);
    const key = cacheKey(header);
    const cached = verifiedCache.get(key);
    if (cached && cached.expires > Date.now()) {
      req.user = cached.user;
      return resolve(cached.user);
    }
    basic.isAuthenticated(req, (result) => {
      if (result && result.pass) {
        if (verifiedCache.size > 1000) verifiedCache.clear();
        verifiedCache.set(key, { user: result.user, expires: Date.now() + CACHE_TTL });
        req.user = result.user;
        resolve(result.user);
      } else {
        resolve(null);
      }
    });
  });
}

function askLogin(res) {
  basic.ask(res, {});
}

function isAdmin(user) {
  return !!user && adminUsers.includes(user);
}

function hmac(value) {
  return crypto.createHmac('sha256', secret).update(value).digest('hex');
}

function csrfToken(user) {
  return hmac(`csrf:${user}`);
}

function verifyCsrf(user, token) {
  if (!user || typeof token !== 'string') return false;
  const expected = Buffer.from(csrfToken(user));
  const actual = Buffer.from(token);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

// 2ちゃんねる風の日替わりID（ユーザー名そのものは表示しない）
function dailyId(user, date) {
  return Buffer.from(hmac(`id:${user}:${date}`), 'hex').toString('base64url').slice(0, 8);
}

module.exports = {
  identify,
  askLogin,
  isAdmin,
  csrfToken,
  verifyCsrf,
  dailyId,
};
