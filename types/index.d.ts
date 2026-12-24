export type Entry = {
  id: string
  /** `notice`: 사람이 치지 않은 프롬프트(서브에이전트·백그라운드 작업의 보고 등). */
  role: 'user' | 'assistant' | 'notice'
  /** 한 문장 요약. 요약이 끝나기 전에는 원문의 앞부분. */
  brief: string
  /** 두세 문장 요약. 요약이 끝나기 전에는 원문의 앞부분. */
  detail: string
  isPending: boolean
  /** 요약할 원문(긴 것은 발췌). 요약이 끝나면 지운다: 중간에 끊긴 요약을 다시 할 때 쓴다. */
  source?: string
}

declare module 'claude-code' {
  interface PluginState {
    'turn-recap': {
      entries: Shaped<Entry[]>
      /** 전체 기록 패널이 열려 화면에 놓여 있는지. */
      isPaneOpen: boolean
      /** 패널에서 긴 요약을 펼쳐 둔 항목의 id. */
      expanded: string[]
    }
  }
}
