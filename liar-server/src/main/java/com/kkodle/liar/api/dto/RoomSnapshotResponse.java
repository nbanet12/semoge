package com.kkodle.liar.api.dto;

import com.kkodle.liar.domain.GamePhase;
import java.util.List;
import java.util.Map;

public record RoomSnapshotResponse(
    String code,
    GamePhase phase,
    long version,
    boolean spectator,
    String hostPlayerId,
    List<PlayerRow> players,
    List<PlayerRow> spectators,
    /** LOBBY: 플레이어별 주제 선택 완료 여부 */
    Map<String, Boolean> readyByPlayerId,
    String winningSubject,
    String currentSpeakerPlayerId,
    List<SpeechRow> speeches,
    List<ChatRow> chat,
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
      boolean canSpeak) {}
}
