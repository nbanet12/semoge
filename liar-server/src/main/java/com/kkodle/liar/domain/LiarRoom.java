package com.kkodle.liar.domain;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

public class LiarRoom {

  public final String code;
  /** 방 제목 (로비 목록·헤더 표시) */
  public final String roomName;
  public volatile String hostPlayerId;
  public volatile GamePhase phase = GamePhase.LOBBY;
  public final List<SeatPlayer> players = new CopyOnWriteArrayList<>();
  public final List<Spectator> spectators = new CopyOnWriteArrayList<>();
  public final Map<String, String> readySubjects = new ConcurrentHashMap<>();
  public volatile String winningSubject;
  public volatile String secretKeyword;
  public volatile String liarPlayerId;
  public final List<String> speakOrder = new ArrayList<>();
  public final AtomicInteger currentSpeakIndex = new AtomicInteger(0);
  /** SPEAKING: 현재 차례 발언 마감 시각(epoch ms). 차례가 바뀔 때마다 갱신. */
  public volatile long speakTurnDeadlineEpochMs;
  /** DISCUSSION: 이 시각 이후 자동으로 진행 투표 단계로 전환 */
  public volatile long discussionDeadlineEpochMs;
  public final List<SpeechLine> speeches = new CopyOnWriteArrayList<>();
  public final List<ChatLine> chatLines = new CopyOnWriteArrayList<>();
  public final AtomicLong version = new AtomicLong(0);
  private final AtomicLong speechSeq = new AtomicLong(0);

  /** DECISION_VOTE: playerId -> MORE_SPEAK | END_GAME */
  public final Map<String, String> decisionVotes = new ConcurrentHashMap<>();
  /** LIAR_VOTE: voterPlayerId -> suspectedLiarPlayerId */
  public final Map<String, String> liarVotes = new ConcurrentHashMap<>();
  /** LIAR_VOTE 종료 후 지명된 사람 */
  public volatile String nominatedPlayerId;
  /** REVEAL: 이 시각 이후 ENDED 또는 LIAR_KEYWORD_GUESS로 전환 */
  public volatile long revealDeadlineEpochMs;
  /**
   * ENDED에서만 의미: 지명 실패 후 제시어 맞추기 결과. null이면 지명 성공 등 일반 종료.
   */
  public volatile Boolean liarKeywordGuessWon;
  /**
   * 게임 종료(또는 지명 성공 REVEAL 등)에서 로비로 돌아감을 누른 좌석 플레이어. 전원이면 방이
   * LOBBY로 리셋됨.
   */
  public final Set<String> postGameLobbyAck = ConcurrentHashMap.newKeySet();

  public LiarRoom(String code, String roomName, String hostPlayerId, SeatPlayer host) {
    this.code = code;
    this.roomName = roomName;
    this.hostPlayerId = hostPlayerId;
    this.players.add(host);
  }

  public long nextSpeechSeq() {
    return speechSeq.incrementAndGet();
  }

  public long bumpVersion() {
    return version.incrementAndGet();
  }
}
