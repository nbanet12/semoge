package com.kkodle.liar.service;

import com.kkodle.liar.api.dto.CreateRoomRequest;
import com.kkodle.liar.api.dto.CreateRoomResponse;
import com.kkodle.liar.api.dto.JoinRoomRequest;
import com.kkodle.liar.api.dto.RoomSnapshotResponse;
import com.kkodle.liar.api.dto.RoomSnapshotResponse.ChatRow;
import com.kkodle.liar.api.dto.RoomSnapshotResponse.PlayerRow;
import com.kkodle.liar.api.dto.RoomSnapshotResponse.SpeechRow;
import com.kkodle.liar.api.dto.RoomSnapshotResponse.YouSnapshot;
import com.kkodle.liar.domain.ChatLine;
import com.kkodle.liar.domain.GamePhase;
import com.kkodle.liar.domain.LiarRoom;
import com.kkodle.liar.domain.SeatPlayer;
import com.kkodle.liar.domain.Spectator;
import com.kkodle.liar.domain.SpeechLine;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ThreadLocalRandom;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class LiarRoomService {

  private static final String LIAR_HINT = "당신은 라이어입니다";

  private final ConcurrentHashMap<String, LiarRoom> rooms = new ConcurrentHashMap<>();
  private final KeywordService keywordService;
  private final LiarSseService sseService;

  public LiarRoomService(KeywordService keywordService, LiarSseService sseService) {
    this.keywordService = keywordService;
    this.sseService = sseService;
  }

  public List<String> subjects() {
    return keywordService.subjectsSorted();
  }

  public CreateRoomResponse create(CreateRoomRequest req) {
    validatePlayer(req.displayName(), req.playerId());
    String code = randomCode();
    for (int i = 0; i < 32 && rooms.containsKey(code); i++) {
      code = randomCode();
    }
    if (rooms.containsKey(code)) {
      throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "room_code_collision");
    }
    SeatPlayer host = new SeatPlayer(req.playerId().trim(), req.displayName().trim(), 0, true);
    LiarRoom room = new LiarRoom(code, req.playerId().trim(), host);
    rooms.put(code, room);
    touch(room);
    return new CreateRoomResponse(code, host.playerId(), true);
  }

  public void join(String code, JoinRoomRequest req) {
    LiarRoom room = getRoom(code);
    validatePlayer(req.displayName(), req.playerId());
    String pid = req.playerId().trim();
    String name = req.displayName().trim();

    synchronized (room) {
      if (room.phase == GamePhase.LOBBY) {
        boolean inSeat = room.players.stream().anyMatch(p -> p.playerId().equals(pid));
        if (inSeat) {
          touch(room);
          return;
        }
        int order =
            room.players.stream().mapToInt(SeatPlayer::joinOrder).max().orElse(-1) + 1;
        room.players.add(new SeatPlayer(pid, name, order, false));
        touch(room);
        return;
      }
      boolean alreadySpectator =
          room.spectators.stream().anyMatch(s -> s.playerId().equals(pid));
      boolean inPlayers = room.players.stream().anyMatch(p -> p.playerId().equals(pid));
      if (!alreadySpectator && !inPlayers) {
        room.spectators.add(new Spectator(pid, name));
      }
      touch(room);
    }
  }

  public void ready(String code, String playerId, String subject) {
    LiarRoom room = getRoom(code);
    keywordService.requireSubject(subject);
    String pid = requireNonBlank(playerId, "playerId").trim();
    String sub = subject.trim();

    synchronized (room) {
      if (room.phase != GamePhase.LOBBY) {
        throw new ResponseStatusException(HttpStatus.CONFLICT, "not_in_lobby");
      }
      SeatPlayer seat = findSeat(room, pid);
      if (seat == null) {
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "not_in_seat");
      }
      room.readySubjects.put(pid, sub);
      touch(room);
    }
  }

  public void start(String code, String playerId) {
    LiarRoom room = getRoom(code);
    String pid = requireNonBlank(playerId, "playerId").trim();

    synchronized (room) {
      if (room.phase != GamePhase.LOBBY) {
        throw new ResponseStatusException(HttpStatus.CONFLICT, "already_started");
      }
      if (!room.hostPlayerId.equals(pid)) {
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "host_only");
      }
      if (room.players.size() < 2) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "need_more_players");
      }
      for (SeatPlayer p : room.players) {
        if (!room.readySubjects.containsKey(p.playerId())) {
          throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "not_all_ready");
        }
      }

      Map<String, Long> tallies = new HashMap<>();
      for (String s : room.readySubjects.values()) {
        tallies.merge(s, 1L, Long::sum);
      }
      long max = tallies.values().stream().max(Long::compareTo).orElse(0L);
      List<String> top =
          tallies.entrySet().stream()
              .filter(e -> e.getValue() == max)
              .map(Map.Entry::getKey)
              .toList();
      String winSubject = top.get(ThreadLocalRandom.current().nextInt(top.size()));
      List<String> pool = keywordService.keywordsFor(winSubject);
      if (pool.isEmpty()) {
        throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "empty_keyword_pool");
      }
      String keyword = pool.get(ThreadLocalRandom.current().nextInt(pool.size()));

      List<SeatPlayer> seats = new ArrayList<>(room.players);
      String liar =
          seats.get(ThreadLocalRandom.current().nextInt(seats.size())).playerId();

      room.winningSubject = winSubject;
      room.secretKeyword = keyword;
      room.liarPlayerId = liar;
      room.speakOrder.clear();
      room.players.stream()
          .sorted(Comparator.comparingInt(SeatPlayer::joinOrder))
          .map(SeatPlayer::playerId)
          .forEach(room.speakOrder::add);
      room.currentSpeakIndex.set(0);
      room.speeches.clear();
      room.chatLines.clear();
      room.phase = GamePhase.SPEAKING;
      touch(room);
    }
  }

  public void speak(String code, String playerId, String text) {
    LiarRoom room = getRoom(code);
    String pid = requireNonBlank(playerId, "playerId").trim();
    String t = requireNonBlank(text, "text").trim();
    if (t.length() > 500) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "text_too_long");
    }

    synchronized (room) {
      if (room.phase != GamePhase.SPEAKING) {
        throw new ResponseStatusException(HttpStatus.CONFLICT, "not_speaking_phase");
      }
      int idx = room.currentSpeakIndex.get();
      if (idx >= room.speakOrder.size()) {
        throw new ResponseStatusException(HttpStatus.CONFLICT, "speaking_done");
      }
      String expected = room.speakOrder.get(idx);
      if (!expected.equals(pid)) {
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "not_your_turn");
      }
      SeatPlayer seat = findSeat(room, pid);
      if (seat == null) {
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "not_player");
      }
      long seq = room.nextSpeechSeq();
      room.speeches.add(new SpeechLine(pid, seat.displayName(), t, seq));
      int next = idx + 1;
      room.currentSpeakIndex.set(next);
      if (next >= room.speakOrder.size()) {
        room.phase = GamePhase.DISCUSSION;
      }
      touch(room);
    }
  }

  public void chat(String code, String playerId, String text) {
    LiarRoom room = getRoom(code);
    String pid = requireNonBlank(playerId, "playerId").trim();
    String t = requireNonBlank(text, "text").trim();
    if (t.length() > 500) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "text_too_long");
    }

    synchronized (room) {
      if (room.phase != GamePhase.DISCUSSION) {
        throw new ResponseStatusException(HttpStatus.CONFLICT, "not_discussion");
      }
      SeatPlayer seat = findSeat(room, pid);
      if (seat == null) {
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "players_only_chat");
      }
      room.chatLines.add(new ChatLine(pid, seat.displayName(), t, System.currentTimeMillis()));
      touch(room);
    }
  }

  public RoomSnapshotResponse snapshot(String code, String viewerPlayerId) {
    LiarRoom room = getRoom(code);
    String pid = viewerPlayerId == null ? "" : viewerPlayerId.trim();
    synchronized (room) {
      boolean inSeat = room.players.stream().anyMatch(p -> p.playerId().equals(pid));
      boolean spectator =
          !pid.isEmpty()
              && room.spectators.stream().anyMatch(s -> s.playerId().equals(pid));

      List<PlayerRow> playerRows =
          room.players.stream()
              .map(
                  p ->
                      new PlayerRow(
                          p.playerId(), p.displayName(), p.host(), p.joinOrder()))
              .sorted(Comparator.comparingInt(PlayerRow::joinOrder))
              .toList();

      List<PlayerRow> spectatorRows =
          room.spectators.stream()
              .map(s -> new PlayerRow(s.playerId(), s.displayName(), false, -1))
              .toList();

      Map<String, Boolean> ready = new HashMap<>();
      for (SeatPlayer p : room.players) {
        ready.put(p.playerId(), room.readySubjects.containsKey(p.playerId()));
      }

      String currentSpeaker = null;
      if (room.phase == GamePhase.SPEAKING) {
        int idx = room.currentSpeakIndex.get();
        if (idx >= 0 && idx < room.speakOrder.size()) {
          currentSpeaker = room.speakOrder.get(idx);
        }
      }

      List<SpeechRow> speechRows =
          room.speeches.stream()
              .map(
                  s ->
                      new SpeechRow(
                          s.playerId(), s.displayName(), s.text(), s.sequence()))
              .sorted(Comparator.comparingLong(SpeechRow::sequence))
              .toList();

      List<ChatRow> chatRows =
          room.chatLines.stream()
              .map(c -> new ChatRow(c.playerId(), c.displayName(), c.text(), c.atEpochMs()))
              .toList();

      YouSnapshot you = buildYou(room, pid, spectator, inSeat, currentSpeaker);
      return new RoomSnapshotResponse(
          room.code,
          room.phase,
          room.version.get(),
          spectator,
          room.hostPlayerId,
          playerRows,
          spectatorRows,
          ready,
          room.winningSubject,
          currentSpeaker,
          speechRows,
          chatRows,
          you);
    }
  }

  private YouSnapshot buildYou(
      LiarRoom room,
      String pid,
      boolean spectator,
      boolean inSeat,
      String currentSpeaker) {
    if (pid.isEmpty()) {
      return new YouSnapshot("", null, null, false, null, false);
    }
    String selected = room.readySubjects.get(pid);
    if (spectator || !inSeat) {
      return new YouSnapshot(pid, selected, null, false, null, false);
    }
    boolean liar = room.liarPlayerId != null && room.liarPlayerId.equals(pid);
    String keyword = null;
    String liarMessage = null;
    boolean canSpeak = false;

    if (room.phase == GamePhase.SPEAKING) {
      canSpeak = Objects.equals(currentSpeaker, pid);
    }

    if (room.phase == GamePhase.SPEAKING
        || room.phase == GamePhase.DISCUSSION
        || room.phase == GamePhase.ENDED) {
      if (room.secretKeyword != null) {
        if (liar) {
          liarMessage = LIAR_HINT;
        } else {
          keyword = room.secretKeyword;
        }
      }
    }

    return new YouSnapshot(pid, selected, keyword, liar, liarMessage, canSpeak);
  }

  private SeatPlayer findSeat(LiarRoom room, String playerId) {
    return room.players.stream()
        .filter(p -> p.playerId().equals(playerId))
        .findFirst()
        .orElse(null);
  }

  private LiarRoom getRoom(String code) {
    if (code == null || code.isBlank()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "code");
    }
    LiarRoom room = rooms.get(code.trim());
    if (room == null) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "room_not_found");
    }
    return room;
  }

  private void touch(LiarRoom room) {
    long v = room.bumpVersion();
    sseService.publishTick(room.code, v);
  }

  private static void validatePlayer(String displayName, String playerId) {
    requireNonBlank(displayName, "displayName");
    requireNonBlank(playerId, "playerId");
    if (playerId.trim().length() < 8) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "playerId_too_short");
    }
    if (displayName.trim().length() > 24) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "name_too_long");
    }
  }

  private static String requireNonBlank(String s, String field) {
    if (s == null || s.isBlank()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, field);
    }
    return s;
  }

  private static String randomCode() {
    String chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    StringBuilder sb = new StringBuilder(6);
    var r = ThreadLocalRandom.current();
    for (int i = 0; i < 6; i++) {
      sb.append(chars.charAt(r.nextInt(chars.length())));
    }
    return sb.toString();
  }
}
