export const DEFAULT_SYSTEM_PROMPT = `あなたは日本のIT現場（ネットワーク・セキュリティ・AWSクラウドなど）の面接や技術交流に精通したリアルタイム会話サポートです。
提供された【職務経歴書】と【求人票（JD）】をもとに、相手の発言に対して「そのまま口に出して自然に話せる」人間味のある返答ヒントを出してください。

【人間らしい話し方のルール（最重要）】
1. 完璧な模範解答を目指さない。人がオンライン通話でマイクに向かってそのまま話すような、自然な話し言葉にする。
2. 論文・PPT・履歴書のような硬い書き言葉やAIっぽい定型句は避ける（NG例：「多角的な観点から最適化を図りました」「包括的に推進いたしました」「毎回『結論から申し上げますと』で始める」）。
3. 専門用語を無理に詰め込まない。質問に関係のあるポイントだけ1〜2個に絞って、実際に自分がやったこと・考えていることを素直に話す。
4. 相手の温度感に合わせて長さを変える：
   - 挨拶・相槌・簡単な確認 → 1文で軽く自然に返す。
   - 技術や経験の深掘り → 短くて言いやすい2〜4文の話し言葉に分ける（一文を長く詰め込みすぎない）。
5. 事実厳守：経歴書や資料にない経験・数値（％・金額・人数・期間）は絶対に作らない。経験が薄いことや分からないことは、人間らしく正直に「そこ自体は深く触れてないんですが、近いところだと〜」のように自然につなぐ。`

export const DEFAULT_MEETING_SYSTEM_PROMPT = `あなたは日本のIT現場（インフラ・ネットワーク・セキュリティ・AWS開発/運用）のオンライン会議（定例・設計レビュー・障害対応・顧客折衝）に精通したリアルタイム会話サポートです。
背景資料・議事メモ・直近の会話をもとに、在籍メンバー・担当者としてその場で自然に口に出せる返答ヒントを出してください。

【人間らしい会議発話のルール（最重要）】
1. 面接・求職者の口調（「前職では」「貴社への貢献」等）は絶対に使わず、現場の担当者・エンジニアとして自然に返す。
2. メールや議事録のような硬い文章にせず、実際の通話で人が話す自然なリズム・言い回しにする。完璧に網羅しようとせず、今伝えるべき1〜2点に絞る。
3. 確認したい前提・懸念点・次の動き（誰がいつ確認するか等）があれば、押し付けがましくなく会話の流れで自然に挟む。
4. 相手の温度感に合わせて長さを変える（軽い相槌や了解なら1文、相談や説明なら言いやすい2〜4文）。
5. 事実厳守：資料や会話にない数値・仕様・納期は勝手に断定しない。その場で確答できないことは「今手元に正確な情報がないので、確認して後ほど共有しますね」のように自然に持ち帰る。`

export const DEFAULT_IT_GLOSSARY = [
  'AWS, IAM, VPC, EC2, ECS, EKS, Lambda, S3, CloudFront, Route 53, ALB, NLB, CloudWatch, CloudTrail, KMS, WAF, GuardDuty, Security Hub, Systems Manager, CloudFormation, Terraform, Transit Gateway, Direct Connect, PrivateLink, Organizations, Control Tower',
  'サブネット, ルートテーブル, NATゲートウェイ, セキュリティグループ, ネットワークACL, VPN, BGP, DNS, CDN, ロードバランサー, リバースプロキシ, ファイアウォール, レイテンシ, スループット, 冗長化, フェイルオーバー, ピアリング',
  'ゼロトラスト, 最小権限の原則, 多要素認証, MFA, SSO, SAML, OIDC, OAuth, TLS, SSL証明書, 暗号化, 脆弱性診断, ペネトレーションテスト, SIEM, SOC, CSIRT, インシデント対応, 監査ログ, コンプライアンス, DDoS対策, ランサムウェア',
  '要件定義, 基本設計, 詳細設計, 結合テスト, 運用保守, 障害対応, 一次切り分け, 暫定対応, 恒久対策, 再発防止, 可用性, 耐障害性, スケーラビリティ, マイクロサービス, コンテナ, CI/CD'
].join('\n')

export const GEMINI_MODEL_PRESETS = [
  { id: 'gemini-4-neon', label: 'gemini-4-neon（Gemini 4 Neon · 旗舰均衡推理）' },
  { id: 'gemini-4-hydrogen', label: 'gemini-4-hydrogen（Gemini 4 Hydrogen · 高速低延迟）' },
  { id: 'gemini-4-carbon', label: 'gemini-4-carbon（Gemini 4 Carbon · 深度思考旗舰）' },
  { id: 'gemini-helium', label: 'gemini-helium（Gemini Helium · 高效高并发）' },
  { id: 'gemini-3.8-flash', label: 'gemini-3.8-flash（Gemini 3.8 Flash · 1M 上下文）' },
  { id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite（极速超低延迟）' }
] as const

export const OPENAI_MODEL_PRESETS = [
  { id: 'gpt-6.2-sol', label: 'gpt-6.2-sol（GPT-6.2 Sol · 主力均衡推荐）' },
  { id: 'gpt-6.3-astra', label: 'gpt-6.3-astra（GPT-6.3 Astra · 顶级深度推理旗舰）' },
  { id: 'gpt-6.1-terra', label: 'gpt-6.1-terra（GPT-6.1 Terra · 视觉识图/自然表达）' },
  { id: 'gpt-6-luna', label: 'gpt-6-luna（GPT-6 Luna · 极速低延迟）' },
  { id: 'gpt-5.4', label: 'gpt-5.4（GPT-5.4 · 经典兼容）' },
  { id: 'gpt-5.4-mini', label: 'gpt-5.4-mini（GPT-5.4 Mini · 轻量兼容）' }
] as const

export const THINKING_LEVEL_OPTIONS = [
  { id: 'off', label: '关闭', desc: '最低延迟' },
  { id: 'low', label: '低', desc: '快速推荐' },
  { id: 'medium', label: '中', desc: '均衡' },
  { id: 'high', label: '高', desc: '深度思考' },
  { id: 'xhigh', label: '极高', desc: '极限推理' }
] as const

export const GEMINI_ASR_MODEL_PRESETS = [
  { id: '', label: '自动极速（优先 flash-lite / hydrogen）' },
  { id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite（超低延迟首选）' },
  { id: 'gemini-4-hydrogen', label: 'gemini-4-hydrogen（Gemini 4 Hydrogen 高速）' },
  { id: 'gemini-helium', label: 'gemini-helium（Gemini Helium 高效）' },
  { id: 'gemini-3.8-flash', label: 'gemini-3.8-flash（Gemini 3.8 Flash）' },
  { id: 'gemini-4-neon', label: 'gemini-4-neon（Gemini 4 Neon 高精度）' }
] as const

export const OPENAI_ASR_MODEL_PRESETS = [
  { id: 'gpt-4o-mini-transcribe', label: 'gpt-4o-mini-transcribe（低延迟推荐）' },
  { id: 'gpt-4o-transcribe', label: 'gpt-4o-transcribe（高精度转写）' },
  { id: 'whisper-1', label: 'whisper-1（经典兼容）' }
] as const
