'use strict';
const pug = require('pug');
const { PrismaClient, Prisma } = require('@prisma/client');
const prisma = new PrismaClient({ log: ['warn', 'error'] });
const util = require('./handler-util');
const auth = require('./auth');

const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
require('dayjs/locale/ja');
dayjs.locale('ja');
dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.tz.setDefault('Asia/Tokyo');

const BOARD_TITLE = process.env.BOARD_TITLE || 'Nちゃんねる';
const LIMITS = {
  title: 100,
  content: 2000,
  lines: 60,
  name: 32,
  postsPerThread: 1000,
  postInterval: 10 * 1000,
  threadInterval: 60 * 1000,
};

// 連続投稿制限（ユーザー単位・メモリ上）
const lastPostAt = new Map();
const lastThreadAt = new Map();

function formatDate(date) {
  return dayjs(date).tz().format('YYYY/MM/DD(dd) HH:mm:ss');
}

function len(str) {
  return [...str].length;
}

// 本文を通常テキストとレスアンカー(>>1)に分割する。HTML 化は Pug 側でエスケープして行う
function toSegments(content) {
  return content.split(/(>>\d{1,4})/).filter(Boolean).map((part) => {
    const m = part.match(/^>>(\d{1,4})$/);
    return m ? { anchor: Number(m[1]), text: part } : { text: part };
  });
}

function baseLocals(req, res) {
  const user = req.user || null;
  return {
    boardTitle: BOARD_TITLE,
    user,
    isAdmin: auth.isAdmin(user),
    csrfToken: user ? auth.csrfToken(user) : '',
    currentTheme: util.getTheme(req, res),
    currentPath: new URL(req.url, 'http://localhost').pathname,
    limits: LIMITS,
  };
}

function render(req, res, view, locals, status = 200) {
  util.sendHtml(res, status, pug.renderFile(`./views/${view}.pug`, {
    ...baseLocals(req, res),
    ...locals,
  }));
}

function renderError(req, res, status, message, back) {
  render(req, res, 'error', { message, back: back || '/' }, status);
}

function validateContent(content) {
  if (!content) return '本文を入力してください';
  if (len(content) > LIMITS.content) return `本文は${LIMITS.content}文字以内で入力してください`;
  if (content.split('\n').length > LIMITS.lines) return `本文は${LIMITS.lines}行以内で入力してください`;
  return null;
}

function normalize(value) {
  return (value || '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '');
}

function checkInterval(map, user, interval) {
  const last = map.get(user) || 0;
  const wait = Math.ceil((last + interval - Date.now()) / 1000);
  return wait > 0 ? wait : 0;
}

// 書き込み系リクエスト共通: ログイン必須・ボディ読込・CSRF 検証
async function requireWrite(req, res) {
  if (!req.user) {
    auth.askLogin(res);
    return null;
  }
  let params;
  try {
    params = await util.readForm(req);
  } catch (e) {
    util.sendText(res, e.status || 400, e.status === 413 ? '送信データが大きすぎます' : '不正なリクエストです');
    return null;
  }
  if (!auth.verifyCsrf(req.user, params.get('csrfToken'))) {
    util.handleBadRequest(req, res);
    return null;
  }
  return params;
}

async function handleIndex(req, res) {
  const q = (new URL(req.url, 'http://localhost').searchParams.get('q') || '').trim().slice(0, 100);
  const threads = await prisma.thread.findMany({
    where: q ? { title: { contains: q, mode: 'insensitive' } } : undefined,
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    take: 200,
    include: { _count: { select: { posts: true } } },
  });
  threads.forEach((t) => {
    t.updatedAtText = formatDate(t.updatedAt);
  });
  render(req, res, 'index', { threads, q });
}

function handleNewThreadForm(req, res) {
  if (!req.user) {
    auth.askLogin(res);
    return;
  }
  render(req, res, 'new-thread', {});
}

async function handleCreateThread(req, res) {
  const params = await requireWrite(req, res);
  if (!params) return;
  const title = normalize(params.get('title')).replace(/\n/g, ' ').trim();
  const content = normalize(params.get('content')).trim();
  const name = normalize(params.get('name')).replace(/\n/g, ' ').trim() || '名無しさん';

  let error = null;
  if (!title) error = 'スレッドタイトルを入力してください';
  else if (len(title) > LIMITS.title) error = `タイトルは${LIMITS.title}文字以内で入力してください`;
  else if (len(name) > LIMITS.name) error = `名前は${LIMITS.name}文字以内で入力してください`;
  else error = validateContent(content);
  if (error) return renderError(req, res, 400, error, '/threads/new');

  const wait = checkInterval(lastThreadAt, req.user, LIMITS.threadInterval);
  if (wait) return renderError(req, res, 429, `スレッド作成は連続して行えません。あと${wait}秒お待ちください`, '/threads/new');

  const thread = await prisma.$transaction(async (tx) => {
    const created = await tx.thread.create({
      data: { title, createdBy: req.user, lastNumber: 1 },
    });
    await tx.post.create({
      data: { threadId: created.id, number: 1, content, name, postedBy: req.user },
    });
    return created;
  });
  lastThreadAt.set(req.user, Date.now());
  lastPostAt.set(req.user, Date.now());
  console.info(`スレッド作成: id=${thread.id} user=${req.user}`);
  util.redirect(res, `/threads/${thread.id}`);
}

async function handleThread(req, res, threadId) {
  const thread = await prisma.thread.findUnique({
    where: { id: threadId },
    include: { posts: { orderBy: { number: 'asc' } } },
  });
  if (!thread) return util.handleNotFound(req, res);
  thread.posts.forEach((post) => {
    post.createdAtText = formatDate(post.createdAt);
    post.displayId = auth.dailyId(post.postedBy, dayjs(post.createdAt).tz().format('YYYYMMDD'));
    post.segments = toSegments(post.content);
  });
  const isClosed = thread.lastNumber >= LIMITS.postsPerThread;
  render(req, res, 'thread', { thread, isClosed });
}

async function handleCreatePost(req, res, threadId) {
  const params = await requireWrite(req, res);
  if (!params) return;
  const back = `/threads/${threadId}`;
  const content = normalize(params.get('content')).trim();
  const name = normalize(params.get('name')).replace(/\n/g, ' ').trim() || '名無しさん';

  let error = validateContent(content);
  if (!error && len(name) > LIMITS.name) error = `名前は${LIMITS.name}文字以内で入力してください`;
  if (error) return renderError(req, res, 400, error, back);

  const wait = checkInterval(lastPostAt, req.user, LIMITS.postInterval);
  if (wait) return renderError(req, res, 429, `連続投稿はできません。あと${wait}秒お待ちください`, back);

  try {
    await prisma.$transaction(async (tx) => {
      const thread = await tx.thread.update({
        where: { id: threadId },
        data: { lastNumber: { increment: 1 }, updatedAt: new Date() },
      });
      if (thread.lastNumber > LIMITS.postsPerThread) {
        throw Object.assign(new Error('closed'), { closed: true });
      }
      await tx.post.create({
        data: { threadId, number: thread.lastNumber, content, name, postedBy: req.user },
      });
    });
  } catch (e) {
    if (e.closed) return renderError(req, res, 400, `このスレッドは${LIMITS.postsPerThread}を超えました。新しいスレッドを立ててください`, back);
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025') {
      return util.handleNotFound(req, res);
    }
    throw e;
  }
  lastPostAt.set(req.user, Date.now());
  util.redirect(res, `${back}#bottom`);
}

async function handleDeletePost(req, res, postId) {
  const params = await requireWrite(req, res);
  if (!params) return;
  if (!auth.isAdmin(req.user)) return util.handleForbidden(req, res);
  const post = await prisma.post.findUnique({ where: { id: postId } });
  if (!post) return util.handleNotFound(req, res);
  await prisma.post.delete({ where: { id: postId } });
  console.info(`レス削除: post=${postId} thread=${post.threadId} admin=${req.user}`);
  util.redirect(res, `/threads/${post.threadId}`);
}

async function handleDeleteThread(req, res, threadId) {
  const params = await requireWrite(req, res);
  if (!params) return;
  if (!auth.isAdmin(req.user)) return util.handleForbidden(req, res);
  try {
    // 関連する投稿は onDelete: Cascade で同時に削除される
    await prisma.thread.delete({ where: { id: threadId } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025') {
      return util.handleNotFound(req, res);
    }
    throw e;
  }
  console.info(`スレッド削除: thread=${threadId} admin=${req.user}`);
  util.redirect(res, '/');
}

module.exports = {
  handleIndex,
  handleNewThreadForm,
  handleCreateThread,
  handleThread,
  handleCreatePost,
  handleDeletePost,
  handleDeleteThread,
  renderError,
  toSegments,
};
