/**
 * 연습 반 「체험 처음부터」의 응답이 왔을 때 할 일.
 * 누른 때와 같은 화면·같은 반이면 새 연습 반으로 옮겨 감(go). 기다리는 동안 다른 화면(첫 화면, 다른 단계 포함)이나
 * 다른 반으로 옮겼으면 끌어오지 않음. 같은 반의 다른 종합의견 화면이면 화면은 그대로 두고 반 자료만 새로 받음(refresh)
 */
export type RestartLanding = 'go' | 'refresh' | 'stay';

export interface RestartSpot {
  screen: string;
  classId: string | null;
}

export function practiceRestartLanding(pressed: RestartSpot, now: RestartSpot, nowIsHrScreen: boolean): RestartLanding {
  if (now.classId !== pressed.classId) return 'stay';
  if (now.screen === pressed.screen) return 'go';
  return nowIsHrScreen ? 'refresh' : 'stay';
}
