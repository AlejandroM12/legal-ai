import { describe, expect, it } from '@jest/globals';
import failures from '../../eval/failures.json';
import { asksForOverview } from './grounding';
import { buildGroundedPrompt } from './prompt';
import { retrievalQuery } from './rag.service';

describe('retrievalQuery', () => {
  it('adds the previous question to a short follow-up', () => {
    expect(
      retrievalQuery('¿Y el depósito?', [
        { role: 'user', content: '¿Cuál es el alquiler?' },
        { role: 'assistant', content: '$800.000' },
      ]),
    ).toBe('¿Cuál es el alquiler? ¿Y el depósito?');
  });

  it('leaves a self-contained question untouched', () => {
    const question =
      '¿Qué dice el contrato sobre la rescisión anticipada por parte del locatario?';
    expect(
      retrievalQuery(question, [{ role: 'user', content: 'otra cosa' }]),
    ).toBe(question);
  });
});

describe('published failure cases', () => {
  it('keeps the first pages out of a specific question', () => {
    expect(failures).toHaveLength(3);
    const wrongPage = failures.find(
      (item) => item.id === 'wrong-page-fallback',
    );
    expect(wrongPage).toBeDefined();
    expect(asksForOverview(wrongPage?.question ?? '')).toBe(false);
    const prompt = buildGroundedPrompt(wrongPage?.question ?? '', [
      {
        filename: 'contrato.pdf',
        page: wrongPage?.page ?? 0,
        text: wrongPage?.text ?? '',
      },
    ]);
    const evidence = prompt.user.split('Contextos:\n')[1] ?? '';
    expect(evidence).toContain('page=1');
    expect(evidence).toContain('Acme SA');
    expect(evidence).not.toContain('rescisión');
  });
});
