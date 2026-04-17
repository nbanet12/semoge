package com.kkodle.liar.api;

import com.kkodle.liar.api.dto.ChatRequest;
import com.kkodle.liar.api.dto.DecisionVoteRequest;
import com.kkodle.liar.api.dto.CreateRoomRequest;
import com.kkodle.liar.api.dto.CreateRoomResponse;
import com.kkodle.liar.api.dto.HostActionRequest;
import com.kkodle.liar.api.dto.JoinRoomRequest;
import com.kkodle.liar.api.dto.KeywordGuessRequest;
import com.kkodle.liar.api.dto.LiarVoteRequest;
import com.kkodle.liar.api.dto.ReadyRequest;
import com.kkodle.liar.api.dto.RoomSummaryItem;
import com.kkodle.liar.api.dto.RoomSnapshotResponse;
import com.kkodle.liar.api.dto.SpeakRequest;
import com.kkodle.liar.api.dto.StartRequest;
import com.kkodle.liar.service.LiarRoomService;
import com.kkodle.liar.service.LiarSseService;
import java.util.List;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
@RequestMapping("/api/liar")
public class LiarRoomController {

  private final LiarRoomService roomService;
  private final LiarSseService sseService;

  public LiarRoomController(LiarRoomService roomService, LiarSseService sseService) {
    this.roomService = roomService;
    this.sseService = sseService;
  }

  @GetMapping("/subjects")
  public List<String> subjects() {
    return roomService.subjects();
  }

  @GetMapping("/rooms")
  public List<RoomSummaryItem> listRooms() {
    return roomService.listRooms();
  }

  @PostMapping("/rooms")
  public CreateRoomResponse create(@RequestBody CreateRoomRequest body) {
    return roomService.create(body);
  }

  @PostMapping("/rooms/{code}/join")
  public ResponseEntity<Void> join(@PathVariable String code, @RequestBody JoinRoomRequest body) {
    roomService.join(code, body);
    return ResponseEntity.ok().build();
  }

  @PostMapping("/rooms/{code}/leave")
  public ResponseEntity<Void> leave(@PathVariable String code, @RequestBody StartRequest body) {
    roomService.leave(code, body.playerId());
    return ResponseEntity.ok().build();
  }

  /** 방장: 참가자 강퇴(좌석/관전) */
  @PostMapping("/rooms/{code}/kick")
  public ResponseEntity<Void> kick(
      @PathVariable String code, @RequestBody HostActionRequest body) {
    roomService.kick(code, body.playerId(), body.targetPlayerId());
    return ResponseEntity.ok().build();
  }

  /** 방장: 방장 임명 */
  @PostMapping("/rooms/{code}/transfer-host")
  public ResponseEntity<Void> transferHost(
      @PathVariable String code, @RequestBody HostActionRequest body) {
    roomService.transferHost(code, body.playerId(), body.targetPlayerId());
    return ResponseEntity.ok().build();
  }

  @GetMapping("/rooms/{code}")
  public RoomSnapshotResponse snapshot(
      @PathVariable String code, @RequestParam(required = false) String playerId) {
    return roomService.snapshot(code, playerId);
  }

  @GetMapping(value = "/rooms/{code}/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
  public SseEmitter stream(@PathVariable String code) {
    return sseService.subscribe(code);
  }

  @PostMapping("/rooms/{code}/ready")
  public ResponseEntity<Void> ready(@PathVariable String code, @RequestBody ReadyRequest body) {
    roomService.ready(code, body.playerId(), body.subject());
    return ResponseEntity.ok().build();
  }

  @PostMapping("/rooms/{code}/start")
  public ResponseEntity<Void> start(@PathVariable String code, @RequestBody StartRequest body) {
    roomService.start(code, body.playerId());
    return ResponseEntity.ok().build();
  }

  @PostMapping("/rooms/{code}/speak")
  public ResponseEntity<Void> speak(@PathVariable String code, @RequestBody SpeakRequest body) {
    roomService.speak(code, body.playerId(), body.text());
    return ResponseEntity.ok().build();
  }

  @PostMapping("/rooms/{code}/chat")
  public ResponseEntity<Void> chat(@PathVariable String code, @RequestBody ChatRequest body) {
    roomService.chat(code, body.playerId(), body.text());
    return ResponseEntity.ok().build();
  }

  @PostMapping("/rooms/{code}/open-decision-vote")
  public ResponseEntity<Void> openDecisionVote(
      @PathVariable String code, @RequestBody StartRequest body) {
    roomService.openDecisionVote(code, body.playerId());
    return ResponseEntity.ok().build();
  }

  @PostMapping("/rooms/{code}/decision-vote")
  public ResponseEntity<Void> decisionVote(
      @PathVariable String code, @RequestBody DecisionVoteRequest body) {
    roomService.decisionVote(code, body.playerId(), body.choice());
    return ResponseEntity.ok().build();
  }

  @PostMapping("/rooms/{code}/liar-vote")
  public ResponseEntity<Void> liarVote(
      @PathVariable String code, @RequestBody LiarVoteRequest body) {
    roomService.liarVote(code, body.playerId(), body.targetPlayerId());
    return ResponseEntity.ok().build();
  }

  @PostMapping("/rooms/{code}/guess-keyword")
  public ResponseEntity<Void> guessKeyword(
      @PathVariable String code, @RequestBody KeywordGuessRequest body) {
    roomService.guessKeyword(code, body.playerId(), body.guess());
    return ResponseEntity.ok().build();
  }

  /** 지명 오답 REVEAL 연출 직후 → 제시어 맞추기 단계(클라이언트 주도) */
  @PostMapping("/rooms/{code}/advance-reveal-miss")
  public ResponseEntity<Void> advanceRevealMiss(
      @PathVariable String code, @RequestBody StartRequest body) {
    roomService.advanceRevealMissToGuess(code, body.playerId());
    return ResponseEntity.ok().build();
  }

  /** 게임 종료 후 같은 방 코드의 로비(주제 선택)로 */
  @PostMapping("/rooms/{code}/return-to-lobby")
  public ResponseEntity<Void> returnToLobby(
      @PathVariable String code, @RequestBody StartRequest body) {
    roomService.returnToLobby(code, body.playerId());
    return ResponseEntity.ok().build();
  }
}
