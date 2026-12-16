/** 주소 끝에 #demo를 붙였을 때 쓰는 가상 자료(모두 지어낸 학생). 저장하지 않음 */
import type { AppState } from '../types';
import { emptyState } from './store';

export function demoState(): AppState {
  return emptyState(true);
}
