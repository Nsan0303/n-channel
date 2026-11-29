'use strict';
const fs = require('node:fs');
const Cookies = require('cookies');

const currentThemeKey = 'current_theme';
const MAX_BODY_BYTES = 16 * 1024;

const favicon = fs.readFileSync('./favicon.ico');
const styleCss = fs.readFileSync('./public/style.css');

const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
};

function getTheme(req, res) {
  const cookies = new Cookies(req, res);
  return cookies.get(currentThemeKey) === 'dark' ? 'dark' : 'light';
}

function sendHtml(res, status, html) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    ...securityHeaders,
  });
  res.end(html);
}

function redirect(res, location) {
  res.writeHead(303, { 'Location': location });
  res.end();
}

// リクエストボディを上限付きで読み込み、URLSearchParams を返す
function readForm(req) {
  return new Promise((resolve, reject) => {
    const type = req.headers['content-type'] || '';
    if (!type.startsWith('application/x-www-form-urlencoded')) {
      reject(Object.assign(new Error('unsupported content-type'), { status: 400 }));
      return;
    }
    let size = 0;
    let tooLarge = false;
    const chunks = [];
    req.on('data', (chunk) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        // 残りのボディは読み捨てて 413 を返せるようにする
        tooLarge = true;
        chunks.length = 0;
        reject(Object.assign(new Error('payload too large'), { status: 413 }));
        return;
      }
      chunks.push(chunk);
    }).on('end', () => {
      if (tooLarge) return;
      resolve(new URLSearchParams(Buffer.concat(chunks).toString('utf8')));
    }).on('error', reject);
  });
}

function handleLogout(req, res) {
  res.writeHead(401, {
    'Content-Type': 'text/html; charset=utf-8',
    ...securityHeaders,
  });
  res.end(
    `<!DOCTYPE html><html lang="ja">
        <body>
            <h1>ログアウトしました</h1>
            <p>ブラウザによってはウィンドウを閉じるまでログイン状態が残る場合があります。</p>
            <a href="/">掲示板トップへ</a>
        </body>
    </html>`
  );
}

function handleChangeTheme(req, res) {
  const cookies = new Cookies(req, res);
  const next = getTheme(req, res) === 'light' ? 'dark' : 'light';
  cookies.set(currentThemeKey, next, { maxAge: 30 * 86400 * 1000, sameSite: 'lax' });
  const back = new URL(req.url, 'http://localhost').searchParams.get('back');
  redirect(res, back && /^\/[a-z0-9/]*$/.test(back) ? back : '/');
}

function handleFavicon(req, res) {
  res.writeHead(200, {
    'Content-Type': 'image/vnd.microsoft.icon',
    'Cache-Control': 'public, max-age=604800'
  });
  res.end(favicon);
}

function handleStyleCssFile(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/css; charset=utf-8',
    'Cache-Control': 'public, max-age=3600'
  });
  res.end(styleCss);
}

function sendText(res, status, text) {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    ...securityHeaders,
  });
  res.end(text);
}

function handleNotFound(req, res) {
  sendText(res, 404, 'ページがみつかりません');
}

function handleBadRequest(req, res) {
  sendText(res, 400, '未対応のリクエストです');
}

function handleForbidden(req, res) {
  sendText(res, 403, 'この操作を行う権限がありません');
}

module.exports = {
  getTheme,
  sendHtml,
  sendText,
  redirect,
  readForm,
  handleLogout,
  handleChangeTheme,
  handleFavicon,
  handleStyleCssFile,
  handleNotFound,
  handleBadRequest,
  handleForbidden,
};
