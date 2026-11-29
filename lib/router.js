'use strict';
const postsHandler = require('./posts-handler');
const util = require('./handler-util');
const auth = require('./auth');

async function route(req, res) {
  await auth.identify(req);
  const { pathname } = new URL(req.url, 'http://localhost');
  const method = req.method;
  let m;

  if (pathname === '/' && method === 'GET') return postsHandler.handleIndex(req, res);
  if (pathname === '/threads/new' && method === 'GET') return postsHandler.handleNewThreadForm(req, res);
  if (pathname === '/threads' && method === 'POST') return postsHandler.handleCreateThread(req, res);
  if ((m = pathname.match(/^\/threads\/(\d{1,9})$/)) && method === 'GET') return postsHandler.handleThread(req, res, Number(m[1]));
  if ((m = pathname.match(/^\/threads\/(\d{1,9})\/posts$/)) && method === 'POST') return postsHandler.handleCreatePost(req, res, Number(m[1]));
  if ((m = pathname.match(/^\/threads\/(\d{1,9})\/delete$/)) && method === 'POST') return postsHandler.handleDeleteThread(req, res, Number(m[1]));
  if ((m = pathname.match(/^\/posts\/(\d{1,9})\/delete$/)) && method === 'POST') return postsHandler.handleDeletePost(req, res, Number(m[1]));

  if (method !== 'GET') return util.handleBadRequest(req, res);
  switch (pathname) {
    case '/login':
      // Basic 認証のダイアログを出し、認証できたらトップへ戻す
      if (!req.user) return auth.askLogin(res);
      return util.redirect(res, '/');
    case '/logout':
      return util.handleLogout(req, res);
    case '/changeTheme':
      return util.handleChangeTheme(req, res);
    case '/favicon.ico':
      return util.handleFavicon(req, res);
    case '/style.css':
      return util.handleStyleCssFile(req, res);
    case '/healthz':
      return util.sendText(res, 200, 'ok');
    case '/posts':
      // 旧 NNチャットの URL
      return util.redirect(res, '/');
    default:
      return util.handleNotFound(req, res);
  }
}

module.exports = {
  route
};
