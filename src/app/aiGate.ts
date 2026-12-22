/**
 * AI를 고르지 않은 채 AI가 필요한 일에 닿았을 때 그 자리에서 고르는 창.
 * 여러 학생을 함께 쓰는 중이라도 창은 하나만 뜨고, 고르면 기다리던 일이 모두 이어짐.
 */
import { AiNotChosen } from './ai';
import { bindAiPicker, currentAiStatus, onAiPickerChange, refreshAiStatus, renderAiCards } from './screens/aiPicker';
import { html } from './ui';
import { trackModal } from './navHistory';

let waiting: Promise<void> | null = null;

export function askAiChoice(): Promise<void> {
  waiting ??= ask().finally(() => {
    waiting = null;
  });
  return waiting;
}

async function ask(): Promise<void> {
  // 화면이 아는 상태가 없거나 실제와 다를 때만 다시 물음(고르지 않은 것을 이미 알면 바로 창을 엶)
  const known = currentAiStatus();
  const st = !known || known.chosen ? await refreshAiStatus() : known;
  if (!st.local) throw new AiNotChosen();
  if (!st.chosen) await openDialog();
}

function openDialog(): Promise<void> {
  return new Promise((resolve, reject) => {
    const prev = document.activeElement as HTMLElement | null;
    const wrap = document.createElement('div');
    wrap.className = 'qr-modal-backdrop';
    wrap.id = 'aiGate';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-labelledby', 'aiGateTitle');
    wrap.innerHTML = html`<div class="qr-modal ai-gate">
      <div class="qr-modal-head">
        <h2 class="qr-modal-title" id="aiGateTitle">함께 쓸 AI를 골라 주세요</h2>
        <button type="button" class="btn sm" data-gate-close>닫기</button>
      </div>
      <p class="dim">고르면 하던 일을 바로 이어서 합니다. 나중에 설정에서 언제든 바꿀 수 있습니다.</p>
      <div class="app ai-gate-cards" data-gate-cards></div>
    </div>`.s;
    const hide = (): void => {
      off();
      document.removeEventListener('keydown', onKey);
      wrap.remove();
      if (prev?.isConnected) prev.focus();
    };
    // 브라우저 뒤로 = 고르지 않고 닫기(이동 기록 한 칸)
    let untrack: (navigating?: boolean) => void = () => {};
    const close = (navigating = false): void => {
      hide();
      untrack(navigating);
    };
    const cancel = (navigating = false): void => {
      close(navigating);
      reject(new AiNotChosen());
    };
    const draw = (): void => {
      if (!wrap.isConnected) return;
      const st = currentAiStatus();
      if (st?.chosen) {
        close();
        resolve();
        return;
      }
      const box = wrap.querySelector<HTMLElement>('[data-gate-cards]')!;
      if (st) box.innerHTML = renderAiCards(st).s;
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
        return;
      }
      if (e.key !== 'Tab') return;
      // 창 뒤의 화면으로 초점이 나가지 않게 함
      const stops = [...wrap.querySelectorAll<HTMLElement>('button:not([disabled])')];
      const first = stops[0]!;
      const last = stops[stops.length - 1]!;
      const here = document.activeElement;
      if (!wrap.contains(here) || (e.shiftKey ? here === first : here === last)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    const off = onAiPickerChange(draw);
    document.addEventListener('keydown', onKey);
    bindAiPicker(wrap, draw);
    wrap.addEventListener('click', (e) => {
      const t = e.target as Element;
      // 「설치 안내 보기」는 설정으로 가므로 창을 닫음
      // 「설치 안내 보기」는 바로 설정 화면으로 가므로 기록만 고침
      if (t.closest('[data-ai-guide]')) cancel(true);
      else if (t === wrap || t.closest('[data-gate-close]')) cancel();
    });
    document.body.append(wrap);
    untrack = trackModal('aiGate', () => {
      hide();
      reject(new AiNotChosen());
    });
    draw();
    (wrap.querySelector<HTMLElement>('[data-ai-choose]') ?? wrap.querySelector<HTMLElement>('[data-gate-close]'))?.focus();
  });
}
