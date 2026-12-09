# Tokyo Signature Tours 口コミ特集の公開と承認

## 2026年12月9日以降の口コミ写真

一括許可は、所有者が指定した取得時点のGoogle口コミに直接添付された固有の写真に適用します。今回の初期取得は既存WorkerのCloudflareアカウント内で1回だけ実行します。全ページの取得成功後に、口コミと写真を識別するハッシュをRedisに保存します。通常版の手動同期と定期同期はこの許可記録を読み込みます。後から追加された写真は個別に承認してください。Googleの画像URL・本文を含むキャッシュの期限は72時間です。日次同期は毎日09:17（日本時間）です。

個別に許可された写真を追加する場合は、下記の `--archive --select --preview-photos` と `--photos … --confirm-photo-rights --apply` を使用します。この選択は同じ口コミの一覧と特集の両方に反映されます。個別に指定した場合は、現在も許可されている写真のキーをすべて選んでください。取り下げは共有URLの `?review=` に続くキーで、オフラインでも記録できます。

```sh
node tools/approve-story.mjs --archive --review-key REVIEW_KEY --clear-photos --apply
```

変更後の `reviews.html` を公開してください。空の選択も取り下げ記録として残り、次の同期でも有効です。原文の引用を新しいゲストに差し替える操作は、以前のゲストの写真許可を移しません。従来の `#guest-…` は特集へのリンクとして残ります。

リリース検証では、認証付き `POST /api/review-photo-audit` の口コミ・写真キーを、全一覧ページの初期HTMLにあるカードと写真リンクに照合します。個別の取り下げを反映したうえで、実画像の取得・デコードまで確認します。バージョンアップロードでは `--keep-vars` を使用し、元の版とバインディング・ルート・時刻設定を照合してから切り替えます。

## B案の公開後チェック（PC版Codex用）

この版の作業は確認が中心です。既存の Worker の再公開、キャッシュ削除、強制同期は不要です。作業中の変更を守り、最新の origin/main を別の作業ツリーで確認してください。リポジトリ直下で Node.js 22 以降を使います。

```sh
node --test tests/guest-stories.test.mjs tests/review-selection.test.mjs
node tools/check-review-release.mjs
```

1. 2026年12月8日 09:17（日本時間）以降の通常同期の成功を確認します。6カテゴリー各3件のサーバー表示と、許可済みの各メイン枠の写真数、実際に読み込めた枚数を別々に報告してください。追加12件は写真掲載対象外です。ツアーのイメージ写真は集計から除きます。
2. 写真が0枚の場合は同期時刻、対象口コミの一致、Googleが返した画像の有無、形式・配信元による除外、画像読込エラーの順で切り分けます。必要なら既存の認証済みPC環境で `node tools/approve-story.mjs --topic families --slot 1 --preview-photos` を各テーマで実行します。権限や認証設定は変更せず、秘密情報・個人情報・画像URLをログやチャットに出さないでください。写真の紐付けは推測せず、変更が必要なら原因と修正案を報告してください。
3. [本番ページ](https://tokyosignaturetours.com/reviews.html) を390px・1440pxで開きます。絞り込み、全文開閉、写真の拡大・左右送り、口コミ個別リンク、ガイド5人との相互リンク、各旅程例を確認します。料金選択または問い合わせへの移動後、旅行テーマの変更・解除とメール・WhatsAppの下書き用リンクを確認してください。送信や予約は行いません。
4. 今後の差し替え時には、メイン枠の `data-context-for`、案内文、担当ガイドとガイド紹介ページの個別リンク、追加枠に関連する `additionalGuides` を再確認します。別のゲストの情報を引き継がずに更新し、テストを再実行してください。
5. アクセス解析に同意した場合の操作イベントは `review_engagement` です。GA4で内訳を追う場合はイベントスコープで `review_action`、`travel_style`、`placement` を確認してください。クリックと問い合わせの成立は別に扱います。

## 2026年12月7日の追加分

6カテゴリーそれぞれにメイン1件と追加2件、計18件を掲載します。初回6件の掲載対応版（ef8183736d4ff05c150be478761d110fa2442b9d）の Worker は既に複数の掲載欄に対応しています。これが稼働中なら今回の追加で Worker を再公開する必要はありません。確認ツールと reviews.html は最新の main を使用してください。従来の6件用の確認ツールでは18件版を正しく判定できません。

## 初回導入時の記録（既に稼働中なら再実行不要）

`hyangmoonhuhtaka-ctrl/tokyo-signature-tours` の最新の main を確認し、下記の手順で既存の Cloudflare Worker `tst-google-reviews` に口コミ特集を公開してください。既存サイトのルート、ドメイン、秘密情報、Cron、料金プランを維持してください。ゲスト情報や認証情報はチャット、Git、ログに出さず、結果はカテゴリー数、写真枚数、動作確認、復旧に使えるバージョンIDで報告してください。

### 1. 公開前の確認

作業中のファイルを上書きしないように、必要なら最新の origin/main から別の作業ツリーを作成します。Node.js 22以降を使い、リポジトリ直下で実行します。

```sh
node --test tests/guest-stories.test.mjs
node --check assets/guest-stories.js
node --check assets/google-reviews.js
npx wrangler@4 whoami
npx wrangler@4 deployments list
```

認証が切れている場合は `npx wrangler@4 login` を使用し、本人がブラウザでログインします。既存環境の Worker 名、アカウント、現在配信中のバージョンIDと配信比率を照合し、復旧用に控えます。新規 Worker は作成しません。既存の共有設定は [Google reviews integration](GOOGLE_REVIEWS_SETUP.md) を参照してください。現在の本番で `GOOGLE_REVIEWS_SITE_ENABLED=true` と `GOOGLE_REVIEWS_SYNC_ENABLED=true` が維持され、互換フラグが `nodejs_compat`、毎日の実行が UTC 00:17 であることを確認します。既に6件のサーバー表示が稼働している場合はバージョンを照合し、同じコードの再公開を避けます。

### 2. 既存の Worker のコードを更新

```sh
npx wrangler@4 versions upload --keep-vars --message "TST approved guest stories and review photos"
```

アップロードした版で既存の環境変数やシークレットの名前が維持されていることを確認します。バージョンIDを次の NEW_VERSION_ID に代入して配信します。通常の単一バージョン配信を想定しています。配信実験が進行中なら、その設定を勝手に上書きしないでください。

```sh
npx wrangler@4 versions deploy "NEW_VERSION_ID@100%"
node tools/check-review-release.mjs --preview
node tools/check-review-release.mjs
```

- チェックは JavaScript 実行前のHTMLを読みます。各カテゴリー3件、計18件の抜粋、全文、問い合わせ導線、2ページ目の移動、公開JSONに添付写真情報がないことを確認します。表示されない項目は原文の編集や削除がないか確認します。古い文章で埋め戻さないでください。
- [公開ページ](https://tokyosignaturetours.com/reviews.html#guest-stories) を幅390pxと1440pxで確認します。カテゴリー移動、個別リンクのコピーとリンク先、全文開閉、写真の拡大・左右移動・閉じる操作、予約ボタンを確認します。送信や予約は行いません。
- 既存キャッシュには添付写真がありません。初回の通常同期（毎日日本時間09:17）後にも上記チェックを行い、実画像の読み込みを確認します。同期の重複防止を解除したりキャッシュを削除したりしません。Googleが当該口コミに画像を返さない場合、写真欄は非表示です。画像が0枚でもHTMLテストだけは通るため、写真の実測値を別に報告してください。
- Worker のエラー率、CPU時間、同期の成否を確認します。公開による障害時は控えた旧版に戻し、既存の一覧を確認します。旧版が単一バージョンなら `npx wrangler@4 versions deploy "OLD_VERSION_ID@100%"` を使います。

## 次回以降の承認

毎日10時のAIチェックはチャットで最大2件の候補を提示します。星の数だけで選ばず、ゲストが実際に経験したことを重視します。Takaさんが候補番号と「本文承認」「写真も許可済み」「見送り」を返信します。承認後、担当者またはCodexが最新の原文、抜粋、見出し、写真の範囲を再確認して差分を公開します。AIチェック単独では公開しません。

対象は `families`、`seniors`、`first-visit`、`multi-day`、`food`、`work-and-family` です。以下は families の例です。メインは `--slot 1`（既定）、追加2件は `--slot 2` と `--slot 3` です。本文・写真とも同じ枠番号を指定します。追加枠は見出し不要で、原文抜粋までの3行を入力します。シニア・仕事に関する投稿は、年齢や会議参加を推測せず、ペースや短時間の計画という関連性を明示してください。

```sh
node tools/approve-story.mjs --topic families --select
node tools/approve-story.mjs --topic families --select --apply
# 同カテゴリーの追加枠を確認する場合
node tools/approve-story.mjs --topic families --slot 2 --select
git diff -- reviews.html
```

Google公開名、初回投稿日（日本時間 YYYY-MM-DD）、原文中の連続した抜粋、独自の英語見出しを順に入力します。1回目は確認のみ、2回目は承認済みの内容をローカルに保存します。差し替え時は前の写真の許可が解除されます。本文編集や削除で一致しなくなった場合、次の同期後に特集の引用は非表示になります。

### 写真の個別掲載と取り下げ

当初の6件については2026年12月7日にTakaさんが添付写真の掲載許可を確認済みです。新規掲載は別途確認します。初回6件用の `approved-original` を新しいレビューに指定しないでください。既存の `CRON_SECRET` が安全に提供された管理PC上でのみ、以下のプレビューを使います。キーの値や写真URLを共有しないでください。

```sh
node tools/approve-story.mjs --topic families --preview-photos
node tools/approve-story.mjs --topic families --photos PHOTO_KEY --confirm-photo-rights --apply
```

ローカルプレビューは5分間だけ有効です。PHOTO_KEY を許可を確認した画像の識別子に置き換えます。複数指定時はカンマで区切ります。写真の一括取り下げには `node tools/approve-story.mjs --topic families --clear-photos --apply` を使用します。変更後は内容を確認し、通常のサイト公開手順で reviews.html のみを反映します。通常の選定変更では Worker の再公開は不要です。

### 口コミ一覧に掲載する写真の承認

一覧の写真は、特集の掲載枠とは別に、口コミの該当版と画像を1枚ずつ指定して管理します。管理PCで Google の表示名と初回投稿日（日本時間、YYYY-MM-DD）を入力し、プレビューで写真と掲載許可の範囲を確認します。同じ名前・日付の口コミが複数ある場合は、`--author`、`--date`、`--excerpt` で特定できます。本文のない評価も、新しい Worker の公開後は個別承認できます。

```sh
node tools/approve-story.mjs --archive --select --preview-photos
node tools/approve-story.mjs --archive --select --photos PHOTO_KEY --confirm-photo-rights --apply
```

`--photos` は残す画像のキーすべてを指定します。既存の掲載分は `--select` の代わりに、reviews.html の `archive-photo-sources` 内の `data-review-pick` を `--pick PICK` に指定できます。編集された口コミは再確認し、古い掲載分を取り下げてから、新しい版に対して許可された写真を選びます。一部の写真だけ許可が取り消されたときは、掲載していた各欄で残すキーを再指定します。公開差分には識別用キーだけを含めます。

```sh
# 一覧からのみ取り下げる
node tools/approve-story.mjs --archive --pick PICK --clear-photos --apply
# 同じ口コミの特集写真も取り下げる
node tools/approve-story.mjs --archive --pick PICK --clear-photos --also-featured --apply
```

取り下げには同期も秘密情報も不要です。既存の `--topic TOPIC --slot N --clear-photos` は、その特集枠と一致する一覧の写真掲載も取り下げます。変更を確認するだけなら `--apply` を省略してください。コード導入後の承認・取り下げは reviews.html を通常通り公開し、対象の口コミが載る一覧ページで確認します。
