// 명단에 없는 이름을 글자 짝으로 찾음.
// findFullNames: 「김태윤」「박서연이랑」처럼 성+이름 꼴이 뚜렷한 말만. 기본 이름 가림에서 참고로만 보여 줌(다음 단계를 막지 않음).
// findNameLike: 모르는 말까지 이름으로 의심하는 짐작. 평범한 낱말도 걸리므로 기본 가림에는 쓰지 않고, AI가 쓴 초안에 이름이 새는지 볼 때만 씀.

/** 이름 뒤에 붙는 말 */
const PARTICLE = '에게서|한테서|이었|이라|이란|이랑|이나|이든|이며|이고|이야|이여|이네|이지만|인데|인지|께서|에게|한테|더러|하고|처럼|보다|부터|까지|마저|조차|만큼|밖에|대로|마다|같이|같은|커녕|라는|라고|라서|라며|라도|라|란|든지|든|에서|으로|로|에|들|쯤|뿐|께|과|와|은|는|이|가|을|를|의|도|만|랑|네|나|아|야|님|임|였|음|던|다는|다고|서';
/** 「이랑은」 「네까지」 「한테서도」처럼 몇 개가 이어져도 한 덩어리로 봄 */
export const CHAIN = `(?:${PARTICLE})+`;
const CHAIN_ONLY = new RegExp(`^${CHAIN}$`);
/** 이 말 앞에서는 흔한 낱말이 아니면 모두 의심. 사람에게 주로 붙거나 이름씨에만 붙는 말 */
const WIDE = /^(?:과|와|은|는|이?랑|이?네|만큼|보다|처럼|에게|한테|더러|이?라는)/;

const set = (s: string): Set<string> => new Set(s.split(/\s+/).filter(Boolean));

/** 이름 첫 글자와 끝 글자로 자주 쓰는 글자. 이 짝이면 다른 조사 앞에서도 의심 */
const FIRST = new Set('단라루율온솔철가건경규기나다도동라리민범병보상서석선성세소수승시아연영예용우원유윤은이인재정종주준지진찬창채태하한해현형혜호효희');
const LAST = new Set('건결경규근기나늘니라란람랑래려련린림민범별빈상서석선섭성솔수숙순슬승아안연영예오온완용우욱원유윤율은음의인일재정제주준중지진찬채철태하한현혁형혜호환후훈휘희');

const SURNAME = new Set('김이박최정강조윤장임한오서신권황안송류홍전고문양손배백허유남심노하곽성차주우구민진지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용예경봉사부');
const TWO_SURNAME = /^(?:남궁|황보|제갈|선우|독고|사공|서문)(?=.)/;

/** 앞말이 이 글자로 끝나면 「하는」「에는」「들은」 같은 풀이말·겹조사로 봄 */
const VERB_END = new Set('하되지있없이리기치시키우오가보주르내나두려서드누추꾸트푸구쓰크에들게만도부까던않남맡먹씻읽적앉받닦웃걷듣묻걸열쉬뛰채세매깨다라고면과와로거며라러려및뜨끄히아어해져같');

/** 흔한 낱말. 여기 없는 말은 한 번 물음 */
const COMMON = set(`
  오늘 내일 어제 결과 처음 다음 마음 마지막 아침 점심 저녁 시간 요일 주말 평일 방학 학기 학년 학급 학교 교실 복도 급식 급식실 운동장 도서관 강당 체육관 화장실 교무실 보건실 과학실 음악실 미술실 게시판 칠판 창문 책상 의자 사물함 청소 당번 분리배출
  수업 과목 국어 영어 수학 과학 사회 역사 도덕 체육 음악 미술 기술 가정 한문 정보 진로 시험 숙제 과제 발표 토론 토의 실험 조사 보고서 자료 필기 노트 공책 교과서 문제 문제집 답안 질문 대답 설명 설문 응답 연습 복습 예습 공부 독서 일기 일지 글쓰기 문장 단어 내용 제목 주제 의견 생각 이유 이유 원인 방법 방식 방향 과정 순서 순서표 계획 계획표 목표 규칙 약속 역할 책임 책임감 능력 성격 태도 습관 버릇 자세 노력 경험 활동 행동 행사 축제 부스 공연 연극 연주 합창 노래 악기 기타 피아노 그림 포스터 사진 영상 영화 신문 신문지 문집 기사 원고 편지 안내문 안내판 현수막 소품 무대 의상
  모둠 모둠원 모둠장 반장 부반장 조장 조원 팀장 팀원 회장 회의 회의록 임원 대표 담당 담당자 구성원 주인공 전교생 전시회 발표회 동아리 부원 선생님 교사 학생 학생들 친구 친구들 선배 후배 급우 동생 형제 남매 부모 부모님 가족 엄마 아빠 어른 아이 사람 사람들 이웃 상대 상대방 자신 본인 서로 모두 누구 우리 저희 자기 다른 여러 어떤 이런 그런 저런 무엇 이것 그것 저것 여기 거기 저기 지금 이제 나중 이후 이전 이번 지난 최근 요즘 평소 가끔 자주 매일 매주 하루 이틀 사흘 한달 동안 일부 전부 절반 대부분 나머지 하나 둘째 첫째 셋째 이상 이하 정도 수준 기준
  갈등 다툼 싸움 화해 오해 문제점 해결 해결책 도움 배려 공감 경청 협동 협력 협업 소통 대화 이야기 인사 예의 존중 이해 용기 자신감 관심 흥미 호기심 재미 기분 감정 걱정 고민 실수 실패 성공 성장 변화 반성 성찰 강점 약점 장점 단점 특징 차이 차이점 공통점 의미 가치 중요성 필요성 가능성 창의성 독창성 정직 성실 성실성 끈기 도전 참여 봉사 나눔 안전 환경 건강 체력 운동 달리기 줄넘기 축구 농구 배구 야구 피구 탁구 배드민턴 수영 체조 경기 게임 놀이 춤추기 텃밭 화단 화분 식물 동물 강아지 고양이 쓰레기 재활용 재활용품 우유 우유팩 간식 도시락 물건 준비물 도구 재료 가방 필통 연필 지우개 우산 체육복 교복 신발 휴대폰 핸드폰 스마트폰 컴퓨터 노트북 인터넷 유튜브 이어폰 프로그램 코딩 로봇 기계 장치 모형 작품 그래프 도표 지도 달력 종이 색종이 풀이 풀이법 공식 개념 원리 이론 뉴스 소설 시집 만화 책임자 도서 대출 기록 기록장 정리 정돈 준비 연락 연락망 공지 알림 안내 마감 마감일 일정 일정표 시간표 기간 기한 횟수 개수 번호 이름 이름표 자리 위치 구역 장소 주변 가운데 앞쪽 뒤쪽 옆쪽 중간 마무리 시작 끝남 봄날 여름 가을 겨울 봄철 날씨 비옷 월요일 화요일 수요일 목요일 금요일 토요일 일요일
  경영학 심리학 의학 공학 법학 철학 경제 경영 정치 문화 예술 기자 작가 의사 간호사 교수 변호사 경찰 소방관 요리사 사서 화가 가수 배우 선수 감독 심판 관객 손님 주민 시민 국민 직업 직장 회사 전공 대학 고등학교 중학교 초등학교 학원 교육 상담 치료 병원 약국 세상 세계 나라 한국 미국 일본 중국 서울 지역 마을 동네 사회자 진행자 발표자 기록자 참가자 관리자 유인물 소감 소감문 감상 감상문 독후감 별명 말투 목소리 표정 눈빛 손글씨 글씨 글씨체 색깔 모양 크기 높이 길이 무게 넓이 온도 속도 거리 방송 방송반 안경 조용 이쪽 저쪽 그쪽 한쪽 양쪽 반쪽 이날 그날 당일 전날 다음날 새벽 오전 오후 종례 조례 쉬는 자율 자습 등교 하교 지각 결석 조퇴 출석 출결 벌점 상점 칭찬 격려 응원 박수 웃음 울음 눈물 땀방울 괜찮 그림자 장난 장난감 주의 정의 우정 주인 인원 선정 동의 동기 유지 유의 이용 인기 인성 인형 인상 영재 연기 예선 예정 예상 용지 원서 우선 우수 우연 우주 현상 현재 형태 효율 준수 정성 정지 정상 종일 주일 지하 창의 한지 성의 성인 성우 서기 서재 상의 상상 보완 보호 상호 선의 선호 석유 승진 재주 소재 소수 시선 시상 시인 진정 진지 기상 기호 동선 도안 수정 수선 수상 수기 인정 하지 해서 유연 유산 원주 다수 도우 라인 라면 이의 아래 아예 나의 가지 가상 한정 시기 기지 우기 예기 지기 정기 경우 연하 주기 도중 우의 보기 하기 나기 이기 지나
  상태 운영 숫자 관계 분위기 반응 부분 전체 단계 기회 상황 조건 결정 선택 추천 판단 확인 관찰 분석 비교 발견 발명 제작 수리 정답 오답 채점 예시 사례 근거 증거 주장 반론 논리 설계 구조 기능 효과 영향 범위 종류 분류 목록 명단 출처 인용 참고 검색 사용 사용법 적용 활용 조별 학습 학습지 활동지 공강 벽화 벽보 배경 장면 대본 역할극 촬영 편집 녹음 자막 음식 과일 채소 간장 급식소 식당 식판 줄서기 자전거 버스 지하철 교통 신호 신호등 계단 현관 건물 천장 바닥 벽면 선풍기 에어컨 전등 전기 소등 창틀 먼지 걸레 빗자루 물통 물뿌리개 물감 가위 테이프 상자 봉투 비닐 플라스틱 종이컵 텀블러 고장 파손 분실 분실물 임무 업무 과업 절차 관찰일지 문구 낱말 어휘 표현 발음 문법 독해 해석 번역 원문 본문 요약 결론 서론 본론 초안 완성 완성본 수행 수행평가 평가 점수 성적 등급 석차 모의고사 기말 중간고사 기말고사 학년말 학기말 연말 연초 월말 새학기 개학 개학식 졸업 졸업식 입학 입학식 소풍 수학여행 체험 체험학습 견학 답사 캠프 캠페인 봉사활동 체육대회 합창대회 대회 시합 우승 상장 상품 선물 생일 파티 여행 휴일 명절
  은상 금상 동상 항목 분량 끝말 상한 한글 쉼표 구절 요청 예문 메모 기관 막음 사안 사실 별칭 공백 검수 건수 사정 문항 역량 포용 도착점 의식 예방 자원 동작 흐름 나아
  시연 도형 손수건 가서 나서 해서 보지 주지 나온 보일 가진 정한 인한 지정한 이나 아니 이란 아주 보아 보태 여기서 기재 정정 승인 보안 유형 규정 성별 지정 진보 위원 소지 정규 보건 연중 구성 우수한 유용 보유 수용 공정 선별 연결 편성 변경 인재 건의 조리 상승 연한 해제 시안 경연 경진 모범상 조건 지우지 먼저 함께 많이 자주 같이 직접 다시 계속 바로 모든 새로 따로
  전반 후반 원래 세서 움직 움직이 가려 다투 살피 단순 단원 합의 일상 기존 휴식 리듬 기구 절약 희망 분야 조율 조정 설정 탐색 정해진 한결같이
  찬성 뒷문 앞문 선반 미루 이라 원하 정하 전하 변하 통하 향하 피하 구하 권하 강하 심하 말하 편하 행하 대하 아니라 이러 그러 어쩌 기다림 서서 쌓이 알리 예민
  장기자랑 분필 창닦이 찾아 챙기 챙겨 챙기는 하자는 쓰자는
`);

/** 글자 짝으로는 이름인지 알기 어려운 이름 */
const OTHER_NAMES = set(`철수 슬기 두리 빛나 새롬 로운 이든 한빛 가람 보람 아름 미래 단비 광수 샛별 봄이
  보미 규리 예리 혜리 효리 유미 은미 선미 영미 경미 소미
  소피아 케빈 제임스 마이클 에밀리 다니엘 데이비드 안나 엘리 루카스 올리비아 에마 엠마 노아 리암 알렉스 토마스 벤자민 올리버 에이든 마리아 엘레나 나탈리 줄리아 빅토리아 알리 무함마드 아미나 응우옌 흐엉 투이 바트 사라 레오 루나 클로이 제니 토니 앤디 크리스 대니얼 조슈아 저스틴 브라이언 스테파니 미셸 유키 하루토 메이 웨이 미카엘 초롱`);

const closed = (word: string): boolean => (word.charCodeAt(word.length - 1) - 0xac00) % 28 !== 0;

/** 앞말의 받침과 조사가 맞는지. 「태윤와」 같은 꼴은 조사로 보지 않음 */
function fits(word: string, chain: string): boolean {
  if (/^(?:은|이|을|과|으로|아(?!니))/.test(chain)) return closed(word);
  if (/^(?:는|가|를|와|랑|네|야|라|란|든|였)/.test(chain)) return !closed(word);
  return true;
}

const usualGiven = (g: string): boolean => OTHER_NAMES.has(g) || (g.length === 2 && FIRST.has(g[0]!) && LAST.has(g[1]!) && !COMMON.has(g));

/** 「다은」 「김다은」처럼 이름에 자주 쓰는 글자로 된 말 */
export function isUsualName(word: string): boolean {
  if (COMMON.has(word)) return false;
  // 「조용한」 「정해진」 「사정은」처럼 흔한 낱말에 끝말이나 조사가 붙은 꼴
  if (word.length === 3 && COMMON.has(word.slice(0, 2)) && /[한된진인은는이가을를의도라]$/.test(word)) return false;
  if (TWO_SURNAME.test(word)) return usualGiven(word.slice(2));
  return usualGiven(word) || (word.length === 3 && SURNAME.has(word[0]!) && usualGiven(word.slice(1)));
}

/** 「잃은 후배」 「조용한 선생님」의 앞말처럼 꾸미는 말. 이름에 자주 쓰는 글자면 이름으로 봄 */
export function isModifier(word: string): boolean {
  if (COMMON.has(word)) return true;
  if (/[한할된될]$/.test(word) && COMMON.has(word.slice(0, -1))) return true;
  return /[은는던한할된될운난린친진든선간본온른긴킨인올갈줄볼울의에서고며게히를을도와과로]$/.test(word) && !isUsualName(word);
}

function isNameLike(word: string, chain: string): boolean {
  if (COMMON.has(word) || word.endsWith('쪽') || !fits(word, chain)) return false;
  // 「보인다는」「된다는」「빠진다고」처럼 풀이말 뒤에 붙는 인용 끝말은 사람 이름에 붙지 않음(이름은 「라는/라고」)
  if (/^(?:다는|다고)/.test(chain)) return false;
  // 「하자는」「쓰자는」「보자는」처럼 풀이말 줄기에 붙는 청유 꼴은 뺌(「영자는」「순자는」 같은 이름은 유지)
  if (chain === '는' && word.length === 2 && word[1] === '자' && VERB_END.has(word[0]!)) return false;
  if (/^..[하되]$/.test(word) && COMMON.has(word.slice(0, 2))) return false; // 이해하는, 정리되는
  if (/^는/.test(chain) && word.length === 3 && /[하되으]려$/.test(word)) return false; // 전하려는, 찾으려는
  if (isUsualName(word)) return true;
  // 「부장혁이가」「위원준이를」처럼 성+2글자(받침 있음)+이+(조사) 꼴은 사람 이름으로 봄
  if (
    word.length === 3 &&
    SURNAME.has(word[0]!) &&
    closed(word) &&
    !VERB_END.has(word[2]!) &&
    !/[닦깎꽂잡넓]/.test(word[2]!) &&
    /^이(?:가|는|를|의|도|랑|와|네|에게|한테|만큼|보다|처럼)/.test(chain)
  ) return true;
  // 이름에 드물게 쓰는 글자여도 WIDE 앞이면 물음. 풀이말 꼴은 뺌
  if (!WIDE.test(chain) || (word.length === 3 && !SURNAME.has(word[0]!)) || word.length > 3) return false;
  // 「찾아와」 「가져와」 「챙겨와」
  if (/^와/.test(chain) && /[아어여려져러해겨켜쳐펴혀워내]$/.test(word)) return false;
  return /^[과와]/.test(chain) || !VERB_END.has(word.at(-1)!);
}

/** 한 글자 이름에 붙는 「이」: 「혁이가」 「솔이네」. 「높이가」 「종이를」 같은 낱말은 뺌 */
const ONE = /^([가-힣])이((?:에게|한테|처럼|보다|만큼|하고|가|는|를|의|도|랑|와|네|야|만|께)(?:[가-힣]*))$/;
const ONE_WORDS = new Set('높깊길놀풀먹넓벌맞걸꽂잡굽깎떨절많같없굳곧종덮볶끝것뿐일말편꿈힘책늦손때곳뜻앞뒤옆속겉밖안쌓붙줄끓섞놓녹죽들눌묶깎닦엮꺾쏠찍박');
/** 다른 낱말로 거의 쓰지 않는 한 글자 이름. 「이」 없이 조사만 붙어도 물음 */
const ONE_NAMES = new Set('준혁찬빈훈율겸웅윤현솔규린섭환엘');
/** 「나에게」 「반에게」처럼 이름이 아닌 한 글자 */
const ONE_PERSON = new Set('짝나너남저내네팀반조형적개그둘셋넷왕신벗딸손눈몸곳새말소닭꽃애걔쟤얘뭐');

function isOneSyllable(token: string): boolean {
  const nick = ONE.exec(token);
  if (nick && closed(nick[1]!) && !ONE_WORDS.has(nick[1]!) && (CHAIN_ONLY.test(nick[2]!))) return true;
  const stem = token[0]!;
  const chain = token.slice(1);
  if (!CHAIN_ONLY.test(chain) || !fits(stem, chain)) return false;
  if (/^(?:에게|한테|더러)/.test(chain)) return !ONE_PERSON.has(stem);
  return ONE_NAMES.has(stem) && /^(?:과|은|을|의|이랑|이네|만큼|보다|처럼|하고|도(?!록))/.test(chain);
}

export interface NameLike {
  start: number;
  end: number;
  chain: string;
}

const NEAR = /^\s+(?:걔|얘|쟤|그\s?애|[군양](?:이|은|의|과|에게|한테)(?![가-힣])|씨(?![가-힣])|씨(?:가|는|를|의|도|와|랑|네|에게|한테|라고|라는))/;
/** 「해인이라는 친구」 「도토리라고 불리는」의 앞말은 글자와 상관없이 부르는 이름 */
const CALLED = /^(.{2,8}?)(?:이?라는(?=\s*(?:친구|아이|애|학생|동생|별명|애칭|이름))|이?라고(?=\s*(?:불|부르|부른|부름)))/;

/** 「보미(5반)」 「하람 (2학년 3반)」 「다온(옆 반)」: 괄호 안의 반은 앞말이 사람이라는 표시. 뒤의 조사까지 한 덩어리로 봄 */
const CLASS_AFTER = new RegExp(`^\\s?[(（[]\\s*(?:\\d{1,2}\\s*학년(?:\\s*\\d{1,2}\\s*반)?|\\d{1,2}\\s*[-–]\\s*\\d{1,2}|(?:\\d{1,2}|옆|같은|다른|우리)\\s*반)[^()（）[\\]]{0,8}[)）\\]](?<chain>${CHAIN})?(?![가-힣])`);
/** 「규리 쪽 말도」: 편을 가리키는 「쪽」 */
const SIDE_AFTER = new RegExp(`^\\s쪽(?:${CHAIN})?(?![가-힣])`);
/** 「쪽」이나 「(5반)」 앞에 오는, 이름이 아닌 말. 여기와 COMMON에 없는 말은 물음 */
const PLACE = set(`
  오른 왼 반대 아래 위 뒤 앞 옆 안 바깥 겉 속 맞은편 건너 건너편 가운데 중간 양 한 두 세 네 다섯 여섯 일곱 여덟 아홉 열 스무 서른 마흔 쉰 몇 첫 이 그 저 어느 동 서 남 북 동남 산 바다 강 하늘 땅 문 벽 창 해 물
  창가 문가 구석 모서리 정문 후문 옥상 정원 연못 수돗가 세면대 개수대 싱크대 급수대 정수기 신발장 칠판 교탁 교단 단상 책장 책꽂이 서가 화면 스크린 출구 입구 골대 골문 철봉 트랙 주차장 매점 경비실 행정실 방송실 상담실 교장실 체육실 무용실 동아리실 자습실 컴퓨터실 기술실 가정실 소강당 별관 본관 신관 후관 관중석 객석 좌석 수비 공격
  찬성 반대 긍정 부정 이긴 진 문과 이과 인문 자연 예체능 감성 이성 실용 기획 홍보 진행 총무 회계 디자인 개발 음향 조명 촬영 편집 다수 소수 상대 우승 결승 응원 청군 백군 홍팀 백팀 청팀 줄다리기 계주 이어달리기 피구 축구 농구 합창 연극 전시 체험 부스 급식 청소
`);

/** 「(5반)」이나 「쪽」 앞에 혼자 선 말이 사람 이름일 수 있는지. 글자와 상관없이 모르는 말은 모두 물음 */
function isUnknownPerson(word: string, side: boolean): boolean {
  if (COMMON.has(word) || PLACE.has(word) || word.includes('쪽') || isModifier(word)) return false;
  if (word.length === 2) return true;
  if (word.length === 3) return SURNAME.has(word[0]!) || !side;
  return word.length === 4 && TWO_SURNAME.test(word);
}

/** 성+이름 꼴 뒤에 오면 꾸미는 말·풀이말로 보는 끝 글자. 「신기한」「선정한」「정리하」「기다려」 */
const FULL_NOT_END = /[한할된될던운는을를의게히고며서면도로와과하되려워줘어해]$/;
/** 참고로 보일 성+이름 꼴의 성. 흔한 성만 봄(「기다린」「배경지」처럼 성으로도 쓰는 글자로 시작하는 낱말이 많음) */
const TOP_SURNAME = new Set('김이박최정강조윤장임한오서신권황안송류홍전고문양손배백허유남심노하곽성차주우구');

/** 「김태윤」 「남궁다현」처럼 흔한 성과 이름 글자로 된 말 */
function isFullName(word: string): boolean {
  if (COMMON.has(word) || OTHER_NAMES.has(word)) return false;
  if (word.length === 4) return TWO_SURNAME.test(word) && usualGiven(word.slice(2));
  if (word.length !== 3 || !TOP_SURNAME.has(word[0]!) || FULL_NOT_END.test(word)) return false;
  // 「배경지」 「이상한」 「정성이」처럼 흔한 낱말로 시작하는 말
  if (COMMON.has(word.slice(0, 2))) return false;
  return usualGiven(word.slice(1));
}

/** 명단에 없는데 성+이름 꼴이 뚜렷한 말. 뒤에 조사가 붙어도 찾음 */
export function findFullNames(text: string, notName: RegExp): NameLike[] {
  const out: NameLike[] = [];
  for (const m of text.matchAll(/(?<![가-힣])[가-힣]{3,12}(?![가-힣])/g)) {
    const token = m[0];
    if (notName.test(token) || COMMON.has(token)) continue;
    for (const n of [4, 3]) {
      if (n > token.length) continue;
      const stem = token.slice(0, n);
      const chain = token.slice(n);
      if (chain && (!CHAIN_ONLY.test(chain) || !fits(stem, chain))) continue;
      if (!isFullName(stem)) continue;
      out.push({ start: m.index, end: m.index + token.length, chain });
      break;
    }
  }
  return out;
}

export function findNameLike(text: string, notName: RegExp): NameLike[] {
  const out: NameLike[] = [];
  for (const m of text.matchAll(/(?<![가-힣])[가-힣]{2,12}(?![가-힣])/g)) {
    const token = m[0];
    const rest = text.slice(m.index + token.length);
    const hit = (stem: number): void => {
      out.push({ start: m.index, end: m.index + token.length, chain: token.slice(stem) });
    };
    if (notName.test(token) || COMMON.has(token)) continue;
    const cls = CLASS_AFTER.exec(rest);
    if (cls && isUnknownPerson(token, false)) {
      // 반까지 함께 지움. 반을 남기면 누구인지 좁혀짐
      out.push({ start: m.index, end: m.index + token.length + cls[0].length, chain: cls.groups?.chain ?? '' });
      continue;
    }
    if (SIDE_AFTER.test(rest) && isUnknownPerson(token, true)) {
      hit(token.length);
      continue;
    }
    // 「규리쪽」처럼 붙여 쓴 꼴
    const joined = /^([가-힣]{2,4})쪽(.*)$/.exec(token);
    if (joined && (!joined[2] || CHAIN_ONLY.test(joined[2])) && isUnknownPerson(joined[1]!, true)) {
      out.push({ start: m.index, end: m.index + joined[1]!.length, chain: '' });
      continue;
    }
    // 「채원아」를 성+이름 「채+원아」로 보지 않게 함
    if (token.length === 3 && usualGiven(token.slice(0, 2)) && CHAIN_ONLY.test(token[2]!) && fits(token.slice(0, 2), token[2]!)) {
      hit(2);
      continue;
    }
    // 조사 없이 쓴 이름: 「민재 걔가」 「선율, 지후와」 「다빈 씨」
    if (isUsualName(token) || (token.length <= 4 && NEAR.test(rest) && !isModifier(token) && !VERB_END.has(token.at(-1)!))) {
      hit(token.length);
      continue;
    }
    const called = CALLED.exec(token + rest);
    if (called && called[1]!.length < token.length && !COMMON.has(called[1]!)) {
      hit(called[1]!.length);
      continue;
    }
    if (isOneSyllable(token)) {
      hit(1);
      continue;
    }
    // 긴 이름부터 비교함. 앞부분이 흔한 낱말+조사(「장기자랑을」「분필과」)로 맞아떨어지면 더 짧게 쪼개지 않음
    for (const n of [...new Set([5, 4, 3, 2])]) {
      if (n < token.length && CHAIN_ONLY.test(token.slice(n))) {
        const stem = token.slice(0, n);
        const chain = token.slice(n);
        if (COMMON.has(stem) && fits(stem, chain)) break;
        if (isNameLike(stem, chain)) {
          hit(n);
          break;
        }
      }
    }
  }
  // 「준(5반)이」
  for (const m of text.matchAll(/(?<![가-힣])[가-힣](?=\s?[(（[])/g)) {
    const cls = CLASS_AFTER.exec(text.slice(m.index + 1));
    if (cls && !ONE_PERSON.has(m[0]) && !PLACE.has(m[0]) && !/[짝쌤형]/.test(m[0])) {
      out.push({ start: m.index, end: m.index + 1 + cls[0].length, chain: cls.groups?.chain ?? '' });
    }
  }
  // 「준, 혁과」 「혁 옆에」처럼 혼자 선 한 글자 이름. 「빈 상자」 「현 상황」과 겹치는 글자는 쉼표 옆에서만
  for (const m of text.matchAll(/(?<![가-힣])(?:[혁훈율웅윤솔규린섭환엘](?![가-힣])|[준찬빈현겸](?=\s*[,·]))/g)) {
    out.push({ start: m.index, end: m.index + 1, chain: '' });
  }
  return out;
}
