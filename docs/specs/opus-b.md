[#148] 학생부 작업실 구현 · AI 호출 모듈 (클로드코드 Opus B)

소유자 지시: 「이제 실제 작업을 해 opus2명과 메인은 fable1명을 투입한다. 고고!」 — 실행 허가입니다.

먼저 읽기: /Users/cholhohuh/Workspace/00_projects-and-labs/seteuk-studio/docs/PLAN.md (공통 안내, 지킬 것, 폴더 나눔)
레포: /Users/cholhohuh/Workspace/00_projects-and-labs/seteuk-studio
맡은 폴더: src/ai/ 와 그 시험. 다른 폴더는 건드리지 마세요. 커밋하지 마세요. package.json과 패키지(@anthropic-ai/sdk, @google/genai, vitest, typescript)는 이미 설치되어 있습니다. npm install은 하지 마세요. 시험은 `npx vitest run tests/ai`처럼 자기 시험만. 설치된 SDK의 실제 API는 node_modules 안의 타입 정의(.d.ts)로 확인하세요.

SDK 사용 규칙: Anthropic은 공식 @anthropic-ai/sdk(TypeScript) 문서에 있는 방식만 쓰세요(추측 금지). 모델 ID는 정확히: claude-opus-5-5, claude-sonnet-5-5, claude-haiku-5-5 (날짜 붙이지 않기). 생각은 adaptive, effort는 호출마다 명시(Opus 5.5 기본이 medium). 구조화 출력은 output_config.format(구 output_format 금지). 거절(stop_reason "refusal") 처리. Gemini는 공식 @google/genai의 문서화된 방식만.

만들 것:
1. ai/providers/: 공통 인터페이스 `generateJSON({system, cacheable, user, schema, effort, maxTokens}) → {data, usage}`.
   - anthropic.ts: 공식 API와 호환 게이트웨이(baseURL, 인증을 x-api-key 또는 Authorization Bearer 중 설정, compat.forceAdaptiveThinking 같은 선택값). 아래 예시 설정 JSON을 붙여 넣으면 읽을 수 있게 `parseProviderConfig()`:
     {"providers":{"baze-claude":{"name":"BAZE Claude","baseUrl":"https://api.baze.co/v1/gateway/claude","api":"anthropic-messages","compat":{"forceAdaptiveThinking":true},"authHeader":true,"models":[{"id":"claude-sonnet-5-5"},{"id":"claude-haiku-5-5"}]}}}
   - gemini.ts: 구조화 출력(responseSchema), 같은 인터페이스.
   - openai.ts: 자리만(미구현 오류).
   - detect.ts: 키 앞부분 판별(sk-ant- → anthropic, AIza → gemini, sk-·sk-proj- → openai(다음 판), 그 밖 → 직접 설정 필요).
2. ai/keys.ts: 키 목록(같은 프로바이더끼리) 순환 — PLAN.md의 오류 표 그대로. 키별 상태(정상/크레딧 부족/월 한도/무효/일시 오류)와 마지막 오류 시각을 돌려줌. 다른 프로바이더로는 자동으로 넘어가지 않고 「묻기」 상태를 돌려줌. 키 값은 로그에 끝 4자리만.
3. ai/knowledge/: 기재요령 지식 문서 — docs/source-gisaeyoryeong-2026-hs.txt(원문)에서 세특·동아리·작성 유의사항(기재 금지 목록, AI 활용 조항, 학생 작성 자료 활용 범위, 명사형 어미·특수문자, 학교명 금지)·글자 수 표 부분만 뽑아 정리한 한국어 문서(원문 문구를 지키고 조항 표시). 프롬프트 캐시가 되도록 고정 문자열로.
4. ai/tasks/: 6가지 호출의 프롬프트와 JSON 스키마 — keywords(역량 후보 16개+응답 속 예+6대 핵심역량 분류), virtualStudents(서로 다른 역량 조합 3명, 여러 학생 응답을 섞되 한 학생 응답을 통째로 쓰지 않음), sentencePair(이번 역량 문장 두 표현, 앞서 고른 문장·떨어진 표현·요청 반영, 떨어진 표현 재사용 금지), styleGuide(고른 샘플 문장들+예전 세특+요청 → 말투 지침), draft(근거 있는 역량 찾기 → 순서로 1~2개 → 말투 지침·분량에 맞춘 초안, 문장별 근거 문항 번호, 응답이 부족하면 쓰지 않음), review(2단계 기재요령 위반+3단계 근거 대조: 응답 내용을 「정리함·해석함」처럼 동사로 옮기는 것은 허용, 응답에 없는 사실 추가·정도 부풀림만 표시). 모두 명사형 어미, 가운뎃점 쓰지 않기, 응답에 없는 사실 금지.
5. 시험: 실제 API 호출 없이 모의 fetch로 — 키 판별, 설정 JSON 읽기, 순환(오류별), 스키마 검증, 거절 처리, 게이트웨이 헤더. 실제 호출 시험은 소유자가 키를 넣고 시킬 때만 따로.

예상 소요: 2~3시간. 끝나면 이 메시지에 답장: 첫 줄 상태, 파일과 내보낸 함수 목록(입출력 한 줄씩), 각 프롬프트의 한 줄 요약, 시험 출력, 더 필요한 패키지(설치하지 말고 이름만), ls -l. 확인이 필요한 SDK 사용법은 추측하지 말고 문서를 확인하거나 질문으로.
