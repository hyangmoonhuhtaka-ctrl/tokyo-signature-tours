import { checkCompanyKey } from '../worker/tripadvisor-score.mjs';

// Never accept a key in command-line arguments or a URL.
const messages = {
  'missing-key':'APIキー未設定のため通信していません。',
  'key-rejected':'キーの認証に失敗しました。発行元と有効期限を確認してください。',
  'access-denied':'アクセスが拒否されました。Location Details の契約、対象ID、接続元の制限を確認してください。',
  'listing-not-found':'会社の掲載が見つかりません。サポートで会社IDを再確認してください。',
  'wrong-listing':'応答が指定の会社IDと一致しないため停止しました。',
  'rate-limit':'利用制限に達しました。ダッシュボードで利用枠を確認してください。',
  format:'評価またはレビュー件数を読み取れません。APIのスキーマを確認してください。',
  unavailable:'通信または応答の確認に失敗しました。自動再試行はしません。',
  verified:'接続成功。会社ID 34862508 と評価・件数の形式が一致しました。データの保存、表示、定期取得はしていません。',
};
if (process.argv.length!==2) {
  console.error('引数は受け付けません。キーは専用の入力欄か環境変数を使ってください。');
  process.exitCode=2;
} else {
  const status=await checkCompanyKey(process.env.TRIPADVISOR_API_KEY);
  console.log(messages[status] || messages.unavailable);
  process.exitCode=status==='verified'?0:status==='missing-key'?2:1;
}
