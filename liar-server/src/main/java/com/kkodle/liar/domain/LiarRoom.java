package com.kkodle.liar.domain;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

public class LiarRoom {

  public final String code;
  public final String hostPlayerId;
  public volatile GamePhase phase = GamePhase.LOBBY;
  public final List<SeatPlayer> players = new CopyOnWriteArrayList<>();
  public final List<Spectator> spectators = new CopyOnWriteArrayList<>();
  public final Map<String, String> readySubjects = new ConcurrentHashMap<>();
  public volatile String winningSubject;
  public volatile String secretKeyword;
  public volatile String liarPlayerId;
  public final List<String> speakOrder = new ArrayList<>();
  public final AtomicInteger currentSpeakIndex = new AtomicInteger(0);
  public final List<SpeechLine> speeches = new CopyOnWriteArrayList<>();
  public final List<ChatLine> chatLines = new CopyOnWriteArrayList<>();
  public final AtomicLong version = new AtomicLong(0);
  private final AtomicLong speechSeq = new AtomicLong(0);

  public LiarRoom(String code, String hostPlayerId, SeatPlayer host) {
    this.code = code;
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
