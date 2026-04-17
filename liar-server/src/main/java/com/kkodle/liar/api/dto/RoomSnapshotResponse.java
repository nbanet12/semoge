package com.kkodle.liar.api.dto;

import com.kkodle.liar.domain.GamePhase;
import java.util.List;
import java.util.Map;

public record RoomSnapshotResponse(
    String code,
    String roomName,
    GamePhase phase,
    long version,
    boolean spectator,
    String hostPlayerId,
    List<PlayerRow> players,
    List<PlayerRow> spectators,
    /** LOBBY: 플레이어별 주제 선택 완료 여부 */
    Map<String, Boolean> readyByPlayerId,
    /** LOBBY: 주제별 득표 수(한 사람이 고른 주제에 +1) */
    Map<String, Integer> subjectVoteCounts,
    String winningSubject,
    String currentSpeakerPlayerId,
    /** SPEAKING: 현재 차례 발언 마감 시각(epoch ms). 미발언 시 이 시각 이후 다음 차례로 넘어감. */
    Long speakTurnDeadlineEpochMs,
    List<SpeechRow> speeches,
    List<ChatRow> chat,
    /** DISCUSSION: 토론 종료 시각(epoch ms). 이후 서버가 DECISION_VOTE로 전환 */
    Long discussionDeadlineEpochMs,
    /** DECISION_VOTE: 플레이어별 MORE_SPEAK | END_GAME */
    Map<String, String> decisionVotes,
    /** LIAR_VOTE: 투표자 -> 지목 플레이어 */
    Map<String, String> liarVotes,
    /** REVEAL·ENDED: 최다 득표로 지명된 사람 */
    String nominatedPlayerId,
    /** REVEAL·ENDED: 실제 라이어 playerId */
    String trueLiarPlayerId,
    /** REVEAL: 공개 단계 종료 시각(epoch ms) */
    Long revealDeadlineEpochMs,
    /** ENDED: 지명 실패 후 라이어 제시어 맞추기 성공 여부. 지명 성공 종료면 null */
    Boolean liarKeywordGuessWon,
    YouSnapshot you) {

  public record PlayerRow(
      String playerId, String displayName, boolean host, int joinOrder) {}

  public record SpeechRow(
      String playerId, String displayName, String text, long sequence) {}

  public record ChatRow(
      String playerId, String displayName, String text, long atEpochMs) {}

  /**
   * @param keyword 비라이어만 내려감. 라이어는 null.
   * @param liarMessage 라이어에게만 "당신은 라이어입니다" 등
   */
  public record YouSnapshot(
      String playerId,
      String selectedSubject,
      String keyword,
      boolean liar,
      String liarMessage,
      boolean canSpeak,
      /** true면 이 클라이언트만 주제 투표(로비) 화면을 보는 중(방 단계는 아직 종료 등일 수 있음) */
      boolean returnedToLobbyAfterGame) {}
}
