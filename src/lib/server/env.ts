import "server-only";

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`環境変数 ${name} が設定されていません`);
  return v;
}

export const env = {
  get appUrl() {
    return required("APP_URL").replace(/\/$/, "");
  },
  get googleClientId() {
    return required("GOOGLE_CLIENT_ID");
  },
  get googleClientSecret() {
    return required("GOOGLE_CLIENT_SECRET");
  },
  /** セッション Cookie の暗号化キー（32 バイト以上のランダム文字列） */
  get sessionSecret() {
    return required("SESSION_SECRET");
  },
  get lineChannelSecret() {
    return required("LINE_CHANNEL_SECRET");
  },
  get lineChannelAccessToken() {
    return required("LINE_CHANNEL_ACCESS_TOKEN");
  },
  /** Cloud Scheduler から呼ぶ定期処理用の共有シークレット */
  get cronSecret() {
    return required("CRON_SECRET");
  },
};
