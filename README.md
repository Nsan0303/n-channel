# Nちゃんねる

2ちゃんねる風のスレッド型掲示板です。授業「Webアプリケーション開発3」で制作した **NNチャット** を改変して作成しました。

- 公開URL: https://bbs.nsan.jp
- 参考教材: https://github.com/nnn-training/nn-chat-3031

## サービス概要

スレッドを立て、スレッドごとに書き込み（レス）を行える掲示板です。
閲覧はだれでも可能で、スレッド作成・書き込みにはログイン（Basic 認証）が必要です。
管理者はレスやスレッドを削除できます。

## 使用技術

- Node.js 22（`node:http` による素朴なサーバー。教材と同じ構成）
- Pug（テンプレート）/ CSS（外部ライブラリなしのレトロなデザイン）
- PostgreSQL 16 / Prisma 5
- http-auth（Basic 認証・htpasswd の bcrypt ハッシュ）
- Docker / Docker Compose
- Nginx（リバースプロキシ・HTTPS 終端）/ Let's Encrypt

## 主な機能

- スレッド一覧（最終書き込みが新しい順、レス数・最終更新日時を表示）
- スレッド作成（タイトル + 最初の書き込み。トランザクションで保存）
- スレッド詳細（レス番号・名前・投稿日時・日替わりID・本文）
- 書き込み（名前欄は空なら「名無しさん」）
- レスアンカー（`>>1` がそのレスへのリンクになる）
- スレッドタイトル検索
- 1000レスで書き込み停止
- ダークモード切り替え（Cookie に保存）
- 管理者によるレス削除・スレッド削除（スレッド削除時は配下のレスもカスケード削除）

## セキュリティ対策

| 項目 | 対策 |
| --- | --- |
| パスワード | htpasswd に bcrypt でハッシュ化して保存 |
| 権限 | 管理者判定はサーバー側で `ADMIN_USERS` と照合。一般ユーザーの削除要求は 403 |
| XSS | Pug のエスケープ出力のみ使用（`!=` 不使用）。CSP で script を全面禁止 |
| CSRF | ユーザーごとの HMAC トークンをフォームに埋め込み、POST 時に検証 |
| SQL インジェクション | Prisma のクエリビルダのみ使用（生 SQL なし） |
| 入力検証 | タイトル100文字・名前32文字・本文2000文字/60行、空入力の拒否 |
| リクエストサイズ | アプリで 16KB、Nginx で 64KB に制限（超過は 413） |
| 連続投稿 | 書き込み10秒・スレッド作成60秒の間隔制限（ユーザー単位） |
| 秘密情報 | `.env` と `users.htpasswd` は Git 管理外 |
| 通信 | Nginx で HTTPS 化、HTTP は HTTPS へリダイレクト |
| 公開範囲 | アプリは 127.0.0.1 にのみバインド、PostgreSQL はホストに公開しない |

## ローカルでの起動方法

```bash
cp .env.example .env
# .env の POSTGRES_PASSWORD と SESSION_SECRET を変更する
#   SESSION_SECRET の例: openssl rand -hex 32

# ユーザーファイルを作成（bcrypt）
docker compose build
docker compose run --rm --no-deps -v "$PWD:/work" -w /work app htpasswd -cbB users.htpasswd admin <管理者パスワード>
docker compose run --rm --no-deps -v "$PWD:/work" -w /work app htpasswd -bB users.htpasswd guest <一般ユーザーのパスワード>

docker compose up -d
# http://localhost:8000 （APP_PORT で変更可）
```

起動時に `prisma migrate deploy` が自動で実行されます。
ユーザーを追加・変更した場合は `docker compose restart app` で反映されます。

テスト（XSS エスケープ等）: `npm install && npm test`

## 環境変数

| 変数 | 説明 |
| --- | --- |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | PostgreSQL の接続情報。アプリの `DATABASE_URL` はこれらから組み立てる |
| `SESSION_SECRET` | CSRF トークンと日替わりIDの生成に使う秘密鍵（16文字以上） |
| `ADMIN_USERS` | 管理者として扱うユーザー名（カンマ区切り、既定 `admin`） |
| `APP_PORT` | ホスト側の待ち受けポート（127.0.0.1 にのみバインド） |
| `BOARD_TITLE` | 掲示板の名前 |

## デプロイ方法（VPS）

1. VPS に専用ディレクトリ（例 `/opt/n-channel`）を作り、ソースを配置
2. `.env` と `users.htpasswd` を作成（本番用の値を生成。リポジトリのサンプル値は使わない）
3. `docker compose up -d --build`（`restart: unless-stopped` で自動再起動、DB は名前付きボリューム `db-data` に永続化）
4. Nginx に `bbs.nsan.jp` 用の server ブロックを追加し、`127.0.0.1:${APP_PORT}` へリバースプロキシ（設定例: [deploy/nginx-n-channel.conf](deploy/nginx-n-channel.conf)）
5. `certbot certonly --webroot` で証明書を取得し、`nginx -t` 成功後に `systemctl reload nginx`

### 本番環境の構成

| 項目 | 値 |
| --- | --- |
| アプリのディレクトリ | `/opt/n-channel`（`.env`・`users.htpasswd` はここにのみ配置） |
| Compose プロジェクト名 | `n-channel`（コンテナ `n-channel-app-1` / `n-channel-db-1`） |
| DB ボリューム | `n-channel_db-data` |
| アプリのポート | `127.0.0.1:8090` |
| Nginx 設定 | `/etc/nginx/conf.d/n-channel.conf` |
| 証明書 | `/etc/letsencrypt/live/bbs.nsan.jp/`（certbot の自動更新対象） |

更新手順（ローカルで変更を push した後、VPS 上で実行）:

```bash
cd /opt/n-channel
# ソースを更新（.env と users.htpasswd は上書きしない）
docker compose up -d --build
```

## 教材から改変した箇所

- **データベース**: `Thread` モデルを追加し、`Post` に `threadId`・`number`（レス番号）・`name` を追加。1対多・カスケード削除。マイグレーションファイルを追加
- **ルーティング**: `/posts` 単一ページから `/`・`/threads/new`・`/threads/:id` などスレッド単位の構成に変更（`lib/router.js`）
- **ハンドラ**: `lib/posts-handler.js` をスレッド一覧・作成・詳細・書き込み・削除に書き換え
- **認証**: 教材の http-auth（Basic 認証 + htpasswd）を維持しつつ、全ページ必須だった認証を「閲覧は任意・書き込みは必須」に変更（`lib/auth.js`）
- **管理者判定**: ユーザー名 `admin` 固定から環境変数 `ADMIN_USERS` に変更。削除は管理者のみに限定
- **CSRF 対策**: ワンタイムトークン（メモリ上・ユーザーごとに1つ）を HMAC トークンに変更し、複数タブでも動作するように
- **入力検証・サイズ制限・連続投稿制限・セキュリティヘッダー** を追加
- **画面**: Bootstrap を外し、Pug テンプレートを layout / index / thread / new-thread / error に分割。2ちゃんねる風のレトロな CSS に変更（スマートフォン対応）
- **Docker**: 本番向けに Dockerfile（slim イメージ・依存の事前インストール・非 root 実行）と compose.yaml（環境変数化・ヘルスチェック・自動再起動・名前付きボリューム・127.0.0.1 バインド）を変更
- **削除したもの**: 教材のサンプル `users.htpasswd`（既知のパスワードのため）、チャット用クライアント JS、`password-generator.js`

## ライセンス

教材（nnn-training/nn-chat-3031）の `package.json` に記載のライセンス（MIT）に従います。
