# ☁️ Clover Office

클로버와 함께 쓰는 **오늘의 사무실**입니다. 크림빛 배경에 파스텔 카드로 일정·프로젝트·자동 감시·회고를 한눈에 보고,
아래 탭에서 일정과 체크를 직접 고칩니다. **마스터님의 Google 계정으로 로그인**해야 열리고, 로그인한 기기끼리
Firebase Realtime Database로 실시간으로 함께 바뀝니다. 로그인 전에는 잠금 화면만 보이고 어떤 개인 데이터도 내려가지 않습니다.

- 🔒 **잠금 화면**: `Clover Office 🔒` + `Google로 로그인` 버튼만 보입니다. 승인된 계정이 아니면 즉시 로그아웃됩니다.
- 🌤 **히어로**: 따뜻한 햇살이 드는 서재 책상의 하늘색 `ㅎ` 캐릭터 — 말풍선을 누르면 오늘 상황에 맞는 한마디로 바뀝니다.
- 📊 **요약 바**: 가동 모듈 / 오늘 완료 / 진행 중 / 대기 메모 — 모든 숫자가 실제 카드·체크 데이터에서 계산됩니다.
- 🗂 **2×2 파스텔 카드**: `📅 일정` · `🚀 프로젝트` · `🔍 자동 감시` · `📝 회고 · 메모`, 각 카드의 `상세 보기 →`는 편집 가능한 시트로 열립니다.
- 📱 **하단 탭**: `홈` / `일정` / `체크` — 일정 추가·수정·완료, 체크 토글·추가가 실제로 저장됩니다.
- 🕰 **지난 버전**: 전대물 오피스맵은 [`legacy/`](legacy/)로 남겨 두었습니다.

## 접속

<https://www.wolabal.com/ppickm/>

## 사용법

1. 잠금 화면에서 `Google로 로그인`을 누릅니다(팝업이 막히면 자동으로 리디렉션 로그인으로 넘어갑니다).
2. 상단 `LIVE · MM.DD` 뱃지를 누르면 로그인한 계정과 실시간 연결 상태를 확인하고 `로그아웃`할 수 있습니다.
3. 홈 카드의 `상세 보기 →`에서 일정·프로젝트 작업·감시 항목·메모를 추가/수정/삭제합니다.
4. 하단 `일정` 탭에서 날짜·시간·이름으로 일정을 추가하고, `체크` 탭에서 할 일을 체크합니다.

## 동기화 · 보안

| 항목 | 내용 |
| --- | --- |
| 로그인 | Firebase Authentication · Google 제공업체 (`signInWithPopup`, 팝업 차단 시 `signInWithRedirect`) |
| 허용 계정 | `sungjuni99@gmail.com` 한 명. 다른 계정은 로그인 직후 `signOut()` |
| 데이터 | Firebase Realtime Database `/clover-office/v1/data/{kind}/{id}` |
| 보안 규칙 | 루트 `.read`/`.write` 모두 `auth.token.email_verified == true && auth.token.email == 'sungjuni99@gmail.com'` |
| 저장 | 항목 단위 `updatedAt` 최신값이 이기고, 삭제는 tombstone(`deleted: true`)으로 전파. `localStorage`는 이 기기 캐시 |

- 프로젝트: `clover-office-hq` (Spark 무료 플랜, Realtime Database 리전 `asia-southeast1`)
- 공개 MQTT 릴레이(작전 코드 `0501`)와 그 자동 동기화는 **제거**했습니다. 비로그인 상태에서는 읽기도 쓰기도 되지 않습니다.

## 파일 구성

```
index.html     화면 마크업 (잠금 화면 · 히어로 · 요약 · 카드 · 탭 · 시트 · 계정)
style.css      디자인 (크림/파스텔, 모바일 퍼스트 + 데스크톱 반응형)
app.js         상태·렌더링·입력 처리·로그인 게이트
sync.js        Firebase Auth + Realtime Database 동기화 계층 (firebaseConfig 포함)
assets/        히어로 이미지 (hero-clover.jpg · @1x/2x)
legacy/        이전 전대물 오피스맵 (index.html · style.css · app.js · characters.js)
```
