package com.kkodle.liar.service;

import com.kkodle.liar.api.dto.CreateRoomRequest;
import com.kkodle.liar.api.dto.CreateRoomResponse;
import com.kkodle.liar.api.dto.JoinRoomRequest;
import com.kkodle.liar.api.dto.RoomSummaryItem;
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
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class LiarRoomService {

  private static final String LIAR_HINT = "당신은 라이어입니다";
  private static final String LIAR_WAS = "당신은 라이어였습니다";
  private static final long SPEAK_TURN_MS = 60_000L;
  /** 토론 단계 자동 종료 후 진행 투표로 전환 */
  private static final long DISCUSSION_MS = 180_000L;
  /** 지명 성공 시 공개 연출 + 여유(클라이언트 타이핑 연출 길이에 맞춤) */
  private static final long REVEAL_HIT_MS = 14_000L;
  /** 지명 실패: 클라이언트가 먼저 전환 API를 호출. 미호출 시 이 시간 후 자동 전환(백업) */
  private static final long REVEAL_MISS_MS = 120_000L;
  private static final String MORE_SPEAK = "MORE_SPEAK";
  private static final String END_GAME = "END_GAME";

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

  /** 열린 방 목록 (종료 단계 제외). */
  public List<RoomSummaryItem> listRooms() {
    return rooms.values().stream()
        .filter(r -> r.phase != GamePhase.ENDED)
        .map(
            r ->
                new RoomSummaryItem(
                    r.code,
                    r.roomName,
                    r.phase,
                    r.players.size(),
                    r.spectators.size()))
        .sorted(Comparator.comparing(RoomSummaryItem::code))
        .toList();
  }

  public CreateRoomResponse create(CreateRoomRequest req) {
    validatePlayer(req.displayName(), req.playerId());
    String roomName = normalizeRoomName(req.roomName());
    String code = randomCode();
    for (int i = 0; i < 32 && rooms.containsKey(code); i++) {
      code = randomCode();
    }
    if (rooms.containsKey(code)) {
      throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "room_code_collision");
    }
    SeatPlayer host = new SeatPlayer(req.playerId().trim(), req.displayName().trim(), 0, true);
    LiarRoom room = new LiarRoom(code, roomName, req.playerId().trim(), host);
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

  /** 방 나가기: 좌석/관전자 목록에서 제거. 방장이 나가면 다음 참가자가 방장. */
  public void leave(String code, String playerId) {
    LiarRoom room = getRoom(code);
    String pid = requireNonBlank(playerId, "playerId").trim();

    synchronized (room) {
      boolean wasSeat = room.players.stream().anyMatch(p -> p.playerId().equals(pid));
      boolean wasSpectator = room.spectators.stream().anyMatch(s -> s.playerId().equals(pid));
      if (!wasSeat && !wasSpectator) {
        touch(room);
        return;
      }

      if (wasSeat) {
        room.players.removeIf(p -> p.playerId().equals(pid));
      }
      if (wasSpectator) {
        room.spectators.removeIf(s -> s.playerId().equals(pid));
      }

      // 플레이어 관련 상태 정리
      room.readySubjects.remove(pid);
      room.decisionVotes.remove(pid);
      room.liarVotes.remove(pid);
      room.postGameLobbyAck.remove(pid);
      room.liarVotes.entrySet().removeIf(e -> Objects.equals(e.getValue(), pid));
      room.speakOrder.removeIf(id -> Objects.equals(id, pid));

      // 진행 중이거나 결과 단계에서 사람이 나가면 게임 상태는 로비로 되돌림(간단·안정)
      if (room.phase != GamePhase.LOBBY) {
        resetRoomToLobby(room);
      }

      // 방장 위임
      if (Objects.equals(room.hostPlayerId, pid)) {
        electNextHost(room);
      } else {
        // host flag 동기화(혹시 모를 불일치 방지)
        syncHostFlag(room);
      }

      // 아무도 없으면 방 삭제
      if (room.players.isEmpty() && room.spectators.isEmpty()) {
        rooms.remove(room.code);
        return;
      }

      touch(room);
    }
  }

  public void kick(String code, String playerId, String targetPlayerId) {
    LiarRoom room = getRoom(code);
    String pid = requireNonBlank(playerId, "playerId").trim();
    String target = requireNonBlank(targetPlayerId, "targetPlayerId").trim();
    synchronized (room) {
      if (!Objects.equals(room.hostPlayerId, pid)) {
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "host_only");
      }
      if (Objects.equals(pid, target)) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "cannot_kick_self");
      }
      if (Objects.equals(room.hostPlayerId, target)) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "cannot_kick_host");
      }
      boolean inSeat = room.players.stream().anyMatch(p -> p.playerId().equals(target));
      boolean inSpectator =
          room.spectators.stream().anyMatch(s -> s.playerId().equals(target));
      if (!inSeat && !inSpectator) {
        touch(room);
        return;
      }
      if (inSeat) {
        room.players.removeIf(p -> p.playerId().equals(target));
      }
      if (inSpectator) {
        room.spectators.removeIf(s -> s.playerId().equals(target));
      }
      room.readySubjects.remove(target);
      room.decisionVotes.remove(target);
      room.liarVotes.remove(target);
      room.postGameLobbyAck.remove(target);
      room.liarVotes.entrySet().removeIf(e -> Objects.equals(e.getValue(), target));
      room.speakOrder.removeIf(id -> Objects.equals(id, target));

      if (room.phase != GamePhase.LOBBY) {
        resetRoomToLobby(room);
      }
      syncHostFlag(room);
      if (room.players.isEmpty() && room.spectators.isEmpty()) {
        rooms.remove(room.code);
        return;
      }
      touch(room);
    }
  }

  public void transferHost(String code, String playerId, String targetPlayerId) {
    LiarRoom room = getRoom(code);
    String pid = requireNonBlank(playerId, "playerId").trim();
    String target = requireNonBlank(targetPlayerId, "targetPlayerId").trim();
    synchronized (room) {
      if (!Objects.equals(room.hostPlayerId, pid)) {
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "host_only");
      }
      SeatPlayer seat = findSeat(room, target);
      if (seat == null) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "target_not_in_seat");
      }
      room.hostPlayerId = seat.playerId();
      syncHostFlag(room);
      touch(room);
    }
  }

  public void ready(String code, String playerId, String subject) {
    LiarRoom room = getRoom(code);
    keywordService.requireSubject(subject);
    String pid = requireNonBlank(playerId, "playerId").trim();
    String sub = subject.trim();

    synchronized (room) {
      boolean earlyPostGameReady =
          room.postGameLobbyAck.contains(pid)
              && (room.phase == GamePhase.ENDED
                  || room.phase == GamePhase.LIAR_KEYWORD_GUESS
                  || (room.phase == GamePhase.REVEAL && revealNominationHit(room)));
      if (room.phase != GamePhase.LOBBY && !earlyPostGameReady) {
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
      room.postGameLobbyAck.clear();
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
      room.decisionVotes.clear();
      room.liarVotes.clear();
      room.nominatedPlayerId = null;
      room.revealDeadlineEpochMs = 0L;
      room.discussionDeadlineEpochMs = 0L;
      room.liarKeywordGuessWon = null;
      room.phase = GamePhase.SPEAKING;
      room.speakTurnDeadlineEpochMs = System.currentTimeMillis() + SPEAK_TURN_MS;
      touch(room);
    }
  }

  /** 토론 단계에서 방장만: 더 발언 vs 종료 투표 단계로 진입 */
  public void openDecisionVote(String code, String playerId) {
    LiarRoom room = getRoom(code);
    String pid = requireNonBlank(playerId, "playerId").trim();
    synchronized (room) {
      if (room.phase != GamePhase.DISCUSSION) {
        throw new ResponseStatusException(HttpStatus.CONFLICT, "not_discussion");
      }
      if (!room.hostPlayerId.equals(pid)) {
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "host_only");
      }
      room.discussionDeadlineEpochMs = 0L;
      room.decisionVotes.clear();
      room.phase = GamePhase.DECISION_VOTE;
      touch(room);
    }
  }

  public void decisionVote(String code, String playerId, String choice) {
    LiarRoom room = getRoom(code);
    String pid = requireNonBlank(playerId, "playerId").trim();
    String ch = requireNonBlank(choice, "choice").trim();
    synchronized (room) {
      if (room.phase != GamePhase.DECISION_VOTE) {
        throw new ResponseStatusException(HttpStatus.CONFLICT, "not_decision_vote");
      }
      SeatPlayer seat = findSeat(room, pid);
      if (seat == null) {
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "not_player");
      }
      if (!MORE_SPEAK.equals(ch) && !END_GAME.equals(ch)) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid_choice");
      }
      room.decisionVotes.put(pid, ch);
      maybeResolveDecisionVote(room);
    }
  }

  public void liarVote(String code, String playerId, String targetPlayerId) {
    LiarRoom room = getRoom(code);
    String pid = requireNonBlank(playerId, "playerId").trim();
    String target = requireNonBlank(targetPlayerId, "targetPlayerId").trim();
    synchronized (room) {
      if (room.phase != GamePhase.LIAR_VOTE) {
        throw new ResponseStatusException(HttpStatus.CONFLICT, "not_liar_vote");
      }
      SeatPlayer seat = findSeat(room, pid);
      if (seat == null) {
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "not_player");
      }
      if (target.equals(pid)) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "cannot_vote_self");
      }
      boolean validTarget =
          room.players.stream().anyMatch(p -> p.playerId().equals(target));
      if (!validTarget) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid_target");
      }
      room.liarVotes.put(pid, target);
      maybeResolveLiarVote(room);
    }
  }

  private void maybeResolveDecisionVote(LiarRoom room) {
    if (room.phase != GamePhase.DECISION_VOTE) {
      return;
    }
    if (room.decisionVotes.size() < room.players.size()) {
      return;
    }
    long more =
        room.decisionVotes.values().stream().filter(MORE_SPEAK::equals).count();
    long end = room.decisionVotes.values().stream().filter(END_GAME::equals).count();
    room.decisionVotes.clear();
    if (more > end) {
      room.phase = GamePhase.SPEAKING;
      room.currentSpeakIndex.set(0);
      room.speakTurnDeadlineEpochMs = System.currentTimeMillis() + SPEAK_TURN_MS;
    } else if (end > more) {
      room.phase = GamePhase.LIAR_VOTE;
      room.liarVotes.clear();
    } else {
      room.phase = GamePhase.SPEAKING;
      room.currentSpeakIndex.set(0);
      room.speakTurnDeadlineEpochMs = System.currentTimeMillis() + SPEAK_TURN_MS;
    }
    touch(room);
  }

  private void maybeResolveLiarVote(LiarRoom room) {
    if (room.phase != GamePhase.LIAR_VOTE) {
      return;
    }
    if (room.liarVotes.size() < room.players.size()) {
      return;
    }
    Map<String, Long> tally = new HashMap<>();
    for (String t : room.liarVotes.values()) {
      tally.merge(t, 1L, Long::sum);
    }
    long max = tally.values().stream().max(Long::compareTo).orElse(0L);
    List<String> tops =
        tally.entrySet().stream()
            .filter(e -> e.getValue() == max)
            .map(Map.Entry::getKey)
            .toList();
    String nominated = tops.get(ThreadLocalRandom.current().nextInt(tops.size()));
    room.nominatedPlayerId = nominated;
    room.liarKeywordGuessWon = null;
    boolean hit = nominated.equals(room.liarPlayerId);
    long revealMs = hit ? REVEAL_HIT_MS : REVEAL_MISS_MS;
    room.revealDeadlineEpochMs = System.currentTimeMillis() + revealMs;
    room.phase = GamePhase.REVEAL;
    touch(room);
  }

  private void maybeEndReveal(LiarRoom room) {
    if (room.phase != GamePhase.REVEAL) {
      return;
    }
    if (room.revealDeadlineEpochMs <= 0) {
      return;
    }
    if (System.currentTimeMillis() < room.revealDeadlineEpochMs) {
      return;
    }
    room.revealDeadlineEpochMs = 0L;
    boolean hit =
        room.nominatedPlayerId != null
            && room.liarPlayerId != null
            && room.nominatedPlayerId.equals(room.liarPlayerId);
    if (hit) {
      room.phase = GamePhase.ENDED;
    } else {
      room.phase = GamePhase.LIAR_KEYWORD_GUESS;
    }
    touch(room);
  }

  /**
   * 지명 오답 REVEAL: 연출 종료 직후 클라이언트가 호출해 곧바로 제시어 맞추기 단계로. 이미
   * LIAR_KEYWORD_GUESS면 무해(idempotent).
   */
  public void advanceRevealMissToGuess(String code, String playerId) {
    LiarRoom room = getRoom(code);
    String pid = requireNonBlank(playerId, "playerId").trim();
    synchronized (room) {
      if (room.phase == GamePhase.LIAR_KEYWORD_GUESS) {
        touch(room);
        return;
      }
      if (room.phase != GamePhase.REVEAL) {
        throw new ResponseStatusException(HttpStatus.CONFLICT, "not_reveal_phase");
      }
      if (room.nominatedPlayerId == null
          || room.liarPlayerId == null
          || room.nominatedPlayerId.equals(room.liarPlayerId)) {
        throw new ResponseStatusException(HttpStatus.CONFLICT, "not_miss_reveal");
      }
      if (!isSeatedOrSpectator(room, pid)) {
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "not_in_room");
      }
      room.revealDeadlineEpochMs = 0L;
      room.phase = GamePhase.LIAR_KEYWORD_GUESS;
      touch(room);
    }
  }

  private static boolean isSeatedOrSpectator(LiarRoom room, String pid) {
    boolean inSeat =
        room.players.stream().anyMatch(p -> p.playerId().equals(pid));
    if (inSeat) {
      return true;
    }
    return room.spectators.stream().anyMatch(s -> s.playerId().equals(pid));
  }

  /** 지명 실패 후: 실제 라이어만 제시어(키워드) 한 번 제출 */
  public void guessKeyword(String code, String playerId, String guess) {
    LiarRoom room = getRoom(code);
    String pid = requireNonBlank(playerId, "playerId").trim();
    String gRaw = requireNonBlank(guess, "guess").trim();
    if (gRaw.length() > 80) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "guess_too_long");
    }
    synchronized (room) {
      if (room.phase != GamePhase.LIAR_KEYWORD_GUESS) {
        throw new ResponseStatusException(HttpStatus.CONFLICT, "not_keyword_guess_phase");
      }
      if (room.liarPlayerId == null || !room.liarPlayerId.equals(pid)) {
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "liar_only");
      }
      String g = normalizeKeywordGuess(gRaw);
      String kw = normalizeKeywordGuess(room.secretKeyword != null ? room.secretKeyword : "");
      boolean won = !kw.isEmpty() && g.equals(kw);
      room.liarKeywordGuessWon = won;
      room.phase = GamePhase.ENDED;
      touch(room);
    }
  }

  /** 게임 종료 후 방 로비(주제 선택)로 — 방을 나가지 않고 같은 코드에서 재시작 */
  public void returnToLobby(String code, String playerId) {
    LiarRoom room = getRoom(code);
    String pid = requireNonBlank(playerId, "playerId").trim();
    synchronized (room) {
      boolean hitReveal =
          room.phase == GamePhase.REVEAL && revealNominationHit(room);
      if (room.phase != GamePhase.ENDED
          && room.phase != GamePhase.LIAR_KEYWORD_GUESS
          && !hitReveal) {
        throw new ResponseStatusException(HttpStatus.CONFLICT, "cannot_return_to_lobby");
      }
      SeatPlayer seat = findSeat(room, pid);
      if (seat == null) {
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "players_only");
      }
      room.postGameLobbyAck.add(pid);
      room.readySubjects.remove(pid);
      if (room.postGameLobbyAck.size() >= room.players.size()) {
        room.postGameLobbyAck.clear();
        resetRoomToLobby(room);
      }
      touch(room);
    }
  }

  private static void resetRoomToLobby(LiarRoom room) {
    room.postGameLobbyAck.clear();
    room.phase = GamePhase.LOBBY;
    room.winningSubject = null;
    room.secretKeyword = null;
    room.liarPlayerId = null;
    room.speakOrder.clear();
    room.currentSpeakIndex.set(0);
    room.speeches.clear();
    room.chatLines.clear();
    room.decisionVotes.clear();
    room.liarVotes.clear();
    room.readySubjects.clear();
    room.nominatedPlayerId = null;
    room.revealDeadlineEpochMs = 0L;
    room.discussionDeadlineEpochMs = 0L;
    room.speakTurnDeadlineEpochMs = 0L;
    room.liarKeywordGuessWon = null;
  }

  private static void electNextHost(LiarRoom room) {
    if (room.players.isEmpty()) {
      room.hostPlayerId = "";
      return;
    }
    SeatPlayer next =
        room.players.stream()
            .min(Comparator.comparingInt(SeatPlayer::joinOrder))
            .orElse(room.players.get(0));
    room.hostPlayerId = next.playerId();
    syncHostFlag(room);
  }

  private static void syncHostFlag(LiarRoom room) {
    String hostId = room.hostPlayerId;
    if (hostId == null || hostId.isBlank()) {
      // 모두 false로
      if (!room.players.isEmpty()) {
        List<SeatPlayer> next = new ArrayList<>(room.players.size());
        for (SeatPlayer p : room.players) {
          next.add(new SeatPlayer(p.playerId(), p.displayName(), p.joinOrder(), false));
        }
        room.players.clear();
        room.players.addAll(next);
      }
      return;
    }
    List<SeatPlayer> next = new ArrayList<>(room.players.size());
    for (SeatPlayer p : room.players) {
      boolean isHost = Objects.equals(p.playerId(), hostId);
      next.add(new SeatPlayer(p.playerId(), p.displayName(), p.joinOrder(), isHost));
    }
    room.players.clear();
    room.players.addAll(next);
  }

  private static String normalizeKeywordGuess(String s) {
    if (s == null) {
      return "";
    }
    return s.trim().replaceAll("\\s+", " ");
  }

  public void speak(String code, String playerId, String text) {
    LiarRoom room = getRoom(code);
    String pid = requireNonBlank(playerId, "playerId").trim();
    String t = requireNonBlank(text, "text").trim();
    if (t.length() > 500) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "text_too_long");
    }

    synchronized (room) {
      maybeAdvanceSpeakTimeout(room);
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
        room.discussionDeadlineEpochMs = System.currentTimeMillis() + DISCUSSION_MS;
      } else {
        room.speakTurnDeadlineEpochMs = System.currentTimeMillis() + SPEAK_TURN_MS;
      }
      touch(room);
    }
  }

  /** 발언 단계: 1분 내 미발언이면 다음 차례로 넘김. 스냅샷·발언·주기 틱에서 호출. */
  private void maybeAdvanceSpeakTimeout(LiarRoom room) {
    if (room.phase != GamePhase.SPEAKING) {
      return;
    }
    int idx = room.currentSpeakIndex.get();
    if (idx < 0 || idx >= room.speakOrder.size()) {
      return;
    }
    if (room.speakTurnDeadlineEpochMs <= 0) {
      return;
    }
    if (System.currentTimeMillis() < room.speakTurnDeadlineEpochMs) {
      return;
    }
    int next = idx + 1;
    room.currentSpeakIndex.set(next);
    if (next >= room.speakOrder.size()) {
      room.phase = GamePhase.DISCUSSION;
      room.discussionDeadlineEpochMs = System.currentTimeMillis() + DISCUSSION_MS;
    } else {
      room.speakTurnDeadlineEpochMs = System.currentTimeMillis() + SPEAK_TURN_MS;
    }
    touch(room);
  }

  /** 토론 3분 경과 시 자동으로 진행 투표 단계로 전환 */
  private void maybeAdvanceDiscussionDeadline(LiarRoom room) {
    if (room.phase != GamePhase.DISCUSSION) {
      return;
    }
    if (room.discussionDeadlineEpochMs <= 0) {
      return;
    }
    if (System.currentTimeMillis() < room.discussionDeadlineEpochMs) {
      return;
    }
    room.decisionVotes.clear();
    room.phase = GamePhase.DECISION_VOTE;
    room.discussionDeadlineEpochMs = 0L;
    touch(room);
  }

  @Scheduled(fixedDelay = 1000L)
  public void tickSpeakTimeouts() {
    for (LiarRoom room : rooms.values()) {
      synchronized (room) {
        maybeAdvanceSpeakTimeout(room);
        maybeAdvanceDiscussionDeadline(room);
        maybeEndReveal(room);
      }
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
      boolean lobbyAckChat =
          room.postGameLobbyAck.contains(pid)
              && (room.phase == GamePhase.ENDED
                  || room.phase == GamePhase.LIAR_KEYWORD_GUESS
                  || (room.phase == GamePhase.REVEAL && revealNominationHit(room)));
      if (room.phase != GamePhase.DISCUSSION
          && room.phase != GamePhase.LOBBY
          && !lobbyAckChat) {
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
      maybeAdvanceSpeakTimeout(room);
      maybeAdvanceDiscussionDeadline(room);
      maybeEndReveal(room);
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

      Map<String, Integer> subjectVoteCounts = new HashMap<>();
      for (String sub : room.readySubjects.values()) {
        subjectVoteCounts.merge(sub, 1, Integer::sum);
      }

      String currentSpeaker = null;
      Long speakDeadline = null;
      if (room.phase == GamePhase.SPEAKING) {
        int idx = room.currentSpeakIndex.get();
        if (idx >= 0 && idx < room.speakOrder.size()) {
          currentSpeaker = room.speakOrder.get(idx);
          if (room.speakTurnDeadlineEpochMs > 0) {
            speakDeadline = room.speakTurnDeadlineEpochMs;
          }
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

      Long discussionDl = null;
      if (room.phase == GamePhase.DISCUSSION && room.discussionDeadlineEpochMs > 0) {
        discussionDl = room.discussionDeadlineEpochMs;
      }

      Map<String, String> decisionVotesOut = new HashMap<>();
      if (room.phase == GamePhase.DECISION_VOTE) {
        decisionVotesOut.putAll(room.decisionVotes);
      }

      Map<String, String> liarVotesOut = new HashMap<>();
      if (room.phase == GamePhase.LIAR_VOTE
          || room.phase == GamePhase.REVEAL
          || room.phase == GamePhase.LIAR_KEYWORD_GUESS
          || room.phase == GamePhase.ENDED) {
        liarVotesOut.putAll(room.liarVotes);
      }

      String nominated = null;
      String trueLiar = null;
      Long revealDl = null;
      if (room.phase == GamePhase.REVEAL
          || room.phase == GamePhase.LIAR_KEYWORD_GUESS
          || room.phase == GamePhase.ENDED) {
        nominated = room.nominatedPlayerId;
        trueLiar = room.liarPlayerId;
      }
      if (room.phase == GamePhase.REVEAL && room.revealDeadlineEpochMs > 0) {
        revealDl = room.revealDeadlineEpochMs;
      }

      Boolean liarKeywordGuessWonOut =
          room.phase == GamePhase.ENDED ? room.liarKeywordGuessWon : null;

      YouSnapshot you = buildYou(room, pid, spectator, inSeat, currentSpeaker);
      return new RoomSnapshotResponse(
          room.code,
          room.roomName,
          room.phase,
          room.version.get(),
          spectator,
          room.hostPlayerId,
          playerRows,
          spectatorRows,
          ready,
          subjectVoteCounts,
          room.winningSubject,
          currentSpeaker,
          speakDeadline,
          speechRows,
          chatRows,
          discussionDl,
          decisionVotesOut,
          liarVotesOut,
          nominated,
          trueLiar,
          revealDl,
          liarKeywordGuessWonOut,
          you);
    }
  }

  private static boolean revealNominationHit(LiarRoom room) {
    return room.nominatedPlayerId != null
        && room.liarPlayerId != null
        && room.nominatedPlayerId.equals(room.liarPlayerId);
  }

  private static YouSnapshot youSnapshot(
      LiarRoom room,
      String pid,
      String selected,
      String keyword,
      boolean liar,
      String liarMessage,
      boolean canSpeak) {
    return new YouSnapshot(
        pid,
        selected,
        keyword,
        liar,
        liarMessage,
        canSpeak,
        room.postGameLobbyAck.contains(pid));
  }

  private YouSnapshot buildYou(
      LiarRoom room,
      String pid,
      boolean spectator,
      boolean inSeat,
      String currentSpeaker) {
    if (pid.isEmpty()) {
      return new YouSnapshot("", null, null, false, null, false, false);
    }
    String selected = room.readySubjects.get(pid);
    if (inSeat && !spectator && room.postGameLobbyAck.contains(pid)) {
      return youSnapshot(room, pid, selected, null, false, null, false);
    }
    if (spectator || !inSeat) {
      if (room.phase == GamePhase.REVEAL || room.phase == GamePhase.ENDED) {
        String kw = room.secretKeyword;
        return youSnapshot(room, pid, selected, kw, false, null, false);
      }
      if (room.phase == GamePhase.LIAR_KEYWORD_GUESS) {
        return youSnapshot(room, pid, selected, null, false, null, false);
      }
      return youSnapshot(room, pid, selected, null, false, null, false);
    }
    boolean liar = room.liarPlayerId != null && room.liarPlayerId.equals(pid);
    String keyword = null;
    String liarMessage = null;
    boolean canSpeak = false;

    if (room.phase == GamePhase.SPEAKING) {
      canSpeak = Objects.equals(currentSpeaker, pid);
    }

    if (room.phase == GamePhase.LIAR_KEYWORD_GUESS) {
      if (liar) {
        liarMessage =
            "제시어(키워드)를 입력하고 제출하세요. 한 번만 제출할 수 있습니다.";
      }
      return youSnapshot(room, pid, selected, null, liar, liarMessage, false);
    }

    if (room.phase == GamePhase.REVEAL || room.phase == GamePhase.ENDED) {
      if (room.secretKeyword != null) {
        keyword = room.secretKeyword;
      }
      if (liar) {
        liarMessage = LIAR_WAS;
      }
      return youSnapshot(room, pid, selected, keyword, liar, liarMessage, canSpeak);
    }

    if (room.phase == GamePhase.SPEAKING
        || room.phase == GamePhase.DISCUSSION
        || room.phase == GamePhase.DECISION_VOTE
        || room.phase == GamePhase.LIAR_VOTE) {
      if (room.secretKeyword != null) {
        if (liar) {
          liarMessage = LIAR_HINT;
        } else {
          keyword = room.secretKeyword;
        }
      }
    }

    return youSnapshot(room, pid, selected, keyword, liar, liarMessage, canSpeak);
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

  private static String normalizeRoomName(String raw) {
    if (raw == null || raw.isBlank()) {
      return "라이어 방";
    }
    String t = raw.trim();
    if (t.length() > 40) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "room_name_too_long");
    }
    return t;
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
