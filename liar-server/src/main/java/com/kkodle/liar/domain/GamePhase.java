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
  ENDED
}
