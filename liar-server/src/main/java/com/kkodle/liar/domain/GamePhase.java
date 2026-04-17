package com.kkodle.liar.domain;

public enum GamePhase {
  LOBBY,
  SPEAKING,
  DISCUSSION,
  /** 토론 후: 더 발언 vs 라이어 지명·종료 투표 */
  DECISION_VOTE,
  /** 라이어로 지목할 사람 투표 */
  LIAR_VOTE,
  /** 지명 결과·정체 공개 */
  REVEAL,
  /** 지명 오답 후: 실제 라이어가 제시어(키워드)를 맞추는 단계 */
  LIAR_KEYWORD_GUESS,
  ENDED
}
