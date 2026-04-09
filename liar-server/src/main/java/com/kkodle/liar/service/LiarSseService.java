package com.kkodle.liar.service;

import java.io.IOException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@Service
public class LiarSseService {

  private final ConcurrentHashMap<String, CopyOnWriteArrayList<SseEmitter>> emitters =
      new ConcurrentHashMap<>();

  public SseEmitter subscribe(String roomCode) {
    SseEmitter emitter = new SseEmitter(0L);
    emitters
        .computeIfAbsent(roomCode, k -> new CopyOnWriteArrayList<>())
        .add(emitter);
    emitter.onCompletion(() -> remove(roomCode, emitter));
    emitter.onTimeout(() -> remove(roomCode, emitter));
    emitter.onError(e -> remove(roomCode, emitter));
    try {
      emitter.send(SseEmitter.event().name("hello").data("1"));
    } catch (IOException ignored) {
    }
    return emitter;
  }

  private void remove(String roomCode, SseEmitter emitter) {
    var list = emitters.get(roomCode);
    if (list != null) {
      list.remove(emitter);
      if (list.isEmpty()) {
        emitters.remove(roomCode, list);
      }
    }
  }

  public void publishTick(String roomCode, long version) {
    var list = emitters.get(roomCode);
    if (list == null) {
      return;
    }
    for (SseEmitter e : list) {
      try {
        e.send(SseEmitter.event().name("tick").data(String.valueOf(version)));
      } catch (IOException ex) {
        remove(roomCode, e);
      }
    }
  }
}
