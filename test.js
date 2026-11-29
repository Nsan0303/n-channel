'use strict';
const pug = require('pug');
const test = require('node:test');
const assert = require('node:assert');

function toSegments(content) {
  return content.split(/(>>\d{1,4})/).filter(Boolean).map((part) => {
    const m = part.match(/^>>(\d{1,4})$/);
    return m ? { anchor: Number(m[1]), text: part } : { text: part };
  });
}

function renderThread(content, title = 'テスト') {
  return pug.renderFile('./views/thread.pug', {
    boardTitle: 'Nちゃんねる',
    user: 'test_user',
    isAdmin: false,
    csrfToken: 'token',
    currentTheme: 'light',
    currentPath: '/threads/1',
    limits: { postsPerThread: 1000, name: 32, content: 2000 },
    isClosed: false,
    thread: {
      id: 1,
      title,
      posts: [{
        id: 1, number: 1, name: '名無しさん', createdAtText: '', displayId: 'abc',
        segments: toSegments(content),
      }],
    },
  });
}

test('書き込みに含まれる HTML タグがエスケープされる', () => {
  const html = renderThread('<script>alert("XSS!");</script>');
  assert(html.includes('&lt;script&gt;alert(&quot;XSS!&quot;);&lt;/script&gt;'));
  assert(!html.includes('<script>alert'));
});

test('スレッドタイトルの HTML タグがエスケープされる', () => {
  const html = renderThread('本文', '<img src=x onerror=alert(1)>');
  assert(!html.includes('<img src=x'));
});

test('レスアンカーがリンクになる', () => {
  const html = renderThread('>>1 ありがとう');
  assert(html.includes('href="#res1"'));
});
