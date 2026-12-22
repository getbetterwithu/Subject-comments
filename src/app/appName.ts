/**
 * 두 작성기를 아우르는 앱 이름(소유자가 정함). 앱 정의 표(appDef.ts)가 이 값을 그대로 씀.
 * 가벼운 파일로 따로 둔 것은 설정·AI 확인·구글 로그인 창처럼 앱 정의 표 전체를 불러오면 안 되는 곳도 같은 이름을 읽게 하려는 것.
 */
import { copyOf } from './copy';

export const APP_NAME = copyOf('subj').appName;
