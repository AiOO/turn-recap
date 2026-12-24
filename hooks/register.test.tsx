import { expect, test } from 'claude-code/testing'

const LONG_PROMPT =
  '로그인 페이지에서 비밀번호 재설정 메일이 가지 않는 문제를 조사해줘. 메일 큐와 SMTP 설정, 그리고 최근 배포에서 바뀐 템플릿 렌더링 코드를 차례로 확인해줬으면 해.'
const LONG_ANSWER =
  '원인은 템플릿 렌더링 단계에서 사용자 로케일이 비어 있을 때 예외가 나는 것이었습니다. mailer/render.ts 에서 기본 로케일을 넣도록 고치고 회귀 테스트를 추가했습니다. 큐와 SMTP 설정에는 문제가 없었습니다.'

const USAGE = { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
const TYPED = { wait: false, origin: { kind: 'composer' } } as const

const BAND = {
  plugin: 'turn-recap',
  component: 'AbovePrompt',
  surface: 'terminal',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

const PANE = {
  plugin: 'turn-recap',
  component: 'Pane',
  requestId: 'turn-recap',
  surface: 'terminal',
  props: {
    title: '턴 요약',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

test('각 턴이 요약되어 입력창 위와 패널에 보인다', async ($, on) => {
  let now = 1000
  const asked: string[] = []
  const systems: string[] = []
  on('clock.now', () => ({ value: (now += 1) }))
  on('command.register', () => ({ value: { command: 'turn-recap' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('settings.read', () => ({ value: { language: '한국어' } }))
  on('model.complete', (_, e) => {
    asked.push(e.prompt)
    systems.push(e.system ?? '')
    const isUser = e.prompt.includes('written by the user')

    return {
      value: {
        isAnswered: true as const,
        text: JSON.stringify(
          isUser
            ? { brief: '비밀번호 재설정 메일 문제 조사 요청', detail: '메일 큐, SMTP, 템플릿 코드를 확인해 달라고 했다.' }
            : { brief: '로케일 누락 예외를 고침', detail: 'mailer/render.ts 에 기본 로케일을 넣고 테스트를 추가했다.' },
        ),
        usage: USAGE,
      },
    }
  })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.prompt.submit({ text: LONG_PROMPT, ...TYPED })
  await $.turn.start({ text: LONG_PROMPT, turnId: 't1' })
  await $.turn.complete({ answer: LONG_ANSWER, durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer' })
  // 짧은 메시지는 모델을 부르지 않고 그대로 남는다.
  await $.prompt.submit({ text: '좋아, 커밋해줘', ...TYPED })
  await $.turn.start({ text: '좋아, 커밋해줘', turnId: 't2' })
  // 서브에이전트의 턴은 기록하지 않는다.
  await $.turn.complete({ answer: LONG_ANSWER, durationMs: 10, isAborted: false, turnId: 's1', agentId: 'a1', reason: 'answer' })

  expect(asked.length).toBe(2)
  // 요약 언어는 설정의 language 를 따른다.
  expect(systems[0]).toContain('Write both in 한국어')

  const line = await $.ui.mount(BAND)
  expect((await line.find({ type: 'Text', text: /재설정/ }))?.text).toBe('User: 비밀번호 재설정 메일 문제 조사 요청')
  expect((await line.find({ type: 'Text', text: /로케일/ }))?.text).toBe('Claude: 로케일 누락 예외를 고침')
  expect((await line.find({ type: 'Text', text: /커밋/ }))?.text).toBe('User: 좋아, 커밋해줘')
  await line.unmount()

  // 패널은 한 줄 요약만 보이다가, 누르면 긴 요약이 펼쳐지고 다시 누르면 접힌다.
  const pane = await $.ui.mount(PANE)
  expect((await pane.find({ type: 'Text', text: /로케일/ }))?.text).toBe('Claude: 로케일 누락 예외를 고침')
  // 펼칠 것이 있는 항목은 번호와 삼각형이 버튼이다.
  expect((await pane.find({ key: 't1:a' }))?.text).toBe('2▶\uFE0E')
  // 긴 요약이 따로 없는 항목은 본문만 보이고 펼치는 버튼이 없다.
  expect((await pane.find({ type: 'Text', text: /커밋/ }))?.text).toBe('User: 좋아, 커밋해줘')
  expect(await pane.find({ key: 't2:u' })).toBeUndefined()
  expect(await pane.find({ type: 'Text', text: /mailer/ })).toBeUndefined()
  await pane.press({ key: 't1:a' })
  expect((await pane.find({ type: 'Text', text: /mailer/ }))?.text).toMatch(/^mailer\/render.ts 에 기본 로케일을/)
  await pane.press({ key: 't1:a' })
  expect(await pane.find({ type: 'Text', text: /mailer/ })).toBeUndefined()
  await pane.unmount()
})

test('요약에 실패하면 원문 앞부분이 남는다', async ($, on) => {
  on('clock.now', () => ({ value: 1 }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('model.complete', () => ({
    value: { isAnswered: false as const, reason: 'api-error' as const, status: 529, error: 'overloaded' as const, usage: USAGE },
  }))

  await $.turn.complete({ answer: LONG_ANSWER, durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer' })

  // 요약은 턴을 붙잡지 않는다: 끝날 때까지 호스트를 몇 번 오간다.
  for (let i = 0; i < 5; i += 1) {
    await (await $.ui.mount(BAND)).unmount()
  }

  const line = await $.ui.mount(BAND)
  expect((await line.find({ type: 'Text', text: /원인은/ }))?.text).toMatch(/^Claude: 원인은 템플릿/)
  expect(await line.find({ type: 'Text', text: /요약 중/ })).toBeUndefined()
  await line.unmount()
})

test('요약이 끊긴 채 남은 항목은 다시 시작할 때 요약된다', async ($, on) => {
  // 이전 코드가 요약을 끝내지 못하고 남긴 값.
  let stored: unknown = {
    shape: 'entries-1',
    value: [
      { id: 't1:a', role: 'assistant', brief: '원인은 템플릿', detail: '원인은 템플릿', isPending: true, source: LONG_ANSWER },
    ],
  }
  let version = 1
  on('state.get', () => ({ value: { value: stored, version } }))
  on('state.set', (_, e) => {
    stored = e.value
    version += 1

    return { value: { isSet: true, version } }
  })
  on('command.register', () => ({ value: { command: 'turn-recap' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('model.complete', () => ({
    value: {
      isAnswered: true as const,
      text: JSON.stringify({ brief: '로케일 누락 예외를 고침', detail: 'mailer/render.ts 를 고쳤다.' }),
      usage: USAGE,
    },
  }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  // 다시 하는 요약은 session.start 를 붙잡지 않는다: 끝날 때까지 호스트를 몇 번 오간다.
  for (let i = 0; i < 20 && JSON.stringify(stored).includes('source'); i += 1) {
    await (await $.ui.mount(BAND)).unmount()
  }

  const band = await $.ui.mount(BAND)
  expect((await band.find({ type: 'Text', text: /로케일/ }))?.text).toBe('Claude: 로케일 누락 예외를 고침')
  expect(await band.find({ type: 'Text', text: /요약 중/ })).toBeUndefined()
  await band.unmount()
  expect(JSON.stringify(stored)).not.toContain('source')
})

test('사람이 치지 않은 프롬프트는 사용자의 턴과 구분된다', async ($, on) => {
  on('clock.now', () => ({ value: 1 }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))

  await $.prompt.submit({ text: '서브에이전트가 테스트 26건 통과를 보고함', wait: false, origin: { kind: 'task-notification' } })
  await $.turn.start({ text: '서브에이전트가 테스트 26건 통과를 보고함', turnId: 't1' })
  // 제출 없이 시작된 턴도 사용자의 것이 아니다.
  await $.turn.start({ text: '예약된 점검 결과', turnId: 't2' })
  await $.prompt.submit({ text: '고마워', ...TYPED })
  await $.turn.start({ text: '고마워', turnId: 't3' })

  const band = await $.ui.mount(BAND)
  expect((await band.find({ type: 'Text', text: /26건/ }))?.text).toBe('서브에이전트가 테스트 26건 통과를 보고함')
  expect((await band.find({ type: 'Text', text: /예약된/ }))?.text).toBe('예약된 점검 결과')
  expect((await band.find({ type: 'Text', text: /고마워/ }))?.text).toBe('User: 고마워')
  await band.unmount()
})

test('넓은 화면에서는 박스 오른쪽 버튼으로 패널을 연다', async ($, on) => {
  const opened: string[] = []
  on('clock.now', () => ({ value: 1 }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('ui.open', (_, e) => {
    opened.push(e.id)

    return { value: { isPlaced: true } }
  })
  on('ui.panes', () => ({
    value: opened.map(id => ({ id, title: '턴 요약', isShown: true, isFocused: false, isPlaced: true })),
  }))

  await $.turn.complete({ answer: '끝났습니다.', durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer' })

  const wide = await $.ui.mount(BAND)
  await wide.press({ key: 'open' })
  expect(opened).toEqual(['turn-recap'])
  await wide.unmount()

  // 패널이 열려 있는 동안에는 버튼 단을 그리지 않는다.
  const beside = await $.ui.mount(BAND)
  expect(await beside.find({ key: 'open' })).toBeUndefined()
  await beside.unmount()

  const narrow = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 80 } })
  expect(await narrow.find({ key: 'open' })).toBeUndefined()
  await narrow.unmount()
})

test('작업 중에 보낸 프롬프트는 대화에 들어갈 때 기록된다', async ($, on) => {
  let now = 0
  on('clock.now', () => ({ value: (now += 1) }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))

  await $.prompt.submit({ text: '첫 요청', ...TYPED })
  await $.turn.start({ text: '첫 요청', turnId: 't1' })
  // 턴이 도는 동안 보낸 두 프롬프트: 대기열에 섰을 뿐 아직 기록되지 않는다.
  await $.prompt.submit({ text: '끼어든 말', turnId: 't1', ...TYPED })
  await $.prompt.submit({ text: '줄 선 말', turnId: 't1', ...TYPED })

  const band = await $.ui.mount(BAND)
  expect(await band.find({ type: 'Text', text: /끼어든/ })).toBeUndefined()
  expect(await band.find({ type: 'Text', text: /줄 선/ })).toBeUndefined()
  await band.unmount()

  // 턴이 끝나면 응답 앞에 남고, 그중 다음 턴을 시작한 것은 응답 뒤로 옮겨진다.
  await $.turn.complete({ answer: '끝났습니다.', durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer' })
  await $.turn.start({ text: '줄 선 말', turnId: 't2' })

  const pane = await $.ui.mount(PANE)
  const drawn = (await pane.findAll({ type: 'Text' })).map(one => one.text ?? '')
  const order = (text: RegExp) => drawn.findIndex(one => text.test(one))
  expect(order(/첫 요청/)).toBeLessThan(order(/끼어든/))
  expect(order(/끼어든/)).toBeLessThan(order(/끝났습니다/))
  expect(order(/끝났습니다/)).toBeLessThan(order(/줄 선/))
  await pane.unmount()
})

test('질문 대화상자의 질문과 답이 각각 턴으로 남는다', async ($, on) => {
  on('clock.now', () => ({ value: 1 }))
  on('tool.call', (_, e) => ({
    result: { questions: [], answers: { '어느 쪽으로 할까요?': '입력창 위' } },
  }))

  await $.tool.call({
    tool: 'AskUserQuestion',
    tool_use_id: 'q1',
    questions: [
      {
        question: '어느 쪽으로 할까요?',
        header: '위치',
        multiSelect: false,
        options: [
          { label: '입력창 위', description: '' },
          { label: '입력창 아래', description: '' },
        ],
      },
    ],
  })

  const band = await $.ui.mount(BAND)
  expect((await band.find({ type: 'Text', text: /어느 쪽/ }))?.text).toBe('Claude: 어느 쪽으로 할까요?')
  expect((await band.find({ type: 'Text', text: /입력창 위/ }))?.text).toBe('User: 입력창 위')
  await band.unmount()
})

test('패널은 번호 칸을 두고, 펼친 항목은 줄마다 그 칸을 잇는다', async ($, on) => {
  on('clock.now', () => ({ value: 1 }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('model.complete', () => ({
    value: {
      isAnswered: true as const,
      text: JSON.stringify({ brief: '로케일 누락 예외를 고침', detail: 'mailer/render.ts 에 기본 로케일을 넣고 회귀 테스트를 추가했으며 큐와 SMTP 설정은 그대로 두었다.' }),
      usage: USAGE,
    },
  }))

  // 알림 하나와, 번호가 두 자리가 되도록 턴 다섯 개.
  await $.turn.start({ text: '예약된 점검 결과', turnId: 't0' })
  for (let i = 1; i <= 5; i += 1) {
    await $.prompt.submit({ text: `요청 ${i}`, ...TYPED })
    await $.turn.start({ text: `요청 ${i}`, turnId: `t${i}` })
    await $.turn.complete({ answer: i === 5 ? LONG_ANSWER : `답 ${i}`, durationMs: 10, isAborted: false, turnId: `t${i}`, reason: 'answer' })
  }
  for (let i = 0; i < 5; i += 1) {
    await (await $.ui.mount(BAND)).unmount()
  }

  const pane = await $.ui.mount(PANE)
  expect(await pane.find({ type: 'Text', text: /^01 \| $/ })).toBeDefined()
  expect((await pane.find({ key: 't5:a' }))?.text).toBe('11▶\uFE0E')
  // 알림은 화자 없이, 그 자리를 비우고 쓴다.
  expect((await pane.find({ type: 'Text', text: /예약된/ }))?.text).toBe('예약된 점검 결과')
  // 항목 사이마다 빈 줄이 하나씩 있다. 버튼은 펼칠 것이 있는 항목 하나에만 있다.
  expect(await pane.findAll({ type: 'Text', text: /^---\| $/ })).toHaveLength(10)
  expect(await pane.findAll({ type: 'Button' })).toHaveLength(1)

  // 펼치면 빈 줄과 여러 줄의 긴 요약이 번호 없는 칸과 함께 온다.
  await pane.press({ key: 't5:a' })
  expect((await pane.find({ key: 't5:a' }))?.text).toBe('11▼')
  expect((await pane.findAll({ type: 'Text', text: /^ {2} \| $/ })).length).toBeGreaterThanOrEqual(3)
  expect(await pane.findAll({ type: 'Text', text: /^---\| $/ })).toHaveLength(10)
  await pane.unmount()
})

test('줄 번호는 밀려난 턴까지 세어 이어진다', async ($, on) => {
  on('clock.now', () => ({ value: 1 }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))

  for (let i = 1; i <= 103; i += 1) {
    await $.turn.start({ text: `점검 ${i}`, turnId: `t${i}` })
  }

  // 최근 100개만 남지만 번호는 4부터 103까지다.
  const pane = await $.ui.mount(PANE)
  expect(await pane.find({ type: 'Text', text: /^003 \| $/ })).toBeUndefined()
  expect(await pane.find({ type: 'Text', text: /^004 \| $/ })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /^103 \| $/ })).toBeDefined()
  await pane.unmount()
})
