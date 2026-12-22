# 학생부 작업실 구현 공통 안내 (모든 대원이 먼저 읽기)

소유자 실행 허가: 「고고!」 (2026-12-16). 편성: 메인 클로드코드(Fable) 1, 클로드코드(Opus) 2.

## 무엇을 만드나
고등학교 선생님이 자기가 만든 설문 결과 엑셀을 올리면, AI가 과목 세특(또는 동아리 특기사항) 초안을 쓰고 선생님이 다듬어 최종본을 엑셀로 받는 웹앱.

전체 계획(꼭 읽기): /Users/cholhohuh/Workspace/99_outputs/seteuk-app/2026-12-16_plan/index.html
화면 출발점(마지막 와이어프레임): /Users/cholhohuh/Workspace/99_outputs/seteuk-app/2026-12-16_wireframe/index.html
기재요령 원문 텍스트(2026 고등학교): docs/source-gisaeyoryeong-2026-hs.txt
예시 설문 엑셀(읽기만, 레포에 복사·커밋 금지, 학생 이름을 화면·로그·테스트 출력에 찍지 말 것):
- /Users/cholhohuh/Downloads/TalkFile_2026 2학기 통합과학 수업 돌아보기!.xlsx.xlsx (56명, 서술형 11문항)
- /Users/cholhohuh/Downloads/TalkFile_2026 2학기 방송반 활동.xlsx.xlsx (8명, 4문항)

## 확정된 구성
- 서버·로그인·데이터베이스 없음. 공개 정적 HTML 한 페이지(Vite + TypeScript, 빌드 결과 정적 파일).
- API 키는 앱에 넣지 않음. 사용자가 설정 화면에서 직접 입력. 「이 컴퓨터에 기억」 기본 끔(끄면 sessionStorage, 켜면 localStorage). 키는 JSON·엑셀·로그 어디에도 넣지 않음.
- 첫 판 프로바이더: Claude(Anthropic, 그리고 Anthropic Messages 호환 게이트웨이: baseUrl·인증 헤더 방식 설정 가능) + Gemini. 키 앞부분으로 자동 판별(sk-ant- → Claude, AIza → Gemini), 그 밖은 「직접 설정」. GPT는 다음 판(어댑터 자리만).
- 브라우저에서 API 직접 호출: Anthropic SDK `dangerouslyAllowBrowser: true`, Gemini는 @google/genai. 외부 CDN 스크립트 금지(모두 번들), CSP로 접속처를 API 주소로만 제한.
- 키 순환: 같은 프로바이더 키끼리만. 402 billing_error / 429 enforced_spend_limit_reached / 401·403 → 다음 키, 429 retry-after 짧으면 같은 키 재시도, 529·5xx → 키 바꾸지 않고 재시도, 400 → 오류 표시. Gemini도 대응 오류로 같은 규칙.
- 저장: 진행 작업은 IndexedDB 자동 저장, JSON 내려받기·올리기로 이어 하기, 최종 결과 엑셀(.xlsx, SheetJS).
- 학번·이름은 AI로 보낼 때 「학생 A」로 바꾸는 스위치(기본 켬), 응답 본문 속 이름도 가림.

## 흐름(화면)
시작 → 1 설문 올리기(필수) → 2 역량 월드컵 → 3 말투(선택, 예전 세특 여러 편) → 4 표현 월드컵(가상 학생 3명 × 문장 하나씩 두 표현, 카드 안 「이 문장으로 할게요」「더 다듬어볼게요」+요청 입력, 떨어진 표현 재등장 없음) → 5 작업 표(전체 초안, 학생 상세, 검수 3단계) → 6 내보내기. 설정 화면. 탭: 과목 세특 / 동아리 특기사항.
AI가 일하는 동안 「AI가 다듬고 있어요」 같은 로딩 표시.

## 지킬 것
- 브라우저(Chrome·Edge, 화면 없는 시험 포함)를 띄우지 않음. 단위 시험(vitest, jsdom)과 빌드로 확인.
- git commit은 메인(Fable)만 함. Opus 대원은 자기 폴더만 고치고 커밋하지 않음. push·배포·원격 연결은 소유자 승인 전 금지.
- 비밀값(키)을 파일·출력·채팅에 쓰지 않음. 실제 API 호출 시험은 소유자가 키를 넣고 시킬 때만(그 전에는 모의 응답).
- 화면 문구: 사용법·동작 설명 문장 넣지 않음(소유자가 지정한 안내 문장만). AI 티 나는 말투·장식 금지. 글자 크게(본문 21px 안팎), 중요한 말은 색·크기로 강조, 같은 메뉴 두 번 두지 않음, 모바일 기본.
- 요청한 것만. 더 필요하다고 본 것은 넣지 말고 보고.
- 완료 보고 첫 줄 `상태: 완료|질문|오류`, 증거(시험 출력, 파일 목록·수정 시각) 필수.

## 폴더 나눔(겹치지 않게)
- `src/survey/`, `src/rules/`, `src/export/` + 그 시험: 클로드코드(Opus) A
- `src/ai/` (프로바이더 어댑터, 키 순환, 프롬프트, 기재요령 지식 `src/ai/knowledge/`) + 그 시험: 클로드코드(Opus) B
- 그 밖 전부(앱 뼈대 package.json·vite 설정, `src/app/`, 화면, 상태·저장, 설정, 통합, 커밋): 메인 클로드코드(Fable)
- 공통 타입은 `src/types.ts` 하나(메인 소유). Opus 대원은 필요한 타입을 자기 폴더 `types.ts`에 두고 메인이 합침.

## 이미 설치된 패키지 (공격대장이 2026-12-16 22:30에 설치)
dependencies: @anthropic-ai/sdk 1.21, @google/genai 3.10, xlsx 0.20.3(SheetJS 공식 배포)
devDependencies: vite 8, typescript 7, vitest 4, jsdom, fake-indexeddb
Opus 대원은 npm install을 하지 마세요(동시 설치 충돌). 패키지가 더 필요하면 보고에 적고, 설치는 메인이 합니다.
