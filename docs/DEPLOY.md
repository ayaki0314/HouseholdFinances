# 本番環境の置き方（詳しい手順）

**Vercel（アプリを置く）＋ Firebase（データ）＋ Google Cloud（ログイン・Googleドライブ・定期通知）＋ LINE** をつなぎます。
全部で 1〜2 時間ほど。順番どおりに進めてください。

> 画面の表記は Google や Vercel の更新で少し変わることがあります。見つからないときは、近い名前のメニューを探してください。

## 全体の流れと、いつ何を使うか

| 順 | 作業 | 出来上がるもの |
|---|---|---|
| 0 | 準備（メモ帳と秘密の文字列） | `SESSION_SECRET` / `CRON_SECRET` |
| 1 | Firebase | プロジェクトID、サービスアカウントの鍵（JSON） |
| 2 | Google Cloud | Googleログインの ID とシークレット |
| 3 | Vercel | 本番のURL |
| 4 | URL をつなぎ直す | ログインできるアプリ |
| 5 | LINE | LINE bot |
| 6 | Cloud Scheduler | 定期通知 |
| 7 | 動作確認 | |

まず 1〜4 で「Google ログインして家計簿が使える」ところまで進め、LINE（5〜6）は後からでも構いません。

### 秘密の値は人に見せない
`GOOGLE_CLIENT_SECRET`、Firebase の鍵（JSON）、`SESSION_SECRET`、`CRON_SECRET`、LINE のトークン類は、**チャットや GitHub に貼らないでください**。パスワードと同じ扱いです。

---

## 0. 準備

### 0-1. 控えのメモを作る
メモ帳などに、次の欄を作っておきます（あとで埋めていきます）。

```
Firebase プロジェクトID:
Firebase 鍵(JSON): （ダウンロードしたファイルの場所）
Google クライアントID:
Google クライアントシークレット:
本番URL:
SESSION_SECRET:
CRON_SECRET:
LINE チャネルシークレット:
LINE アクセストークン:
```

### 0-2. 秘密の文字列を 2 つ作る
`SESSION_SECRET`（ログイン情報を暗号化する鍵）と `CRON_SECRET`（定期通知の合言葉）です。

**Mac のターミナル**（Spotlight で「ターミナル」と検索）に次を貼って Enter。2 回実行して、出た文字列をそれぞれ控えます。
```
openssl rand -base64 48
```
`SESSION_SECRET` と `CRON_SECRET` は**別々の文字列**にします。

### 0-3. 必要なアカウント
- Google アカウント（Firebase / Google Cloud 用。家計簿を使う Gmail でよい）
- GitHub アカウント（コードがあるアカウント）
- Vercel アカウント（GitHub でログインして作る）
- LINE アカウント

---

## 1. Firebase（データの保存先）

### 1-1. プロジェクトを作る
1. https://console.firebase.google.com を開き、Google アカウントでログイン。
2. 「プロジェクトを作成」（または「プロジェクトを追加」）。
3. プロジェクト名に `household-finances` などを入力 → 「続行」。
4. Google アナリティクスは**オフ**でよい → 「プロジェクトを作成」→ 完了したら「続行」。
5. 左上の歯車 → 「プロジェクトの設定」を開き、**「プロジェクト ID」**を控える（名前とは別物で、`household-finances-ab12c` のような文字列）。

### 1-2. Firestore を作る
1. 左メニュー「構築」→「Firestore Database」→「データベースを作成」。
2. 「データベース ID」はそのまま `(default)`、**ロケーションは `asia-northeast1`（東京）**を選ぶ（あとから変更できません）→ 「次へ」。
3. エディションを聞かれたら「Standard」、「本番環境モードで開始」を選ぶ（「テストモード」は誰でもデータを読めるので選ばない）→ 「作成」。

「本番環境モード」はブラウザからの直接アクセスを禁止する設定です。このアプリは、サーバーからだけ Firestore を使います。

### 1-3. サーバー用の鍵（サービスアカウント）を作る
1. 歯車 →「プロジェクトの設定」→「サービス アカウント」タブ。
2. 「新しい秘密鍵の生成」→「キーを生成」。JSON ファイルがダウンロードされます。
3. このファイルの**中身全部**を、あとで Vercel の `FIREBASE_SERVICE_ACCOUNT_JSON` に貼ります（Vercel の入力欄は複数行でも貼れます）。
4. ファイルは Git に入れず、Vercel に貼り終わったら「ダウンロード」から消してください（Firebase でいつでも作り直せます）。

### 1-4. ルールとインデックスを反映する（Mac のターミナル）
Node.js が必要です（無ければ https://nodejs.org/ja/download のインストーラー（.pkg）で入れ、ターミナルを開き直す）。

リポジトリは**非公開**なので、`git clone https://github.com/...` はパスワードでは取得できません（「Password authentication is not supported」というエラーになります）。次のどちらかで入手します。

- **かんたん（おすすめ）**：GitHub にログインしたブラウザで、リポジトリの緑の「Code」→「Download ZIP」。「ダウンロード」に `HouseholdFinances-main.zip` ができるので、ダブルクリックで展開する。
- GitHub CLI を使う：`brew install gh` → `gh auth login`（ブラウザで認証）→ `gh repo clone <アカウント>/HouseholdFinances`。

ZIP を展開したあと、ターミナルで：
```
cd ~/Downloads/HouseholdFinances-main
npx firebase-tools login
npx firebase-tools use --add
npx firebase-tools deploy --only firestore
```
- `npx` は Firebase のツールを入れずにそのまま使う方法です（`npm install -g` は権限エラー（EACCES）になることがあるため）。
- `login`：ブラウザが開くので Google アカウントで許可。
- `use --add`：1-1 のプロジェクトを選び、別名は `default` と入力。
- 「Deploy complete!」と出れば成功です。

**Node.js を入れずに済ませる方法**：Firebase Console → Firestore →「ルール」タブで `allow read, write: if false;` になっていることを確認（本番環境モードなら最初からそうなっています）。「インデックス」タブ →「複合」→「インデックスを追加」で、コレクション ID `ledger`、フィールド `email`（昇順）と `spreadsheetId`（昇順）、スコープ「コレクション」を作る。このインデックスは LINE の週間通知だけが使うので、後回しでも構いません。

ここで使うのは `firebase.json`・`firestore.rules`・`firestore.indexes.json` の 3 つだけなので、`npm install`（アプリの部品の取得）は不要です。

---

## 2. Google Cloud（Google ログインと Drive/Sheets）

https://console.cloud.google.com を開き、**画面上部のプロジェクト選択で、1 の Firebase と同じプロジェクト**（`household-finances`）を選びます。

### 2-1. API を有効にする
1. 左メニュー「API とサービス」→「ライブラリ」。
2. 「Google Drive API」を検索 → 開く →「有効にする」。
3. 同じく「Google Sheets API」を「有効にする」。

### 2-2. Google ログインの設定（OAuth 同意画面）
左メニュー「API とサービス」→「OAuth 同意画面」（「Google Auth Platform」と表示される場合もあります）。

1. 「開始」（または「始める」）を押す。
2. アプリ情報：アプリ名 `HouseholdFinances`、ユーザーサポートメールは自分のアドレス → 「次へ」。
3. 対象：**「外部」** → 「次へ」。
4. 連絡先：自分のメールアドレス → 「次へ」→ 規約に同意 →「作成」。
5. **公開ステータスは「テスト」のままにします。**
6. 「対象」（または「テストユーザー」）→「Add users」で、**このアプリを使う人の Gmail を全員**（山田さん、共有相手）追加 →「保存」。

> **なぜ「テスト」のままか**：このアプリはドライブ全体の権限（`drive`）を使います。Google は `drive` を「制限付きスコープ」にしていて、不特定多数に公開するには有料の外部セキュリティ審査が必要です。2 人で使うなら「テスト」で足ります。テストユーザーは 100 人までで、ログイン時に「Google はこのアプリを確認していません」と出ますが、自分のアプリなので「詳細」→「（アプリ名）に移動」で進めます。

### 2-3. 許可する権限（スコープ）を追加
1. 「データアクセス」（または「スコープ」）→「スコープを追加または削除」。
2. 絞り込みに、次を貼って検索し、チェックを入れる（見つからなければ「手動でスコープを追加」に貼る）。
   - `https://www.googleapis.com/auth/drive`
   - `https://www.googleapis.com/auth/spreadsheets`
   - （`openid` `…/auth/userinfo.email` `…/auth/userinfo.profile` は最初から入っています）
3. 「更新」→「保存」。

### 2-3. ログイン用の ID とシークレットを作る
1. 「クライアント」（「認証情報」→「認証情報を作成」→「OAuth クライアント ID」でも可）→「クライアントを作成」。
2. アプリケーションの種類：**「ウェブ アプリケーション」**。名前は `HouseholdFinances Web`。
3. 「承認済みのリダイレクト URI」は、**あとで本番 URL が決まってから追加するので、いまは空のまま**でよい（手元の Mac でも試すなら `http://localhost:3000/api/auth/callback` を入れる）。
4. 「作成」。表示される **クライアント ID** と **クライアント シークレット**を控える（シークレットは後でも見られます）。

---

## 3. Vercel（アプリを置く）

### 3-1. GitHub のコードを取り込む
1. https://vercel.com にアクセスし、「Continue with GitHub」でログイン。
2. 「Add New…」→「Project」。
3. 「Import Git Repository」に `HouseholdFinances` が出なければ、「Adjust GitHub App Permissions」から Vercel の GitHub アプリにこのリポジトリを許可。
4. `HouseholdFinances` の「Import」。

### 3-2. 環境変数を入れる
「Configure Project」画面の「Environment Variables」に、1 つずつ「Name」「Value」を入れて「Add」します。

| Name | Value |
|---|---|
| `APP_URL` | いまは `https://example.com`（4 で直します） |
| `GOOGLE_CLIENT_ID` | 2-3 のクライアント ID |
| `GOOGLE_CLIENT_SECRET` | 2-3 のシークレット |
| `SESSION_SECRET` | 0-2 で作った 1 つめ |
| `FIREBASE_PROJECT_ID` | 1-1 のプロジェクト ID |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | 1-3 の JSON ファイルの中身全部 |
| `LINE_CHANNEL_SECRET` | 空欄は不可なので、いまは `dummy` |
| `LINE_CHANNEL_ACCESS_TOKEN` | いまは `dummy`（5 で直します） |
| `CRON_SECRET` | 0-2 で作った 2 つめ |

環境変数の種類を聞かれたら、`GOOGLE_CLIENT_SECRET` `SESSION_SECRET` `FIREBASE_SERVICE_ACCOUNT_JSON` `LINE_*` `CRON_SECRET` は「Secret（機密）」にします。

LINE と通知は後から設定するので、いまは `dummy` で動きます（ログインや家計簿の画面は LINE なしで使えます）。

### 3-3. デプロイ
1. 「Framework Preset」が `Next.js` になっていることを確認。
2. 「Deploy」を押し、完了を待つ（数分）。
3. プロジェクト画面の「Domains」に出る URL（`https://household-finances.vercel.app` のような短いもの）を控える。デプロイごとに変わる長い英数字入りの URL は使わない。ここでは**まだ開かない**。
   - 無料の Hobby プランは個人の非商用利用が対象です。

---

## 4. URL をつなぎ直す

### 4-1. Vercel の `APP_URL` を直す
1. Vercel のプロジェクト →「Settings」→「Environment Variables」。
2. `APP_URL` を編集して、3-3 の URL に変更（`https://` から始め、**最後の `/` は付けない**）→「Save」。

### 4-2. Google のリダイレクト URI を追加
1. Google Cloud →「クライアント」→ 2-3 のクライアントを開く。
2. 「承認済みのリダイレクト URI」→「URI を追加」に
   `https://<3-3のURL>/api/auth/callback`
   を入れて「保存」（反映まで数分かかることがあります）。

### 4-3. 再デプロイ
環境変数は、**再デプロイしないと反映されません**。
Vercel →「Deployments」→ 一番上の行の「…」→「Redeploy」→「Redeploy」。

### 4-4. 開いて試す
1. 本番 URL を開くと、ログイン画面（Google でログイン）が出る。
2. ログイン →「Google はこのアプリを確認していません」と出たら、「詳細」→「HouseholdFinances（安全ではないページ）に移動」。
3. 権限の確認で、ドライブとスプレッドシートにチェック →「続行」。
4. HOME が出て、**Google ドライブに「HouseholdFinances」フォルダと今年のスプレッドシート**ができていれば成功です。

---

## 5. LINE（後からでも可）

### 5-1. 公式アカウントを作り、Messaging API を有効にする
いまの LINE は、LINE Developers から直接 Messaging API チャネルを作れません。**先に公式アカウントを作ります。**
1. https://entry.line.biz/start/jp/ に自分の LINE アカウントでログインし、アカウント名 `HouseholdFinances` で作る（無料。認証済アカウントの申請は不要）。
2. https://manager.line.biz で、作ったアカウントを開く。
3. 右上の「設定」→「Messaging API」→「Messaging API を利用する」。
4. プロバイダーを作る（名前は何でもよい。あとから変えられません）→ 同意して完了。
5. 同じ「設定」の「応答設定」で、「応答メッセージ」をオフにする（オンだと、アプリの返事とは別に自動の返事が届きます）。

### 5-2. 値を控える
https://developers.line.biz/console/ に同じアカウントでログインし、プロバイダー → `HouseholdFinances` を開きます。
- 「チャネル基本設定」タブの **チャネルシークレット**。
- 「Messaging API 設定」タブの一番下の「チャネルアクセストークン（長期）」→「発行」→ 出た文字列。

### 5-3. Webhook と自動応答の設定
「Messaging API 設定」タブで、
1. 「Webhook URL」に `https://<本番URL>/api/line/webhook` →「更新」。
2. 「Webhook の利用」を**オン**。
3. 「LINE 公式アカウント機能」の「応答メッセージ」の「編集」を開き、**応答メッセージをオフ**（あいさつメッセージはオフでもオンでもよい）。
4. 同じ画面の QR コードを、LINE アプリで読み取って友だち追加。

### 5-4. Vercel の値を差し替えて再デプロイ
1. Vercel →「Settings」→「Environment Variables」で、`LINE_CHANNEL_SECRET` と `LINE_CHANNEL_ACCESS_TOKEN` を 5-2 の値に直す。
2. 4-3 と同じ手順で「Redeploy」。
3. LINE Developers の Webhook URL の横の「検証」を押し、「成功」と出ることを確認。

### 5-5. アプリと LINE をつなぐ
1. アプリの画面下の「LINE連携」→「連携コードを発行」。
2. LINE の公式アカウントに、表示されたとおり `連携 123456` のように送る（10 分以内）。
3. 「連携しました」と返事が来れば成功。

---

## 6. Cloud Scheduler（定期通知）

通知は、決まった時刻にアプリを呼び出す仕組みで動かします。Vercel の Cron は UTC 指定で、無料プランだと 1 日 1 回・時刻が最大 59 分ずれるため、**Google の Cloud Scheduler（タイムゾーンを日本時間にできる）**を使います。

### 6-1. 請求先アカウントを登録する
Cloud Scheduler の利用には、Google Cloud の請求先アカウント（クレジットカード）が必要です。無料枠は**請求先アカウントあたり 3 ジョブまで**で、4 つ目は月 0.10 ドル程度です。

1. Google Cloud の左メニュー「お支払い」から請求先アカウントを作成し、このプロジェクトに紐づける。
2. 「API とサービス」→「ライブラリ」で「Cloud Scheduler API」を有効にする。

### 6-2. ジョブを 4 つ作る
左メニュー「Cloud Scheduler」→「ジョブを作成」を 4 回行います。共通の設定：

| 項目 | 値 |
|---|---|
| リージョン | `asia-northeast1` |
| タイムゾーン | `Asia/Tokyo`（「日本標準時」） |
| ターゲット タイプ | HTTP |
| HTTP メソッド | **POST** |
| 認証ヘッダー | なし（下の「ヘッダー」を使う） |
| HTTP ヘッダー | 名前 `Authorization`、値 `Bearer ` + `CRON_SECRET` の値 |

ジョブごとに違う項目：

| 名前 | 頻度（cron） | URL | 内容 |
|---|---|---|---|
| `hf-weekly` | `0 9 * * 1` | `https://<本番URL>/api/cron/weekly` | 毎週月曜 9:00。先週の支出 |
| `hf-month-end` | `0 15 * * *` | `https://<本番URL>/api/cron/month-end` | 毎日 15:00（月末の前日だけ送信）。定期の内容と時期（金額なし） |
| `hf-login-reminder` | `0 12 * * *` | `https://<本番URL>/api/cron/login-reminder` | 毎日 12:00。共有・未反映のログイン催促 |

`Authorization` の値は `Bearer ` のあとに半角スペースを 1 つ入れ、続けて `CRON_SECRET` をそのまま貼ります。

> 以前の手順で `hf-recurring-end` を作っていた場合は、不要になったので削除してかまいません（残っていても何もしません）。

### 6-3. ターミナルで作る方法（慣れている人向け）
```
gcloud config set project <プロジェクトID>
APP=https://<本番URL>
SECRET=<CRON_SECRET と同じ値>

mk() {
  gcloud scheduler jobs create http "hf-$1" --location=asia-northeast1 \
    --schedule="$2" --time-zone="Asia/Tokyo" \
    --uri="$APP/api/cron/$1" --http-method=POST \
    --headers="Authorization=Bearer $SECRET"
}
mk weekly         "0 9 * * 1"
mk month-end      "0 15 * * *"
mk login-reminder "0 12 * * *"
```

### 6-4. 試す
Cloud Scheduler の一覧で、ジョブの「…」→「強制実行」→ 「結果」が成功（`200`）になることを確認。LINE 連携済みなら、条件を満たすときだけ通知が届きます（たとえば `hf-weekly` は、連携済みの人に先週の支出が届きます）。

---

## 7. 動作確認チェックリスト

- [ ] 本番 URL でログインでき、Google ドライブに「HouseholdFinances」フォルダと今年のスプレッドシートができた
- [ ] 「収支入力」で 1 件追加すると、スプレッドシートの「◯月_input」に入った
- [ ] 画面下の「LINE連携」→ LINE で「連携 コード」→ 返事が来た
- [ ] LINE で `ご飯、食費、1000` と送ると受付の返事が来て、次にログインしたときシートに反映された
- [ ] Cloud Scheduler の「強制実行」が成功した
- [ ] 2 つ目の Google アカウント（テストユーザーに追加済み）で、共有 → 相手でログイン → 相手のフォルダに表示された

## 困ったとき

| 症状 | 原因と対処 |
|---|---|
| `redirect_uri_mismatch` | Google のリダイレクト URI と `APP_URL` が 1 文字でも違う。`https://` から始め、末尾の `/` なしで揃える |
| 「アクセスをブロック: このアプリは確認されていません」 | そのアカウントを 2-2 のテストユーザーに追加する |
| ログイン後に真っ白／エラー | Vercel の「Logs」を見る。環境変数の入れ忘れが多い。変更したら「Redeploy」 |
| Firestore の権限エラー | `FIREBASE_SERVICE_ACCOUNT_JSON` が正しい JSON か、`FIREBASE_PROJECT_ID` が合っているか、1-4 の `firebase deploy --only firestore` を実行したか |
| LINE の Webhook 検証が失敗 | 環境変数を入れて「Redeploy」したか、`LINE_CHANNEL_SECRET` が正しいか |
| LINE に返事が来ない | LINE Developers で「応答メッセージ」がオフか、「Webhook の利用」がオンか |
| Cloud Scheduler が 401 | `Authorization` の `Bearer` のあとの値が `CRON_SECRET` と同じか（スペース 1 つ） |
| Cloud Scheduler が 404 | URL の `/api/cron/` のあとの名前（`month-end` など）が正しいか |

## 費用の目安
- Vercel Hobby：無料（個人の非商用）
- Firebase（Firestore）：個人利用なら無料枠に収まる見込み
- Google Cloud（Drive/Sheets API・OAuth）：無料
- Cloud Scheduler：3 ジョブまで無料、4 つ目は月 0.10 ドル程度
- LINE Messaging API：無料プランはプッシュ通知が月 200 通まで（ユーザーからのメッセージへの返信は数えない）
