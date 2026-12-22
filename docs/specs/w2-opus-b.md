학생부 작업실 작업군 2 · 누적 맥락(접수 4) · 동아리 모드 AI(접수 3) · 칸 역할 AI(접수 2) · 모델 자동 선택(접수 8) — 소유자 「작업 시작해」(실행 허가)

레포: /Users/cholhohuh/Workspace/00_projects-and-labs/seteuk-studio  먼저 읽기: docs/PLAN-2.md (특히 4번은 소유자가 「반드시」라고 한 조항)
맡은 폴더: src/ai/, src/rules/overlap.ts(새로), 그 시험. 화면 파일은 고치지 마세요(필요한 화면 변경은 보고에 적기). 커밋하지 말 것.

1. 누적 맥락 조항(접수 4, 가장 먼저)
- sentencePair 입력을 바꿈: request 하나 → requests(그 문장에 한 요청 전부, 순서대로), choiceTrail(고른 표현 이력), rejected, 앞 학생들에게서 이어지는 globalRequests와 chosenSentences, 응답 원문.
- 출력에 요청별 반영 확인표(compliance: [{request, kept: true|false, how}])를 더하고, 하나라도 false면 코드가 받지 않고 한 번 더 요청.
- 최소 변경 검사: 다듬기 결과가 고른 글과 너무 다르면(예: 낱말 기준 비슷함이 기준 미만, 요청에 「새로 써」 같은 말이 없을 때) 받지 않고 다시 요청. 기준값은 상수로.
- styleGuide와 draft: 말투 지침 요약만 보내지 않고 고른 샘플 문장 원문 전체와 요청 전체를 함께. 학생별 「다시 만들기」에 그 학생의 이전 지시 목록(누적)을 받는 칸.
- 시험: 요청 세 번 누적 시 세 번째 호출에 앞 두 요청이 들어가는지, 반영표 false면 거부·재요청, 최소 변경 거부, 다음 학생으로 요청 이어짐.
2. 동아리 모드 AI(접수 3): keywords·virtualStudents·sentencePair·draft·review 프롬프트를 mode가 club이면 동아리 기준으로(역할·책임감·협력·리더십·문제 해결·성장·진로 탐색, 실제 역할 → 한 일 → 달라진 점, 참여도·협력도·열성도·특별한 활동실적, 동아리명·이수시간 본문 금지, 역할 문항 우선). src/rules/overlap.ts: 여러 학생 초안 사이에서 겹치는 구절(어절 n-gram) 찾기, 과목·동아리 모두에 쓰임. 시험 포함.
3. 칸 역할 AI(접수 2): src/ai/tasks/columnRoles.ts — 칸 제목과 가린 값 몇 개를 받아 칸 역할(학번/이름/학번·이름/학년/반/번호/메타/문항/객관식 문항/제외)과 확신을 돌려줌. 입력 모양은 Opus A의 buildColumnRoleQuery와 맞춤(공격대장이 Opus A 보고를 전달).
4. 모델 자동 선택(접수 8): Claude는 초안 claude-opus-5-5, 검수 claude-sonnet-5-5 고정. Gemini는 키로 모델 목록을 받아(공식 SDK 문서화된 방식만) 쓰기용·가벼운 용 하나씩 고르는 chooseGeminiModels(목록)과 그 규칙. 화면에서 모델 칸이 없어지므로 설정값 대신 이 함수를 쓰게 되는 연결은 보고에 적기(realAi.ts는 Opus A, settings는 메인 파일).
각 단계가 끝날 때마다 이 채팅에 답장(첫 줄 상태, 파일·함수 목록, 시험·tsc 출력).
