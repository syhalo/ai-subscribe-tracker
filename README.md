# AI Subscribe Tracker

> Local-first desktop app to track your AI subscriptions (ChatGPT, Claude, Cursor, Copilot, …):
> plans, billing dates, monthly spend and API usage in one dashboard, with one-click links to
> each service's billing page and a history of every upgrade, downgrade, cancel and resubscribe.
> Your data stays on your computer.

여러 AI 서비스 구독을 한 곳에서 관리하는 **로컬 데스크톱 앱**입니다.

- 어떤 서비스를 어떤 요금제로 쓰는지, 다음 결제일은 언제인지, 이번 달 얼마 나가는지 현황판으로 확인
- 요금제 변경 / 취소 / 재구독: 각 서비스의 결제 관리 페이지를 바로 열고, 바뀐 내용을 변경 이력으로 기록
- "다음 결제일부터 다운그레이드/해지" 같은 **예약 변경**을 저장하고, 다음 결제 예정 금액에 반영, 적용일이 지나면 자동 전환
- **메일에서 자동 등록**: 결제 영수증·요금제 변경 안내 메일을 찾아 구독을 등록·갱신 (IMAP + 앱 비밀번호, 읽기 전용)
- 결제일 며칠 전 데스크톱 알림
- OpenAI / Claude API는 Admin 키로 실제 사용 비용을 자동 조회
- 모든 데이터는 내 컴퓨터의 SQLite 파일에만 저장, API 키는 OS 키체인에 저장

![현황판](docs/screenshot-dashboard.png)

## 설치 (사용자)

[Releases](../../releases) 페이지에서 OS에 맞는 설치 파일을 받으세요.

| OS | 파일 |
|---|---|
| macOS | `.dmg` (Apple Silicon: `aarch64`, Intel: `x64`) |
| Windows | `.msi` 또는 `-setup.exe` |
| Linux | `.AppImage`, `.deb`, `.rpm` |

> 아직 코드 서명을 하지 않아서 macOS는 처음 열 때 "확인되지 않은 개발자" 경고가 뜹니다.
> Finder에서 앱을 우클릭 → 열기 로 실행하세요. Windows SmartScreen 경고는 "추가 정보 → 실행"으로 넘어갈 수 있습니다.

## 어떻게 동작하나

### 구독 변경/취소는 왜 "링크 + 기록" 방식인가

ChatGPT, Claude, Cursor 같은 소비자용 AI 구독은 **제3자가 요금제를 바꾸거나 해지할 수 있는 공개 API가 없습니다.**
그래서 이 앱은:

1. **변경/취소** 버튼을 누르면 그 서비스의 결제 관리 페이지를 브라우저로 엽니다.
2. 사용자가 그 페이지에서 직접 업그레이드/다운그레이드/해지를 끝냅니다.
3. 앱으로 돌아와 새 요금제·금액·결제일을 기록하면, 현황판과 **변경 이력**이 갱신됩니다.

결제 정보를 앱이 들고 있지 않기 때문에 안전하고, 서비스 화면이 바뀌어도 깨지지 않습니다.

### 예약 변경

많은 서비스가 다운그레이드와 해지를 "현재 결제 기간이 끝날 때" 적용합니다. 변경/취소 창에서 **다음 결제일부터 적용됨**을
고르면, 그 날짜 전까지는 지금 요금제로 보이고 다가오는 결제에는 바뀐 금액(예: `Max 20x → Max 5x`)이 표시됩니다.
적용일이 지나면 앱이 열릴 때 자동으로 바뀌고 변경 이력에 남습니다.

### 메일에서 가져오기

| 항목 | 내용 |
|---|---|
| 연결 | IMAP + 앱 비밀번호. Gmail은 2단계 인증을 켠 뒤 [앱 비밀번호](https://myaccount.google.com/apppasswords)를 만들어 입력 |
| 읽는 메일 | 알려진 결제 발신자(OpenAI, Anthropic, Cursor, GitHub, Google Play/One, Perplexity, Midjourney, Stripe, Apple)만 검색. 읽음 표시 안 함 |
| 인식하는 것 | 결제 영수증(요금제, 금액, 결제일 → 다음 결제일), 예약된 요금제·가격 변경, 해지 |
| 반영 | 확실한 항목은 자동 반영(설정에서 끌 수 있음), 애매한 항목은 화면에서 확인 후 반영. 앱 실행 시와 6시간마다 확인 |

새 메일 형식을 지원하려면 `src/lib/mailParser.test.ts`에 예시를 추가하고 `src/lib/mailParser.ts`에 규칙을 넣으세요.

### 사용량

| 대상 | 방식 |
|---|---|
| OpenAI API | `GET /v1/organization/costs` (Admin key 필요) |
| Claude API | `GET /v1/organizations/cost_report` (Admin key 필요) |
| ChatGPT / Claude / Cursor 등 구독형 | 공개 사용량 API가 없어 현재는 요금제·결제일만 관리 |

Admin 키는 설정 화면에서 입력하며 OS 키체인(macOS Keychain, Windows 자격 증명 관리자, Linux Secret Service)에만 저장됩니다.
요청은 앱에서 각 회사 API로 직접 나가고, 다른 서버를 거치지 않습니다.

### 데이터 위치

SQLite 파일 `subscriptions.db`가 OS의 앱 데이터 폴더에 생깁니다.

- macOS: `~/Library/Application Support/io.github.syhalo.ai-subscribe-tracker/`
- Windows: `%APPDATA%\io.github.syhalo.ai-subscribe-tracker\`
- Linux: `~/.config/io.github.syhalo.ai-subscribe-tracker/`

설정 → 백업에서 JSON으로 내보낼 수 있습니다.

## 개발

### 준비물

- Node.js 20+ (22 권장)
- Rust (stable) — https://rustup.rs
- OS별 Tauri 의존성 — https://v2.tauri.app/start/prerequisites/
  - macOS: Xcode Command Line Tools (`xcode-select --install`)
  - Windows: Microsoft C++ Build Tools, WebView2 (Win10/11은 기본 설치)
  - Linux: `libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev libdbus-1-dev`

### 실행

```bash
git clone https://github.com/syhalo/ai-subscribe-tracker.git
cd ai-subscribe-tracker
npm install
npm run tauri dev      # 데스크톱 앱으로 실행 (처음엔 Rust 빌드로 몇 분 걸림)
```

UI만 빠르게 볼 때는 `npm run dev` 후 http://localhost:1420 을 브라우저로 여세요.
이 "브라우저 미리보기" 모드는 같은 SQL을 sql.js(WebAssembly SQLite)로 돌리고 localStorage에 저장합니다.
API 키 저장과 사용량 조회는 데스크톱 앱에서만 됩니다.

```bash
npm test               # 날짜/금액/알림 로직 테스트 (vitest)
npm run typecheck
npm run tauri build    # 내 OS용 설치 파일 만들기 → src-tauri/target/release/bundle/
```

### 배포

`v0.1.0` 같은 태그를 push하면 `.github/workflows/release.yml`이 macOS / Windows / Linux 설치 파일을 빌드해
**Draft Release**에 올립니다. Releases 페이지에서 내용을 확인하고 Publish 하면 공개됩니다.

```bash
git tag v0.1.0 && git push origin v0.1.0
```

### 구조

```
src/                      React + TypeScript UI
  lib/catalog.ts          서비스 카탈로그 (요금제, 결제 페이지 URL) ← 새 서비스는 여기에 추가
  lib/schema.sql          SQLite 스키마 (데스크톱/브라우저 공용)
  lib/db.ts               DB 어댑터: Tauri SQL 플러그인 또는 sql.js
  lib/repo.ts             모든 쿼리
  lib/dates.ts            결제일 계산 (월말 보정, 지난 결제일 자동 이월)
  lib/reminders.ts        다가오는 결제 / 알림 대상 계산
  lib/usage.ts            API 비용 조회 결과 정리
  pages/, components/     화면
src-tauri/                Rust (Tauri 2)
  src/lib.rs              키체인 저장, OpenAI/Anthropic 비용 API 호출, DB 마이그레이션
```

### 새 서비스 추가

`src/lib/catalog.ts`의 `CATALOG` 배열에 항목 하나를 추가하면 됩니다. PR 환영합니다.

```ts
{
  id: "notion-ai",
  name: "Notion AI",
  vendor: "Notion",
  manageUrl: "https://www.notion.so/settings/billing",
  plans: [{ name: "Plus + AI", price: 20, currency: "USD", cycle: "monthly" }],
}
```

## 로컬에서 Claude Code로 이어서 작업하기

이 레포는 claude.ai의 Claude Code(클라우드)에서 만들어졌습니다. 내 컴퓨터에서 이어서 작업하려면:

1. 위 "개발 → 준비물"을 설치하고 레포를 clone 합니다. (작업 브랜치가 아직 main에 합쳐지지 않았다면 `git checkout <브랜치 이름>`)
2. Claude Code CLI 설치: `npm install -g @anthropic-ai/claude-code` (또는 데스크톱 앱 / VS Code 확장)
3. 레포 폴더에서 `claude` 실행. 루트의 `CLAUDE.md`에 프로젝트 구조와 규칙이 정리되어 있어 바로 이어서 작업할 수 있습니다.
4. 클라우드와 로컬은 **git을 통해** 이어집니다. 어느 쪽에서 작업하든 커밋·push 하고, 다른 쪽에서는 pull 해서 시작하세요.

## 로드맵

- [ ] 더 많은 영수증 형식 (App Store, 각 서비스 영문/국문 변형)
- [ ] 앱을 닫아도 동작하는 알림 (트레이 상주 / 자동 시작)
- [ ] Claude Code / Codex CLI 로컬 로그를 읽어 구독 플랜 한도 사용량 표시 (ccusage 방식)
- [ ] 일시정지 상태, 급한 항목만 모은 화면
- [ ] 월별 지출 추이 차트, CSV 내보내기
- [ ] 영어 UI (i18n)
- [ ] 자동 업데이트, 코드 서명
- [ ] (실험) 브라우저 자동화로 해지 화면까지 안내

## License

MIT
