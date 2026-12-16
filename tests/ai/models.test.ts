// @vitest-environment node
// 모델 자동 선택(접수 8)
import { describe, expect, it } from 'vitest';
import {
  CLAUDE_LIGHT_MODEL, CLAUDE_WRITE_MODEL, chooseGeminiModels, claudeModelFor, listGeminiModels, type GeminiModelInfo,
} from '../../src/ai';

const m = (name: string, extra: Partial<GeminiModelInfo> = {}): GeminiModelInfo => ({ name: `models/${name}`, supportedActions: ['generateContent', 'countTokens'], ...extra });

describe('Claude 고정', () => {
  it('쓰기 opus, 가벼움 sonnet', () => {
    expect(CLAUDE_WRITE_MODEL).toBe('claude-opus-5-5');
    expect(CLAUDE_LIGHT_MODEL).toBe('claude-sonnet-5-5');
    expect(claudeModelFor('write')).toBe('claude-opus-5-5');
    expect(claudeModelFor('light')).toBe('claude-sonnet-5-5');
  });
});

describe('Gemini 고르기', () => {
  it('쓰기는 가장 좋은 pro, 가벼움은 가장 좋은 flash(lite 아님)', () => {
    const list = [
      m('gemini-2.5-pro'), m('gemini-3.0-pro'), m('gemini-2.5-flash'), m('gemini-3.0-flash'), m('gemini-3.0-flash-lite'),
      m('gemini-3.0-pro-001'),
    ];
    expect(chooseGeminiModels(list)).toEqual({ write: 'gemini-3.0-pro', light: 'gemini-3.0-flash' });
  });

  it('정식 판이 미리보기보다 먼저, 정식이 없으면 미리보기', () => {
    expect(chooseGeminiModels([m('gemini-9.0-pro-preview-01-01'), m('gemini-3.0-pro'), m('gemini-3.0-flash')])!.write).toBe('gemini-3.0-pro');
    expect(chooseGeminiModels([m('gemini-9.0-pro-preview-01-01'), m('gemini-3.0-flash')])!.write).toBe('gemini-9.0-pro-preview-01-01');
  });

  it('판 번호 있는 정식 판이 -latest 별칭보다 먼저, 별칭만 있으면 별칭', () => {
    expect(chooseGeminiModels([m('gemini-pro-latest'), m('gemini-3.0-pro'), m('gemini-flash-latest')])).toEqual({ write: 'gemini-3.0-pro', light: 'gemini-flash-latest' });
  });

  it('글 쓰기용이 아닌 것, generateContent 없는 것, 출력 한도가 작은 것은 뺌', () => {
    const list = [
      m('gemini-9.0-pro-image'), m('gemini-9.0-flash-tts'), m('gemini-embedding-001'), m('gemini-9.0-flash-live'),
      m('gemini-9.0-pro-exp-0101'), m('gemma-3-27b-it'), m('gemini-9.0-pro', { supportedActions: ['embedContent'] }),
      m('gemini-8.0-pro', { outputTokenLimit: 8192 }), m('gemini-2.5-pro', { outputTokenLimit: 65536 }), m('gemini-2.5-flash'),
    ];
    expect(chooseGeminiModels(list)).toEqual({ write: 'gemini-2.5-pro', light: 'gemini-2.5-flash' });
  });

  it('pro가 없으면 쓰기도 flash, flash가 없으면 lite, 하나뿐이면 둘 다 그것', () => {
    expect(chooseGeminiModels([m('gemini-3.0-flash'), m('gemini-3.0-flash-lite')])).toEqual({ write: 'gemini-3.0-flash', light: 'gemini-3.0-flash' });
    expect(chooseGeminiModels([m('gemini-3.0-pro'), m('gemini-3.0-flash-lite')])).toEqual({ write: 'gemini-3.0-pro', light: 'gemini-3.0-flash-lite' });
    expect(chooseGeminiModels([m('gemini-3.0-pro')])).toEqual({ write: 'gemini-3.0-pro', light: 'gemini-3.0-pro' });
  });

  it('고를 것이 없으면 null', () => {
    expect(chooseGeminiModels([])).toBeNull();
    expect(chooseGeminiModels([m('text-embedding-004'), { name: undefined }])).toBeNull();
  });
});

describe('Gemini 목록 받기', () => {
  it('ai.models.list() 결과를 모든 쪽 끝까지 읽음', async () => {
    let params: unknown;
    const client = {
      models: {
        async list(p?: unknown) {
          params = p;
          return (async function* () {
            yield { name: 'models/gemini-3.0-pro', displayName: 'Pro', supportedActions: ['generateContent'], outputTokenLimit: 65536, extra: 1 };
            yield { name: 'models/gemini-3.0-flash' };
          })();
        },
      },
    };
    const list = await listGeminiModels('AIzaTESTONLY', client);
    expect(params).toEqual({ config: { pageSize: 100 } });
    expect(list).toEqual([
      { name: 'models/gemini-3.0-pro', displayName: 'Pro', supportedActions: ['generateContent'], outputTokenLimit: 65536 },
      { name: 'models/gemini-3.0-flash', displayName: undefined, supportedActions: undefined, outputTokenLimit: undefined },
    ]);
  });
});
